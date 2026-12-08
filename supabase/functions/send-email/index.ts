// send-email: single, authorised entry point for event-driven HR emails.
//
// Request  : POST { event_type, application_id? | employee_id? | attendance_id? }
// Response : { ok, sent, duplicate, blocked, failed, results: [{ to, outcome }] }
//            `sent` = emails the provider API ACCEPTED. It is not proof of delivery;
//            delivery is confirmed later by the resend-webhook function.
//
// The browser never supplies recipients, subjects or bodies. Recipients are
// resolved here from the database, after the caller's permission is checked.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  authenticate,
  getAppUrl,
  loadBrand,
  loadHrRecipients,
  UUID_RE,
} from '../_shared/context.ts';
import {
  ensureEmailLog,
  sendLoggedEmail,
  type DeliveryOutcome,
  type EmailLogRow,
} from '../_shared/emailDelivery.ts';
import {
  attendanceCorrectedEmail,
  employeeProfileUpdatedEmail,
  leaveDecisionEmail,
  leaveSubmittedEmployeeEmail,
  leaveSubmittedHrEmail,
  type BuiltEmail,
  type LeaveEmailData,
  type ProfileChange,
} from '../_shared/emailTemplates.ts';

type Results = { to: 'employee' | 'hr'; outcome: DeliveryOutcome }[];

function summarize(results: Results) {
  const count = (o: DeliveryOutcome) => results.filter((r) => r.outcome === o).length;
  return {
    ok: true,
    sent: count('accepted'),
    duplicate: count('duplicate') + count('in_progress'),
    blocked: count('blocked'),
    failed: count('failed') + count('not_configured'),
    not_configured: count('not_configured') > 0,
    results,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const auth = await authenticate(req);
    if (!auth.ok) return auth.response;
    const { user, admin, isHr } = auth;

    const body = await req.json().catch(() => null);
    const eventType = body?.event_type;

    switch (eventType) {
      case 'leave_submitted':
      case 'leave_approved':
      case 'leave_rejected':
        return await handleLeave(admin, user.id, isHr, eventType, body?.application_id);

      case 'employee_profile_updated':
        if (!isHr) return jsonResponse({ error: 'Forbidden: HR Admin access required' }, 403);
        return await flushPending(admin, 'employee_profile_updated', 'employee', body?.employee_id);

      case 'attendance_corrected':
        if (!isHr) return jsonResponse({ error: 'Forbidden: HR Admin access required' }, 403);
        return await flushPending(admin, 'attendance_corrected', 'attendance', body?.attendance_id);

      default:
        return jsonResponse({ error: 'Unsupported event_type' }, 400);
    }
  } catch (err) {
    console.error('send-email error:', err instanceof Error ? err.message : err);
    return jsonResponse({ ok: false, error: 'Failed to process email request' }, 500);
  }
});

// ---------------------------------------------------------------------------
// Leave events
// ---------------------------------------------------------------------------

async function handleLeave(
  admin: SupabaseClient,
  callerId: string,
  callerIsHr: boolean,
  eventType: 'leave_submitted' | 'leave_approved' | 'leave_rejected',
  applicationId: unknown,
): Promise<Response> {
  if (typeof applicationId !== 'string' || !UUID_RE.test(applicationId)) {
    return jsonResponse({ error: 'A valid application_id is required' }, 400);
  }

  const { data: app, error: appErr } = await admin
    .from('leave_applications')
    .select(
      'id, application_code, employee_id, leave_type, start_date, end_date, total_days, reason, status, hr_remarks',
    )
    .eq('id', applicationId)
    .maybeSingle();
  if (appErr) {
    console.error('Leave lookup failed:', appErr.message);
    return jsonResponse({ error: 'Unable to load leave application' }, 500);
  }
  if (!app) return jsonResponse({ error: 'Leave application not found' }, 404);

  const { data: emp, error: empErr } = await admin
    .from('employees')
    .select('id, user_id, employee_code, full_name, email, department_id')
    .eq('id', app.employee_id)
    .maybeSingle();
  if (empErr || !emp) return jsonResponse({ error: 'Employee record not found' }, 404);

  // ---- Permission and state checks --------------------------------------
  if (eventType === 'leave_submitted') {
    if (emp.user_id !== callerId) return jsonResponse({ error: 'Forbidden' }, 403);
    if (app.status !== 'PENDING') {
      return jsonResponse({ error: 'Leave application is no longer pending' }, 409);
    }
  } else {
    if (!callerIsHr) return jsonResponse({ error: 'Forbidden: HR Admin access required' }, 403);
    const expected = eventType === 'leave_approved' ? 'APPROVED' : 'REJECTED';
    if (app.status !== expected) {
      return jsonResponse({ error: `Leave application is not ${expected}` }, 409);
    }
  }

  let department: string | null = null;
  if (emp.department_id) {
    const { data: dept } = await admin
      .from('departments')
      .select('name')
      .eq('id', emp.department_id)
      .maybeSingle();
    department = dept?.name ?? null;
  }

  const brand = await loadBrand(admin);
  const appUrl = getAppUrl();
  const leave: LeaveEmailData = {
    applicationCode: app.application_code,
    employeeName: emp.full_name,
    employeeCode: emp.employee_code,
    department,
    leaveType: app.leave_type,
    startDate: app.start_date,
    endDate: app.end_date,
    totalDays: app.total_days,
    reason: app.reason,
    hrRemarks: app.hr_remarks,
  };
  const common = { companyName: brand.companyName, logoUrl: brand.logoUrl, appUrl };

  const results: Results = [];
  const deliver = async (
    to: 'employee' | 'hr',
    dedupeKey: string,
    email: string | null,
    userId: string | null,
    build: () => BuiltEmail,
  ) => {
    if (!email) return;
    try {
      const row = await ensureEmailLog(admin, {
        eventType,
        entityType: 'leave_application',
        entityId: app.id,
        recipientEmail: email,
        recipientUserId: userId,
        dedupeKey,
        metadata: { application_code: app.application_code },
        triggeredBy: callerId,
      });
      results.push({ to, outcome: await sendLoggedEmail(admin, row, build) });
    } catch (err) {
      console.error('Leave email failed:', err instanceof Error ? err.message : err);
      results.push({ to, outcome: 'failed' });
    }
  };

  if (eventType === 'leave_submitted') {
    // Confirmation to the employee.
    await deliver('employee', `leave_submitted:${app.id}:employee`, emp.email, emp.user_id, () =>
      leaveSubmittedEmployeeEmail({ ...common, leave }),
    );

    // Notification to every HR admin mailbox (never twice to the same address).
    const hr = await loadHrRecipients(admin, brand.companyEmail);
    const employeeEmail = String(emp.email ?? '').toLowerCase();
    for (const recipient of hr) {
      if (recipient.email === employeeEmail) continue;
      await deliver(
        'hr',
        `leave_submitted:${app.id}:hr:${recipient.userId ?? recipient.email}`,
        recipient.email,
        recipient.userId,
        () => leaveSubmittedHrEmail({ ...common, leave }),
      );
    }
  } else {
    const approved = eventType === 'leave_approved';
    await deliver('employee', `${eventType}:${app.id}`, emp.email, emp.user_id, () =>
      leaveDecisionEmail({ ...common, leave, approved }),
    );
  }

  return jsonResponse(summarize(results));
}

