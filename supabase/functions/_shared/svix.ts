// Manual Svix webhook signature verification (Resend signs webhooks with Svix).
//
//   signed content = `${svix-id}.${svix-timestamp}.${raw body}`
//   key            = base64-decoded secret (after the "whsec_" prefix)
//   signature      = base64( HMAC-SHA256(key, signed content) )
//   svix-signature = space-separated list of "v1,<signature>" entries
//
// Pure Web Crypto, so it runs in Deno and Node 20+.

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface SvixVerifyInput {
  id: string | null;
  timestamp: string | null;
  signatureHeader: string | null;
  /** The RAW request body exactly as received. */
  body: string;
  /** The webhook signing secret, e.g. "whsec_...". */
  secret: string;
  toleranceSeconds?: number;
  nowMs?: number;
}

export async function verifySvixSignature(input: SvixVerifyInput): Promise<boolean> {
  const { id, timestamp, signatureHeader, body, secret } = input;
  if (!id || !timestamp || !signatureHeader || !secret) return false;

  const tolerance = input.toleranceSeconds ?? 300;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSec - ts) > tolerance) return false; // replay protection

  let keyBytes: Uint8Array;
  try {
    keyBytes = base64ToBytes(secret.startsWith('whsec_') ? secret.slice(6) : secret);
  } catch {
    return false;
  }

  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${id}.${timestamp}.${body}`),
  );
  const expected = bytesToBase64(new Uint8Array(mac));

  return signatureHeader
    .split(' ')
    .map((entry) => entry.split(','))
    .some(([version, sig]) => version === 'v1' && !!sig && timingSafeEqual(sig, expected));
}
