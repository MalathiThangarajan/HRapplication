export interface SendEmailPayload {
  to: string | string[];
  subject: string;
  html: string;
  /** Optional plain-text alternative (improves deliverability). */
  text?: string;
  /**
   * Optional Resend Idempotency-Key (1-256 chars, kept 24h). A retry with the
   * same key never produces a second email.
   */
  idempotencyKey?: string;
  replyTo?: string;
  tags?: { name: string; value: string }[];
}

export interface SendEmailResult {
  /** true only means the provider API ACCEPTED the message, not that it was delivered. */
  sent: boolean;
  skipped?: boolean;
  reason?: string;
  id?: string;
  statusCode?: number;
}

export async function sendResendEmail(payload: SendEmailPayload): Promise<SendEmailResult> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const fromEmail = Deno.env.get('RESEND_FROM_EMAIL') || 'NexusHR <onboarding@resend.dev>';

  if (!apiKey) {
    return {
      sent: false,
      skipped: true,
      reason: 'RESEND_API_KEY secret is not configured in Supabase Edge Function secrets.',
    };
  }

  const recipients = Array.isArray(payload.to) ? payload.to : [payload.to];
  if (recipients.length === 0) {
    return { sent: false, skipped: true, reason: 'No recipients provided' };
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  if (payload.idempotencyKey) {
    headers['Idempotency-Key'] = payload.idempotencyKey;
  }

  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from: fromEmail,
        to: recipients,
        subject: payload.subject,
        html: payload.html,
        ...(payload.text ? { text: payload.text } : {}),
        ...(payload.replyTo ? { reply_to: payload.replyTo } : {}),
        ...(payload.tags?.length ? { tags: payload.tags } : {}),
      }),
    });
  } catch (err) {
    console.error('Resend network error:', err instanceof Error ? err.message : err);
    return { sent: false, reason: 'Could not reach the email provider' };
  }

  if (!res.ok) {
    // Log the provider's explanation server-side only. It is never returned to browsers.
    const errText = await res.text();
    console.error('Resend API error:', res.status, errText);
    return {
      sent: false,
      statusCode: res.status,
      reason: `Email provider returned status ${res.status}`,
    };
  }

  const data = await res.json().catch(() => null);
  if (!data?.id) {
    return { sent: false, statusCode: res.status, reason: 'Email provider did not return a message id' };
  }
  return { sent: true, id: data.id, statusCode: res.status };
}

export function renderBrandedEmail(options: {
  companyName: string;
  preheader: string;
  title: string;
  badgeText: string;
  badgeColor: 'navy' | 'green' | 'red' | 'amber';
  bodyHtml: string;
  footerNote?: string;
}): string {
  const badgeStyles: Record<string, string> = {
    navy: 'background:#E0E7FF;color:#1E3A8A;',
    green: 'background:#D1FAE5;color:#065F46;',
    red: 'background:#FEE2E2;color:#991B1B;',
    amber: 'background:#FEF3C7;color:#92400E;',
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${options.title}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <span style="display:none;max-height:0;overflow:hidden;">${options.preheader}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F1F5F9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:0 4px 12px rgba(15,23,42,0.06);">
          <tr>
            <td style="background:#0F172A;padding:24px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="font-size:20px;font-weight:700;color:#FFFFFF;letter-spacing:-0.02em;">${options.companyName}</span>
                    <div style="font-size:12px;color:#94A3B8;margin-top:4px;">Enterprise Human Resource Management</div>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;padding:6px 12px;border-radius:9999px;font-size:12px;font-weight:600;${badgeStyles[options.badgeColor]}">${options.badgeText}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 16px;font-size:22px;font-weight:700;color:#0F172A;">${options.title}</h1>
              <div style="font-size:15px;line-height:1.6;color:#334155;">
                ${options.bodyHtml}
              </div>
            </td>
          </tr>
          <tr>
            <td style="background:#F8FAFC;padding:20px 32px;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;line-height:1.5;">
              ${options.footerNote || `This is an automated message from ${options.companyName} HRMS. Please do not reply directly to this email.`}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
