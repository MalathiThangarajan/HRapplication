// create-employee-user: HR-only provisioning of an employee's login account.
//
// POST { email, fullName, employeeId, password? }
//     Creates the Auth account for an existing employee record.
//       - with `password`  : account is created active; a "your account is ready"
//                            email (no password in it) is sent.
//       - without password : an invitation is created and a branded activation
//                            email is sent through Resend (logged + tracked).
//
// POST { action: 'resend_invitation', employeeId }
//     Sends a fresh activation link to an employee who has not activated yet.
//
// Security
//   * Caller must be an authenticated HR Admin (checked server-side).
//   * Service role key and Resend key exist only in Edge Function secrets.
//   * Activation links are built from the APP_URL secret, never from request headers.
//   * Role is always 'employee'; privilege escalation is not possible here.

import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authenticate, getAppUrl, loadBrand, UUID_RE } from '../_shared/context.ts';
import {
  ensureEmailLog,
  sendLoggedEmail,
  type DeliveryOutcome,
} from '../_shared/emailDelivery.ts';
import { accountCreatedEmail, invitationEmail } from '../_shared/emailTemplates.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const RESEND_COOLDOWN_MS = 2 * 60 * 1000;
const MAX_INVITES_PER_DAY = 5;

interface EmployeeRow {
  id: string;
  user_id: string | null;
  email: string;
  full_name: string;
  employee_code: string;
  designation: string | null;
}

const EMPLOYEE_COLUMNS = 'id, user_id, email, full_name, employee_code, designation';

