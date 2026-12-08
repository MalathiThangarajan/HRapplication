// Shared request helpers for the email-related Edge Functions.
// Secrets are read only from Edge Function environment variables, never from
// the request, and never returned to the browser.

import { createClient, type SupabaseClient, type User } from 'https://esm.sh/@supabase/supabase-js@2';
import { jsonResponse } from './cors.ts';
import { assertSafeUrl } from './emailTemplates.ts';

export type AuthResult =
  | { ok: true; user: User; admin: SupabaseClient; isHr: boolean }
  | { ok: false; response: Response };

/** Verifies the caller's JWT and looks up their role with the service role client. */
export async function authenticate(req: Request): Promise<AuthResult> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return { ok: false, response: jsonResponse({ error: 'Missing Authorization header' }, 401) };
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !anonKey || !serviceKey) {
    console.error('Missing Supabase environment variables');
    return { ok: false, response: jsonResponse({ error: 'Server configuration error' }, 500) };
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser();
  if (userError || !user) {
    return { ok: false, response: jsonResponse({ error: 'Unauthorized. Please log in again.' }, 401) };
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: roleRow, error: roleError } = await admin
    .from('user_roles')
    .select('role')
    .eq('user_id', user.id)
    .maybeSingle();
  if (roleError) {
    console.error('Role verification failed:', roleError.message);
    return { ok: false, response: jsonResponse({ error: 'Unable to verify permissions' }, 500) };
  }

  return { ok: true, user, admin, isHr: roleRow?.role === 'hr_admin' };
}

/**
 * The public origin of the web app, from the APP_URL secret. Links in emails are
 * built from this value ONLY, never from request headers (prevents host-header
 * poisoning of activation links). Returns null when unset or invalid.
 */
export function getAppUrl(): string | null {
  const raw = Deno.env.get('APP_URL')?.trim();
  if (!raw) return null;
  try {
    return assertSafeUrl(raw, 'APP_URL').replace(/\/$/, '');
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'APP_URL invalid');
    return null;
  }
}

export interface Brand {
  companyName: string;
  logoUrl: string | null;
  companyEmail: string | null;
}

export async function loadBrand(admin: SupabaseClient): Promise<Brand> {
  const { data } = await admin
    .from('company_settings')
    .select('company_name, company_logo_url, company_email')
    .eq('id', 1)
    .maybeSingle();
  return {
    companyName: data?.company_name || 'NexusHR Technologies',
    logoUrl: data?.company_logo_url ?? null,
    companyEmail: data?.company_email ?? null,
  };
}

export interface HrRecipient {
  userId: string | null;
  email: string;
}

/** HR Admin mailboxes (from profiles), falling back to the company contact email. */
export async function loadHrRecipients(
  admin: SupabaseClient,
  fallbackEmail: string | null,
): Promise<HrRecipient[]> {
  const { data: roles } = await admin.from('user_roles').select('user_id').eq('role', 'hr_admin');
  const ids = (roles ?? []).map((r: { user_id: string }) => r.user_id);

  let out: HrRecipient[] = [];
  if (ids.length > 0) {
    const { data: profiles } = await admin.from('profiles').select('id, email').in('id', ids);
    out = (profiles ?? [])
      .filter((p: { email: string | null }) => Boolean(p.email))
      .map((p: { id: string; email: string }) => ({ userId: p.id, email: p.email.toLowerCase() }));
  }
  if (out.length === 0 && fallbackEmail) {
    out = [{ userId: null, email: fallbackEmail.toLowerCase() }];
  }
  return out;
}

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
