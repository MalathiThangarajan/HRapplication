import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { renderBrandedEmail, sendResendEmail } from '../_shared/resend.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const { applicationId } = await req.json();
    if (!applicationId) {
      return jsonResponse({ error: 'applicationId is required' }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: app, error: appErr } = await adminClient
      .from('leave_applications')
      .select(`
        id, application_code, leave_type, start_date, end_date, total_days, reason, status,
        employee:employees!inner(id, user_id, employee_code, full_name, email, department:departments(name))
      `)
      .eq('id', applicationId)
      .single();

    if (appErr || !app) {
      return jsonResponse({ error: 'Leave application not found' }, 404);
    }

    const emp = Array.isArray(app.employee) ? app.employee[0] : app.employee;
    if (emp?.user_id !== user.id) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    const { data: settings } = await adminClient
      .from('company_settings')
      .select('company_name, company_email')
      .eq('id', 1)
      .maybeSingle();

    const { data: hrRoles } = await adminClient
      .from('user_roles')
      .select('user_id')
      .eq('role', 'hr_admin');

    const hrUserIds = (hrRoles ?? []).map((r) => r.user_id);
    let hrEmails: string[] = [];
    if (hrUserIds.length > 0) {
      const { data: hrProfiles } = await adminClient
        .from('profiles')
        .select('email')
        .in('id', hrUserIds);
      hrEmails = (hrProfiles ?? []).map((p) => p.email).filter(Boolean);
    }

    if (hrEmails.length === 0 && settings?.company_email) {
      hrEmails = [settings.company_email];
    }

    const companyName = settings?.company_name || 'NexusHR Technologies';
    const dept = Array.isArray(emp?.department) ? emp.department[0]?.name : emp?.department?.name;

    const html = renderBrandedEmail({
      companyName,
      preheader: `New leave application ${app.application_code} from ${emp?.full_name}`,
      title: 'New Leave Application Received',
      badgeText: 'Action Required',
      badgeColor: 'amber',
      bodyHtml: `
        <p style="margin:0 0 16px;">Hello HR Team,</p>
        <p style="margin:0 0 16px;"><strong>${emp?.full_name}</strong> (${emp?.employee_code}) has submitted a new leave request awaiting review.</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;margin-bottom:20px;">
          <tr>
            <td style="padding:16px;">
              <div style="margin-bottom:8px;"><strong>Application ID:</strong> ${app.application_code}</div>
              <div style="margin-bottom:8px;"><strong>Employee:</strong> ${emp?.full_name} (${emp?.employee_code})</div>
              <div style="margin-bottom:8px;"><strong>Department:</strong> ${dept || 'General'}</div>
              <div style="margin-bottom:8px;"><strong>Leave Type:</strong> ${String(app.leave_type).toUpperCase()}</div>
              <div style="margin-bottom:8px;"><strong>Dates:</strong> ${app.start_date} to ${app.end_date} (${app.total_days} day(s))</div>
              <div><strong>Reason:</strong> ${app.reason}</div>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:13px;color:#475569;">Please log in to the HR Admin Portal to review, approve, or reject this application.</p>
      `,
    });

    const emailResult = await sendResendEmail({
      to: hrEmails,
      subject: `[${companyName}] New Leave Request ${app.application_code} — ${emp?.full_name}`,
      html,
    });

    return jsonResponse({ ok: true, recipients: hrEmails.length, email: emailResult });
  } catch (err) {
    console.error('notify-hr-leave error:', err);
    return jsonResponse({ ok: false, error: 'Failed to notify HR' }, 500);
  }
});
