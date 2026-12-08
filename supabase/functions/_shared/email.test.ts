import { describe, expect, it } from 'vitest';
import { buildEmail, escapeHtml, assertSafeUrl, invitationEmail, leaveDecisionEmail, employeeProfileUpdatedEmail } from './emailTemplates';
import { shouldApplyStatus, statusFromProviderEvent } from './emailStatus';
import { verifySvixSignature } from './svix';

const brand = { companyName: 'Acme <HR>', logoUrl: null };

describe('email templates', () => {
  it('escapes user-controlled values', () => {
    const { html } = leaveDecisionEmail({
      ...brand, approved: false,
      leave: { applicationCode: 'LVA-1', employeeName: '<script>x</script>', employeeCode: 'E1', leaveType: 'casual',
        startDate: '2026-12-07', endDate: '2026-12-08', totalDays: 2, hrRemarks: '<img src=x onerror=1>' },
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Acme &lt;HR&gt;');
  });
  it('is responsive and has a text part', () => {
    const e = invitationEmail({ ...brand, fullName: 'Sam', activationUrl: 'https://app.example.com/accept-invite?token_hash=a&type=invite', validityNote: 'n' });
    expect(e.html).toContain('max-width: 620px');
    expect(e.html).toContain('width="600"');
    expect(e.text).toContain('https://app.example.com/accept-invite');
  });
  it('rejects unsafe links', () => {
    expect(() => assertSafeUrl('javascript:alert(1)')).toThrow();
    expect(() => assertSafeUrl('http://evil.com')).toThrow();
    expect(assertSafeUrl('http://localhost:5173/x')).toContain('localhost');
    expect(() => buildEmail({ companyName: 'a', subject: 's', preheader: 'p', title: 't', badge: { text: 'b', tone: 'navy' }, greeting: 'g', paragraphs: [], cta: { label: 'x', url: 'javascript:1' } })).toThrow();
  });
  it('formats profile changes', () => {
    const e = employeeProfileUpdatedEmail({ ...brand, fullName: 'Sam', changes: { designation: { from: 'Dev', to: 'Lead' }, bogus: { from: 'a', to: 'b' } } });
    expect(e.text).toContain('Designation: Dev → Lead');
    expect(e.text).not.toContain('bogus');
  });
  it('escapeHtml', () => expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;'));
});

describe('delivery status rules', () => {
  it('maps events', () => {
    expect(statusFromProviderEvent('email.delivered')).toBe('delivered');
    expect(statusFromProviderEvent('email.opened')).toBeNull();
  });
  it('never downgrades', () => {
    expect(shouldApplyStatus('delivered', 'accepted')).toBe(false);
    expect(shouldApplyStatus('accepted', 'delivered')).toBe(true);
    expect(shouldApplyStatus('delivered', 'complained')).toBe(true);
    expect(shouldApplyStatus('bounced', 'delivered')).toBe(false);
  });
});

describe('svix signature', () => {
  const secretBytes = new Uint8Array(24).map((_, i) => i + 1);
  const secret = 'whsec_' + btoa(String.fromCharCode(...secretBytes));
  const body = '{"type":"email.delivered"}';
  async function sign(id: string, ts: string) {
    const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
    return 'v1,' + btoa(String.fromCharCode(...mac));
  }
  const now = Date.now(); const ts = String(Math.floor(now / 1000));
  it('accepts valid', async () => {
    expect(await verifySvixSignature({ id: 'msg_1', timestamp: ts, signatureHeader: await sign('msg_1', ts), body, secret, nowMs: now })).toBe(true);
  });
  it('accepts when one of several signatures matches', async () => {
    expect(await verifySvixSignature({ id: 'msg_1', timestamp: ts, signatureHeader: 'v1,AAAA ' + await sign('msg_1', ts), body, secret, nowMs: now })).toBe(true);
  });
  it('rejects tampered body, wrong secret, replay, missing headers', async () => {
    const sig = await sign('msg_1', ts);
    expect(await verifySvixSignature({ id: 'msg_1', timestamp: ts, signatureHeader: sig, body: body + ' ', secret, nowMs: now })).toBe(false);
    expect(await verifySvixSignature({ id: 'msg_1', timestamp: ts, signatureHeader: sig, body, secret: 'whsec_' + btoa('other-secret-bytes'), nowMs: now })).toBe(false);
    expect(await verifySvixSignature({ id: 'msg_1', timestamp: ts, signatureHeader: sig, body, secret, nowMs: now + 10 * 60 * 1000 })).toBe(false);
    expect(await verifySvixSignature({ id: null, timestamp: ts, signatureHeader: sig, body, secret, nowMs: now })).toBe(false);
  });
});