function describeOutcome(outcome: DeliveryOutcome): string {
  switch (outcome) {
    case 'accepted':
      return 'Invitation email handed to the email provider.';
    case 'not_configured':
      return 'The email provider is not configured on the server.';
    case 'blocked':
      return 'The recipient address previously bounced or was suppressed.';
    case 'duplicate':
    case 'in_progress':
      return 'An invitation was already sent.';
    default:
      return 'The email provider could not send the invitation.';
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  let admin: SupabaseClient | null = null;
  let createdUserId: string | null = null;

  try {
    // 1-5. Verify caller and HR Admin role
    const auth = await authenticate(req);
    if (!auth.ok) return auth.response;
    admin = auth.admin;
    if (!auth.isHr) return jsonResponse({ error: 'Forbidden: HR Admin access required' }, 403);
    const callerId = auth.user.id;

    // 6. Validate request body
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid request body' }, 400);
    }

    if (body.action === 'resend_invitation') {
      return await resendInvitation(admin, callerId, body.employeeId);
    }

    const { email, fullName, password, employeeId } = body;

    if (
      typeof email !== 'string' ||
      !email.trim() ||
      typeof fullName !== 'string' ||
      !fullName.trim() ||
      typeof employeeId !== 'string' ||
      !employeeId.trim()
    ) {
      return jsonResponse({ error: 'Valid email, fullName and employeeId are required' }, 400);
    }
    if (!UUID_RE.test(employeeId)) {
      return jsonResponse({ error: 'employeeId is not valid' }, 400);
    }
    if (
      password !== undefined &&
      password !== null &&
      (typeof password !== 'string' || password.length < 8)
    ) {
      return jsonResponse({ error: 'Password must contain at least 8 characters' }, 400);
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = fullName.trim();

    // 7. Verify the existing employee record
    const { data: employee, error: employeeError } = await admin
      .from('employees')
      .select(EMPLOYEE_COLUMNS)
      .eq('id', employeeId)
      .maybeSingle();
    if (employeeError) {
      console.error('Employee lookup failed:', employeeError.message);
      return jsonResponse({ error: 'Unable to verify employee record' }, 500);
    }
    if (!employee) return jsonResponse({ error: 'Employee record not found' }, 404);
    if (employee.user_id) {
      return jsonResponse({ error: 'This employee already has a linked login account' }, 409);
    }
    if (employee.email?.trim().toLowerCase() !== normalizedEmail) {
      return jsonResponse({ error: 'Employee email does not match the employee record' }, 400);
    }

    // Fail BEFORE creating anything if the invitation could not be emailed.
    const appUrl = getAppUrl();
    if (!password) {
      if (!appUrl) {
        return jsonResponse(
          { error: 'APP_URL secret is missing or invalid on the server. Invitations are disabled.' },
          500,
        );
      }
      if (!Deno.env.get('RESEND_API_KEY')) {
        return jsonResponse(
          { error: 'RESEND_API_KEY is not configured on the server. Invitations are disabled.' },
          500,
        );
      }
    }

    // 8. Create the Auth account
    let hashedToken: string | null = null;

    if (password) {
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email: normalizedEmail,
        password,
        email_confirm: true,
        user_metadata: { full_name: normalizedName },
      });
      if (createError || !created.user) {
        console.error('Auth account creation failed:', createError?.message);
        return jsonResponse({ error: createError?.message ?? 'Failed to create Auth account' }, 400);
      }
      createdUserId = created.user.id;
    } else {
      // generateLink creates the (unconfirmed) user WITHOUT sending Supabase's own
      // email, so we can send a branded, tracked email through Resend instead.
      const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
        type: 'invite',
        email: normalizedEmail,
        options: {
          data: { full_name: normalizedName },
          redirectTo: `${appUrl}/accept-invite`,
        },
      });
      if (linkError || !linkData?.user || !linkData.properties?.hashed_token) {
        console.error('Invitation link generation failed:', linkError?.message);
        return jsonResponse({ error: linkError?.message ?? 'Failed to create employee invitation' }, 400);
      }
      createdUserId = linkData.user.id;
      hashedToken = linkData.properties.hashed_token;
    }

    // 9. Assign employee role (always 'employee')
    const { error: roleInsertError } = await admin
      .from('user_roles')
      .upsert({ user_id: createdUserId, role: 'employee', assigned_by: callerId }, { onConflict: 'user_id' });
    if (roleInsertError) {
      console.error('Employee role assignment failed:', roleInsertError.message);
      throw new Error('Failed to assign employee application role');
    }

    // 10. Link Auth account with employee record.
    // The on_auth_user_created trigger may already have linked it by email, so
    // re-read first and only update when the record is still unlinked.
    const { data: current, error: currentError } = await admin
      .from('employees')
      .select('id, user_id')
      .eq('id', employeeId)
      .maybeSingle();
    if (currentError || !current) throw new Error('Failed to link Auth account to employee record');

    if (current.user_id && current.user_id !== createdUserId) {
      throw new Error('Employee record was linked to a different account');
    }
    if (!current.user_id) {
      const { data: linked, error: linkError } = await admin
        .from('employees')
        .update({ user_id: createdUserId })
        .eq('id', employeeId)
        .is('user_id', null)
        .select('id')
        .maybeSingle();
      if (linkError || !linked) {
        console.error('Employee linking failed:', linkError?.message ?? 'not updated');
        throw new Error('Failed to link Auth account to employee record');
      }
    }

    // 11. Database state is now consistent. Send the email (failure here does NOT roll back).
    const brand = await loadBrand(admin);
    const record: EmployeeRow = { ...employee, user_id: createdUserId };
    let invitation: { method: 'invite' | 'password'; emailAccepted: boolean; detail: string };

    if (hashedToken && appUrl) {
      const outcome = await sendInvitation(admin, record, hashedToken, appUrl, callerId);
      invitation = { method: 'invite', emailAccepted: outcome === 'accepted', detail: describeOutcome(outcome) };
    } else {
      const outcome = await sendAccountCreated(admin, record, brand, appUrl, callerId);
      invitation = {
        method: 'password',
        emailAccepted: outcome === 'accepted',
        detail: outcome === 'accepted' ? 'Account-ready email handed to the email provider.' : 'No account-ready email was sent.',
      };
    }

    const message = password
      ? 'Employee login account created successfully'
      : invitation.emailAccepted
        ? 'Employee account created and invitation email sent to the email provider'
        : 'Employee account created, but the invitation email was NOT sent. Use "Resend invitation".';

    return jsonResponse({ ok: true, userId: createdUserId, role: 'employee', message, invitation }, 200);
  } catch (err) {
    console.error('create-employee-user error:', err instanceof Error ? err.message : err);

    // 12. Clean up partially created records created by THIS request
    if (createdUserId && admin) {
      const { error: roleCleanupError } = await admin.from('user_roles').delete().eq('user_id', createdUserId);
      if (roleCleanupError) console.error('Role cleanup failed:', roleCleanupError.message);

      const { error: cleanupError } = await admin.auth.admin.deleteUser(createdUserId);
      if (cleanupError) console.error('Auth cleanup failed:', cleanupError.message);
    }

    return jsonResponse(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to provision employee account',
      },
      500,
    );
  }
});

// ---------------------------------------------------------------------------

async function sendInvitation(
  admin: SupabaseClient,
  employee: EmployeeRow,
  hashedToken: string,
  appUrl: string,
  triggeredBy: string,
): Promise<DeliveryOutcome> {
  try {
    const brand = await loadBrand(admin);
    // Link points at OUR page, which verifies the token only when the person clicks
    // the button. Mail scanners that pre-fetch URLs therefore cannot use up the token.
    const activationUrl = `${appUrl}/accept-invite?token_hash=${encodeURIComponent(hashedToken)}&type=invite`;

    // Each generated token is a distinct invitation, so each gets its own key.
    // Duplicate/rapid re-invites are blocked by the cooldown + daily cap instead.
    const row = await ensureEmailLog(admin, {
      eventType: 'employee_invitation',
      entityType: 'employee',
      entityId: employee.id,
      recipientEmail: employee.email,
      recipientUserId: employee.user_id,
      dedupeKey: `employee_invitation:${employee.id}:${crypto.randomUUID()}`,
      triggeredBy,
    });

    return await sendLoggedEmail(admin, row, () =>
      invitationEmail({
        companyName: brand.companyName,
        logoUrl: brand.logoUrl,
        fullName: employee.full_name,
        employeeCode: employee.employee_code,
        designation: employee.designation,
        activationUrl,
        validityNote: 'This link can be used once and expires after a limited time.',
      }),
    );
  } catch (err) {
    console.error('Invitation email failed:', err instanceof Error ? err.message : err);
    return 'failed';
  }
}

