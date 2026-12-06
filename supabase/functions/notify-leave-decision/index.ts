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

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: roleRow } = await adminClient
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();

    if (roleRow?.role !== 'hr_admin') {
      return jsonResponse({ error: 'Forbidden: HR Admin role required' }, 403);
    }

    const { applicationId } = await req.json();
    if (!applicationId) {
      return jsonResponse({ error: 'applicationId is required' }, 400);
    }

    const { data: app, error: appErr } = await adminClient
      .from('leave_applications')
      .select(`
        id, application_code, leave_type, start_date, end_date, total_days, status, hr_remarks,
        employee:employees!inner(full_name, email, employee_code)
      `)
      .eq('id', applicationId)
      .single();

    if (appErr || !app) {
      return jsonResponse({ error: 'Leave application not found' }, 404);
    }

    const emp = Array.isArray(app.employee) ? app.employee[0] : app.employee;
    if (!emp?.email) {
      return jsonResponse({ error: 'Employee email not found' }, 400);
    }

    const { data: settings } = await adminClient
      .from('company_settings')
      .select('company_name')
      .eq('id', 1)
      .maybeSingle();

    const companyName = settings?.company_name || 'NexusHR Technologies';
    const isApproved = app.status === 'APPROVED';

    const html = renderBrandedEmail({
      companyName,
      preheader: `Your leave request ${app.application_code} has been ${app.status}`,
      title: `Leave Application ${isApproved ? 'Approved' : 'Rejected'}`,
      badgeText: app.status,
      badgeColor: isApproved ? 'green' : 'red',
      bodyHtml: `
        <p style="margin:0 0 16px;">Hello <strong>${emp.full_name}</strong>,</p>
        <p style="margin:0 0 16px;">Your leave request has been reviewed by HR. Here are the decision details:</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;margin-bottom:20px;">
          <tr>
            <td style="padding:16px;">
              <div style="margin-bottom:8px;"><strong>Application ID:</strong> ${app.application_code}</div>
              <div style="margin-bottom:8px;"><strong>Employee ID:</strong> ${emp.employee_code}</div>
              <div style="margin-bottom:8px;"><strong>Leave Type:</strong> ${String(app.leave_type).toUpperCase()}</div>
              <div style="margin-bottom:8px;"><strong>Dates:</strong> ${app.start_date} to ${app.end_date} (${app.total_days} day(s))</div>
              <div style="margin-bottom:8px;"><strong>Status:</strong> <strong style="color:${isApproved ? '#059669' : '#DC2626'};">${app.status}</strong></div>
              ${app.hr_remarks ? `<div><strong>HR Remarks:</strong> ${app.hr_remarks}</div>` : ''}
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:13px;color:#475569;">Log in to your Employee Portal to view your updated leave balance and application history.</p>
      `,
    });

    const emailResult = await sendResendEmail({
      to: emp.email,
      subject: `[${companyName}] Leave ${app.status}: ${app.application_code}`,
      html,
    });

    return jsonResponse({ ok: true, email: emailResult });
  } catch (err) {
    console.error('notify-leave-decision error:', err);
    return jsonResponse({ ok: false, error: 'Failed to send leave decision email' }, 500);
  }
});
