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
    if (userError || !user || !user.email) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const deviceInfo = typeof body?.deviceInfo === 'string' && body.deviceInfo.trim()
      ? body.deviceInfo.trim().slice(0, 200)
      : req.headers.get('user-agent')?.slice(0, 200) || 'Web Browser';
    const loginTimestamp = typeof body?.loginTime === 'string' && body.loginTime
      ? body.loginTime
      : new Date().toISOString();

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: settings } = await adminClient
      .from('company_settings')
      .select('company_name, timezone')
      .eq('id', 1)
      .maybeSingle();

    const { data: profile } = await adminClient
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle();

    const companyName = settings?.company_name || 'NexusHR Technologies';
    const displayName = profile?.full_name || user.email;
    const formattedDate = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full',
      timeStyle: 'medium',
      timeZone: settings?.timezone || 'UTC',
    }).format(new Date(loginTimestamp));

    const html = renderBrandedEmail({
      companyName,
      preheader: `Successful sign-in to your ${companyName} HRMS account`,
      title: 'New Sign-In to Your HRMS Account',
      badgeText: 'Security Alert',
      badgeColor: 'navy',
      bodyHtml: `
        <p style="margin:0 0 16px;">Hello <strong>${displayName}</strong>,</p>
        <p style="margin:0 0 16px;">A successful sign-in (with required verification) was detected on your ${companyName} HRMS account.</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;margin-bottom:20px;">
          <tr>
            <td style="padding:16px;">
              <div style="margin-bottom:8px;"><strong>Account Email:</strong> ${user.email}</div>
              <div style="margin-bottom:8px;"><strong>Date &amp; Time:</strong> ${formattedDate}</div>
              <div><strong>Device / Browser:</strong> ${deviceInfo}</div>
            </td>
          </tr>
        </table>
        <div style="background:#FEF3C7;border-left:4px solid #D97706;padding:12px 16px;border-radius:4px;color:#92400E;font-size:13px;">
          <strong>Security Advice:</strong> If you did not initiate this login, immediately change your password, review your 2FA authenticator settings, and notify your HR / IT security administrator.
        </div>
      `,
    });

    const emailResult = await sendResendEmail({
      to: user.email,
      subject: `[${companyName}] Successful Login Notification`,
      html,
    });

    // Record non-blocking in-app notification
    await adminClient.from('notifications').insert({
      recipient_user_id: user.id,
      title: 'Security Login Alert',
      message: `Successful sign-in recorded on ${formattedDate} (${deviceInfo.slice(0, 60)}).`,
      type: 'security_alert',
      link_path: '/profile',
      metadata: { deviceInfo, loginTimestamp },
    });

    return jsonResponse({ ok: true, email: emailResult });
  } catch (err) {
    console.error('send-login-alert error:', err);
    return jsonResponse({ ok: false, error: 'Failed to process login alert' }, 500);
  }
});
