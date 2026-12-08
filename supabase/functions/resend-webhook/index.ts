// resend-webhook: receives Resend delivery events (delivered, bounced, ...).
//
// Deploy with --no-verify-jwt: Resend does not send a Supabase JWT. Authenticity
// is established instead by verifying the Svix signature with RESEND_WEBHOOK_SECRET.
// Unsigned, badly signed or replayed (older than 5 minutes) requests are rejected.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { recordProviderEvent } from '../_shared/emailDelivery.ts';
import { statusFromProviderEvent } from '../_shared/emailStatus.ts';
import { verifySvixSignature } from '../_shared/svix.ts';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const secret = Deno.env.get('RESEND_WEBHOOK_SECRET');
  if (!secret) {
    console.error('RESEND_WEBHOOK_SECRET is not configured; refusing webhook.');
    return json({ error: 'Webhook not configured' }, 500);
  }

  // The signature covers the exact raw body, so read it as text before parsing.
  const rawBody = await req.text();
  const svixId = req.headers.get('svix-id');

  const valid = await verifySvixSignature({
    id: svixId,
    timestamp: req.headers.get('svix-timestamp'),
    signatureHeader: req.headers.get('svix-signature'),
    body: rawBody,
    secret,
  });
  if (!valid) return json({ error: 'Invalid signature' }, 401);

  let payload: {
    type?: string;
    created_at?: string;
    data?: Record<string, unknown>;
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const eventType = payload.type ?? '';
  const data = payload.data ?? {};
  const messageId = typeof data.email_id === 'string' ? data.email_id : null;

  // Acknowledge (200) events we do not track so Resend does not retry them.
  if (!statusFromProviderEvent(eventType) || !messageId || !svixId) {
    return json({ ok: true, ignored: true });
  }

  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } },
    );

    const occurred = payload.created_at ? new Date(payload.created_at) : new Date();
    const result = await recordProviderEvent(admin, {
      providerEventId: svixId,
      providerMessageId: messageId,
      eventType,
      occurredAt: (Number.isNaN(occurred.getTime()) ? new Date() : occurred).toISOString(),
      // Keep only small, non-sensitive fields from the provider payload.
      details: {
        to: data.to ?? null,
        bounce: data.bounce ?? null,
        failed: data.failed ?? null,
      },
    });
    return json({ ok: true, ...result });
  } catch (err) {
    console.error('resend-webhook error:', err instanceof Error ? err.message : err);
    // 500 makes Resend retry later, which is what we want for transient DB errors.
    return json({ error: 'Failed to record event' }, 500);
  }
});