async function sendAccountCreated(
  admin: SupabaseClient,
  employee: EmployeeRow,
  brand: { companyName: string; logoUrl: string | null },
  appUrl: string | null,
  triggeredBy: string,
): Promise<DeliveryOutcome> {
  if (!appUrl || !Deno.env.get('RESEND_API_KEY')) return 'not_configured';
  try {
    const row = await ensureEmailLog(admin, {
      eventType: 'employee_account_created',
      entityType: 'employee',
      entityId: employee.id,
      recipientEmail: employee.email,
      recipientUserId: employee.user_id,
      dedupeKey: `employee_account_created:${employee.id}`,
      triggeredBy,
    });
    return await sendLoggedEmail(admin, row, () =>
      accountCreatedEmail({
        companyName: brand.companyName,
        logoUrl: brand.logoUrl,
        fullName: employee.full_name,
        employeeCode: employee.employee_code,
        signInUrl: `${appUrl}/login`,
      }),
    );
  } catch (err) {
    console.error('Account-created email failed:', err instanceof Error ? err.message : err);
    return 'failed';
  }
}

async function resendInvitation(
  admin: SupabaseClient,
  callerId: string,
  employeeId: unknown,
): Promise<Response> {
  if (typeof employeeId !== 'string' || !UUID_RE.test(employeeId)) {
    return jsonResponse({ error: 'A valid employeeId is required' }, 400);
  }

  const appUrl = getAppUrl();
  if (!appUrl) {
    return jsonResponse({ error: 'APP_URL secret is missing or invalid on the server.' }, 500);
  }
  if (!Deno.env.get('RESEND_API_KEY')) {
    return jsonResponse({ error: 'RESEND_API_KEY is not configured on the server.' }, 500);
  }

  const { data: employee, error } = await admin
    .from('employees')
    .select(EMPLOYEE_COLUMNS)
    .eq('id', employeeId)
    .maybeSingle();
  if (error) return jsonResponse({ error: 'Unable to load employee record' }, 500);
  if (!employee) return jsonResponse({ error: 'Employee record not found' }, 404);

  // No Auth user yet: tell the caller to use the normal create flow.
  if (!employee.user_id) {
    return jsonResponse(
      { error: 'This employee has no login account yet. Create the account first.' },
      409,
    );
  }

  const { data: authUser, error: userError } = await admin.auth.admin.getUserById(employee.user_id);
  if (userError || !authUser?.user) {
    return jsonResponse({ error: 'Unable to load the login account' }, 500);
  }
  if (authUser.user.email_confirmed_at || authUser.user.last_sign_in_at) {
    return jsonResponse(
      { error: 'This employee has already activated their account. Use "Forgot password" instead.' },
      409,
    );
  }

  // Duplicate-invitation protection: cooldown and daily cap.
  const { data: recent } = await admin
    .from('email_logs')
    .select('created_at, status')
    .eq('event_type', 'employee_invitation')
    .eq('entity_id', employee.id)
    .gte('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    .order('created_at', { ascending: false });
  const live = (recent ?? []).filter((r: { status: string }) => r.status !== 'failed');
  if (live.length > 0 && Date.now() - new Date(live[0].created_at).getTime() < RESEND_COOLDOWN_MS) {
    return jsonResponse({ error: 'An invitation was sent a moment ago. Please wait two minutes.' }, 429);
  }
  if (live.length >= MAX_INVITES_PER_DAY) {
    return jsonResponse({ error: 'Daily invitation limit reached for this employee.' }, 429);
  }

  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
    type: 'invite',
    email: employee.email.trim().toLowerCase(),
    options: {
      data: { full_name: employee.full_name },
      redirectTo: `${appUrl}/accept-invite`,
    },
  });
  if (linkError || !linkData?.properties?.hashed_token) {
    console.error('Invitation re-generation failed:', linkError?.message);
    return jsonResponse({ error: 'Could not generate a new invitation link' }, 400);
  }

  const outcome = await sendInvitation(admin, employee, linkData.properties.hashed_token, appUrl, callerId);
  return jsonResponse(
    {
      ok: outcome === 'accepted',
      invitation: { method: 'invite', emailAccepted: outcome === 'accepted', detail: describeOutcome(outcome) },
      message: describeOutcome(outcome),
    },
    outcome === 'accepted' ? 200 : 502,
  );
}