// ---------------------------------------------------------------------------
// Rows queued by database triggers (profile updates, attendance corrections)
// ---------------------------------------------------------------------------

async function flushPending(
  admin: SupabaseClient,
  eventType: 'employee_profile_updated' | 'attendance_corrected',
  entityType: 'employee' | 'attendance',
  entityId: unknown,
): Promise<Response> {
  if (typeof entityId !== 'string' || !UUID_RE.test(entityId)) {
    return jsonResponse({ error: 'A valid id is required' }, 400);
  }

  const { data: rows, error } = await admin
    .from('email_logs')
    .select(
      'id, event_type, entity_type, entity_id, recipient_email, recipient_user_id, status, attempts, provider_message_id, metadata, updated_at',
    )
    .eq('event_type', eventType)
    .eq('entity_type', entityType)
    .eq('entity_id', entityId)
    .in('status', ['pending', 'failed', 'sending'])
    .order('created_at', { ascending: true })
    .limit(20);
  if (error) {
    console.error('Pending email lookup failed:', error.message);
    return jsonResponse({ error: 'Unable to load queued emails' }, 500);
  }

  const brand = await loadBrand(admin);
  const appUrl = getAppUrl();
  const results: Results = [];

  for (const row of (rows ?? []) as EmailLogRow[]) {
    try {
      const build = await buildQueuedEmail(admin, row, brand, appUrl);
      results.push({ to: 'employee', outcome: await sendLoggedEmail(admin, row, build) });
    } catch (err) {
      console.error('Queued email failed:', err instanceof Error ? err.message : err);
      results.push({ to: 'employee', outcome: 'failed' });
    }
  }
  return jsonResponse(summarize(results));
}

async function buildQueuedEmail(
  admin: SupabaseClient,
  row: EmailLogRow,
  brand: { companyName: string; logoUrl: string | null },
  appUrl: string | null,
): Promise<() => BuiltEmail> {
  const meta = (row.metadata ?? {}) as Record<string, unknown>;

  if (row.event_type === 'employee_profile_updated') {
    const { data: emp } = await admin
      .from('employees')
      .select('full_name')
      .eq('id', row.entity_id)
      .maybeSingle();
    const changes = (meta.changes ?? {}) as Record<string, ProfileChange>;
    return () =>
      employeeProfileUpdatedEmail({
        companyName: brand.companyName,
        logoUrl: brand.logoUrl,
        appUrl,
        fullName: emp?.full_name ?? 'there',
        changes,
      });
  }

  if (row.event_type === 'attendance_corrected') {
    const employeeId = String(meta.employee_id ?? '');
    const { data: emp } = await admin
      .from('employees')
      .select('full_name')
      .eq('id', employeeId)
      .maybeSingle();
    return () =>
      attendanceCorrectedEmail({
        companyName: brand.companyName,
        logoUrl: brand.logoUrl,
        appUrl,
        fullName: emp?.full_name ?? 'there',
        attendanceDate: String(meta.attendance_date ?? ''),
        status: String(meta.status ?? 'updated'),
        totalHours: String(meta.total_hours ?? '0'),
      });
  }

  throw new Error(`No template for ${row.event_type}`);
}
