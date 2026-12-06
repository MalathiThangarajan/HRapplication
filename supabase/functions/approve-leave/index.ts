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

    const { applicationId, decision, remarks } = await req.json();
    if (!applicationId || !['APPROVED', 'REJECTED'].includes(decision)) {
      return jsonResponse({ error: 'Valid applicationId and decision (APPROVED/REJECTED) are required' }, 400);
    }

    // Call transactional PostgreSQL RPC using the caller's JWT so auth.uid() & is_hr_admin() apply
    const { data: updatedApp, error: rpcError } = await userClient.rpc('review_leave_application', {
      p_application_id: applicationId,
      p_decision: decision,
      p_remarks: remarks ?? null,
    });

    if (rpcError) {
      return jsonResponse({ error: rpcError.message }, 400);
    }

    // Send email notification to the employee using service role lookup
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: appDetails } = await adminClient
      .from('leave_applications')
      .select(`
        id, application_code, leave_type, start_date, end_date, total_days, status, hr_remarks,
        employee:employees!inner(full_name, email, employee_code)
      `)
      .eq('id', applicationId)
      .single();

    const { data: settings } = await adminClient
      .from('company_settings')
      .select('company_name')
      .eq('id', 1)
      .maybeSingle();

    const companyName = settings?.company_name || 'NexusHR Technologies';
    const emp = appDetails
      ? (Array.isArray(appDetails.employee) ? appDetails.employee[0] : appDetails.employee)
      : null;

    let emailResult: unknown = { skipped: true };
    if (emp?.email && appDetails) {
      const isApproved = appDetails.status === 'APPROVED';
      const html = renderBrandedEmail({
        companyName,
        preheader: `Your leave request ${appDetails.application_code} has been ${appDetails.status}`,
        title: `Leave Application ${isApproved ? 'Approved' : 'Rejected'}`,
        badgeText: appDetails.status,
        badgeColor: isApproved ? 'green' : 'red',
        bodyHtml: `
          <p style="margin:0 0 16px;">Hello <strong>${emp.full_name}</strong>,</p>
          <p style="margin:0 0 16px;">Your leave request has been reviewed by HR. Here are the decision details:</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;margin-bottom:20px;">
            <tr>
              <td style="padding:16px;">
                <div style="margin-bottom:8px;"><strong>Application ID:</strong> ${appDetails.application_code}</div>
                <div style="margin-bottom:8px;"><strong>Employee ID:</strong> ${emp.employee_code}</div>
                <div style="margin-bottom:8px;"><strong>Leave Type:</strong> ${String(appDetails.leave_type).toUpperCase()}</div>
                <div style="margin-bottom:8px;"><strong>Dates:</strong> ${appDetails.start_date} to ${appDetails.end_date} (${appDetails.total_days} day(s))</div>
                <div style="margin-bottom:8px;"><strong>Status:</strong> <strong style="color:${isApproved ? '#059669' : '#DC2626'};">${appDetails.status}</strong></div>
                ${appDetails.hr_remarks ? `<div><strong>HR Remarks:</strong> ${appDetails.hr_remarks}</div>` : ''}
              </td>
            </tr>
          </table>
          <p style="margin:0;font-size:13px;color:#475569;">Log in to your Employee Portal to view your updated leave balance.</p>
        `,
      });

      emailResult = await sendResendEmail({
        to: emp.email,
        subject: `[${companyName}] Leave ${appDetails.status}: ${appDetails.application_code}`,
        html,
      });
    }

    return jsonResponse({ ok: true, application: updatedApp, email: emailResult });
  } catch (err) {
    console.error('approve-leave error:', err);
    return jsonResponse({ ok: false, error: 'Failed to process leave review' }, 500);
  }
});
