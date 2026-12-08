// Reusable, responsive NexusHR email templates.
//
// Pure module: no Deno APIs and no network, so it can be unit-tested in Node.
// Every value interpolated into HTML goes through escapeHtml(). Links must be
// https (or http://localhost for local development).

export type EmailTone = 'navy' | 'green' | 'red' | 'amber';

export interface EmailDetail {
  label: string;
  value: string;
}

export interface EmailContent {
  companyName: string;
  logoUrl?: string | null;
  subject: string;
  preheader: string;
  title: string;
  badge: { text: string; tone: EmailTone };
  greeting: string;
  paragraphs: string[];
  details?: EmailDetail[];
  cta?: { label: string; url: string; note?: string };
  closing?: string[];
  footerNote?: string;
}

export interface BuiltEmail {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

/** Accepts https URLs, and http only for localhost. Anything else is rejected. */
export function assertSafeUrl(raw: string, what = 'URL'): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${what} is not a valid URL`);
  }
  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new Error(`${what} must use https`);
  }
  return url.toString();
}

const TONE_STYLES: Record<EmailTone, string> = {
  navy: 'background:#E0E7FF;color:#1E3A8A;',
  green: 'background:#D1FAE5;color:#065F46;',
  red: 'background:#FEE2E2;color:#991B1B;',
  amber: 'background:#FEF3C7;color:#92400E;',
};

/** Formats a YYYY-MM-DD date string as "7 Dec 2026" (no timezone shifting). */
export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function buildEmail(c: EmailContent): BuiltEmail {
  const company = escapeHtml(c.companyName);
  const logo =
    c.logoUrl && /^https:\/\//i.test(c.logoUrl)
      ? `<img src="${escapeHtml(c.logoUrl)}" alt="${company}" height="32" style="display:block;height:32px;max-width:160px;margin-bottom:8px;border:0;" />`
      : '';

  const paragraphsHtml = c.paragraphs
    .map((p) => `<p style="margin:0 0 16px;">${escapeHtml(p)}</p>`)
    .join('\n');

  const detailsHtml =
    c.details && c.details.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;margin:0 0 20px;">
  <tr><td style="padding:16px;">
${c.details
  .map(
    (d) =>
      `    <div style="margin-bottom:8px;font-size:14px;"><strong style="color:#0F172A;">${escapeHtml(d.label)}:</strong> <span style="color:#334155;">${escapeHtml(d.value)}</span></div>`,
  )
  .join('\n')}
  </td></tr>
</table>`
      : '';

  let ctaHtml = '';
  let ctaText = '';
  if (c.cta) {
    const safeUrl = assertSafeUrl(c.cta.url, 'Button link');
    ctaHtml = `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:8px 0 20px;">
  <tr><td class="btn" style="border-radius:8px;background:#1E3A8A;">
    <a href="${escapeHtml(safeUrl)}" target="_blank" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:8px;">${escapeHtml(c.cta.label)}</a>
  </td></tr>
</table>
<p style="margin:0 0 16px;font-size:12px;color:#64748B;word-break:break-all;">If the button does not work, copy and paste this link into your browser:<br />${escapeHtml(safeUrl)}</p>${
      c.cta.note
        ? `\n<p style="margin:0 0 16px;font-size:13px;color:#475569;">${escapeHtml(c.cta.note)}</p>`
        : ''
    }`;
    ctaText = `${c.cta.label}: ${safeUrl}${c.cta.note ? `\n${c.cta.note}` : ''}`;
  }

  const closingHtml = (c.closing ?? [])
    .map((p) => `<p style="margin:0 0 12px;font-size:13px;color:#475569;">${escapeHtml(p)}</p>`)
    .join('\n');

  const footer =
    c.footerNote ??
    `This is an automated message from ${c.companyName} HRMS. Please do not reply directly to this email.`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(c.title)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .container { width: 100% !important; border-radius: 0 !important; }
      .px { padding-left: 20px !important; padding-right: 20px !important; }
      .btn, .btn a { display: block !important; text-align: center !important; }
      .stack { display: block !important; width: 100% !important; text-align: left !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(c.preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F1F5F9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" class="container" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td class="px" style="background:#0F172A;padding:24px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td class="stack">
                    ${logo}
                    <span style="font-size:20px;font-weight:700;color:#FFFFFF;letter-spacing:-0.02em;">${company}</span>
                    <div style="font-size:12px;color:#94A3B8;margin-top:4px;">NexusHR &middot; Human Resource Management</div>
                  </td>
                  <td class="stack" align="right" style="padding-top:4px;">
                    <span style="display:inline-block;padding:6px 12px;border-radius:9999px;font-size:12px;font-weight:600;${TONE_STYLES[c.badge.tone]}">${escapeHtml(c.badge.text)}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="px" style="padding:32px;">
              <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:700;color:#0F172A;">${escapeHtml(c.title)}</h1>
              <div style="font-size:15px;line-height:1.6;color:#334155;">
                <p style="margin:0 0 16px;">${escapeHtml(c.greeting)}</p>
${paragraphsHtml}
${detailsHtml}
${ctaHtml}
${closingHtml}
              </div>
            </td>
          </tr>
          <tr>
            <td class="px" style="background:#F8FAFC;padding:20px 32px;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;line-height:1.5;">
              ${escapeHtml(footer)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    c.title,
    '',
    c.greeting,
    '',
    ...c.paragraphs.flatMap((p) => [p, '']),
    ...(c.details && c.details.length > 0
      ? [...c.details.map((d) => `${d.label}: ${d.value}`), '']
      : []),
    ...(ctaText ? [ctaText, ''] : []),
    ...(c.closing ?? []).flatMap((p) => [p, '']),
    '--',
    footer,
  ].join('\n');

  return { subject: c.subject, html, text };
}

// ---------------------------------------------------------------------------
// Event templates
// ---------------------------------------------------------------------------

interface Brand {
  companyName: string;
  logoUrl?: string | null;
}

export function invitationEmail(
  b: Brand & {
    fullName: string;
    employeeCode?: string | null;
    designation?: string | null;
    activationUrl: string;
    validityNote: string;
  },
): BuiltEmail {
  return buildEmail({
    ...b,
    subject: `[${b.companyName}] You're invited to join NexusHR`,
    preheader: `Activate your ${b.companyName} account and set your password`,
    title: 'Welcome aboard — activate your account',
    badge: { text: 'Invitation', tone: 'navy' },
    greeting: `Hello ${b.fullName},`,
    paragraphs: [
      `${b.companyName} has created an HR account for you. Use the button below to activate it and choose your password.`,
    ],
    details: [
      ...(b.employeeCode ? [{ label: 'Employee ID', value: b.employeeCode }] : []),
      ...(b.designation ? [{ label: 'Designation', value: b.designation }] : []),
    ],
    cta: { label: 'Activate my account', url: b.activationUrl, note: b.validityNote },
    closing: [
      'For your security this link works once. If it has expired, ask HR to send you a new invitation.',
      'If you were not expecting this email, you can safely ignore it.',
    ],
  });
}

export function accountCreatedEmail(
  b: Brand & { fullName: string; employeeCode?: string | null; signInUrl: string },
): BuiltEmail {
  return buildEmail({
    ...b,
    subject: `[${b.companyName}] Your NexusHR account is ready`,
    preheader: 'Your HR account has been created',
    title: 'Your account is ready',
    badge: { text: 'Account Created', tone: 'green' },
    greeting: `Hello ${b.fullName},`,
    paragraphs: [
      `${b.companyName} has created your NexusHR account. HR will share your sign-in details with you directly. We never send passwords by email.`,
    ],
    details: b.employeeCode ? [{ label: 'Employee ID', value: b.employeeCode }] : [],
    cta: { label: 'Go to sign in', url: b.signInUrl },
    closing: ['After signing in you can change your password from your profile page.'],
  });
}

export interface LeaveEmailData {
  applicationCode: string;
  employeeName: string;
  employeeCode: string;
  department?: string | null;
  leaveType: string;
  startDate: string;
  endDate: string;
  totalDays: number | string;
  reason?: string | null;
  status?: string;
  hrRemarks?: string | null;
}

function leaveDetails(l: LeaveEmailData, opts: { includeEmployee: boolean }): EmailDetail[] {
  return [
    { label: 'Application ID', value: l.applicationCode },
    ...(opts.includeEmployee
      ? [
          { label: 'Employee', value: `${l.employeeName} (${l.employeeCode})` },
          { label: 'Department', value: l.department || 'General' },
        ]
      : []),
    { label: 'Leave type', value: String(l.leaveType).toUpperCase() },
    {
      label: 'Dates',
      value: `${formatDateOnly(l.startDate)} to ${formatDateOnly(l.endDate)} (${l.totalDays} day(s))`,
    },
  ];
}

export function leaveSubmittedEmployeeEmail(
  b: Brand & { leave: LeaveEmailData; appUrl?: string | null },
): BuiltEmail {
  return buildEmail({
    ...b,
    subject: `[${b.companyName}] Leave request ${b.leave.applicationCode} submitted`,
    preheader: `We received your leave request ${b.leave.applicationCode}`,
    title: 'Leave request submitted',
    badge: { text: 'Pending', tone: 'amber' },
    greeting: `Hello ${b.leave.employeeName},`,
    paragraphs: [
      'Your leave request has been submitted and is waiting for HR review. You will receive another email when a decision is made.',
    ],
    details: [
      ...leaveDetails(b.leave, { includeEmployee: false }),
      ...(b.leave.reason ? [{ label: 'Reason', value: b.leave.reason }] : []),
    ],
    cta: b.appUrl
      ? { label: 'View my leaves', url: `${b.appUrl.replace(/\/$/, '')}/employee/leaves` }
      : undefined,
  });
}

export function leaveSubmittedHrEmail(
  b: Brand & { leave: LeaveEmailData; appUrl?: string | null },
): BuiltEmail {
  return buildEmail({
    ...b,
    subject: `[${b.companyName}] New leave request ${b.leave.applicationCode} — ${b.leave.employeeName}`,
    preheader: `${b.leave.employeeName} submitted a leave request`,
    title: 'New leave request received',
    badge: { text: 'Action Required', tone: 'amber' },
    greeting: 'Hello HR Team,',
    paragraphs: [
      `${b.leave.employeeName} (${b.leave.employeeCode}) has submitted a leave request awaiting your review.`,
    ],
    details: [
      ...leaveDetails(b.leave, { includeEmployee: true }),
      ...(b.leave.reason ? [{ label: 'Reason', value: b.leave.reason }] : []),
    ],
    cta: b.appUrl
      ? { label: 'Review request', url: `${b.appUrl.replace(/\/$/, '')}/hr/leaves` }
      : undefined,
  });
}

export function leaveDecisionEmail(
  b: Brand & { leave: LeaveEmailData; approved: boolean; appUrl?: string | null },
): BuiltEmail {
  const word = b.approved ? 'Approved' : 'Rejected';
  return buildEmail({
    ...b,
    subject: `[${b.companyName}] Leave ${word.toLowerCase()}: ${b.leave.applicationCode}`,
    preheader: `Your leave request ${b.leave.applicationCode} was ${word.toLowerCase()}`,
    title: `Leave request ${word.toLowerCase()}`,
    badge: { text: word, tone: b.approved ? 'green' : 'red' },
    greeting: `Hello ${b.leave.employeeName},`,
    paragraphs: ['Your leave request has been reviewed by HR. Here are the details:'],
    details: [
      ...leaveDetails(b.leave, { includeEmployee: false }),
      { label: 'Decision', value: word },
      ...(b.leave.hrRemarks ? [{ label: 'HR remarks', value: b.leave.hrRemarks }] : []),
    ],
    cta: b.appUrl
      ? { label: 'View my leaves', url: `${b.appUrl.replace(/\/$/, '')}/employee/leaves` }
      : undefined,
  });
}

export interface ProfileChange {
  from: string | null;
  to: string | null;
}

const CHANGE_LABELS: Record<string, string> = {
  designation: 'Designation',
  department: 'Department',
  reporting_manager: 'Reporting manager',
  full_name: 'Name',
};

export function employeeProfileUpdatedEmail(
  b: Brand & {
    fullName: string;
    changes: Record<string, ProfileChange>;
    appUrl?: string | null;
  },
): BuiltEmail {
  const details: EmailDetail[] = Object.entries(b.changes)
    .filter(([key]) => key in CHANGE_LABELS)
    .map(([key, change]) => ({
      label: CHANGE_LABELS[key],
      value: `${change.from || 'Not set'} → ${change.to || 'Not set'}`,
    }));

  return buildEmail({
    ...b,
    subject: `[${b.companyName}] Your employment details were updated`,
    preheader: 'HR updated your employment details',
    title: 'Your employment details were updated',
    badge: { text: 'Profile Update', tone: 'navy' },
    greeting: `Hello ${b.fullName},`,
    paragraphs: ['HR has updated the following details on your employee record:'],
    details,
    cta: b.appUrl
      ? { label: 'View my profile', url: `${b.appUrl.replace(/\/$/, '')}/employee/profile` }
      : undefined,
    closing: ['If anything looks wrong, please contact HR.'],
  });
}

export function attendanceCorrectedEmail(
  b: Brand & {
    fullName: string;
    attendanceDate: string;
    status: string;
    totalHours: number | string;
    appUrl?: string | null;
  },
): BuiltEmail {
  return buildEmail({
    ...b,
    subject: `[${b.companyName}] Attendance record updated for ${formatDateOnly(b.attendanceDate)}`,
    preheader: `HR updated your attendance for ${formatDateOnly(b.attendanceDate)}`,
    title: 'Your attendance record was updated',
    badge: { text: 'Attendance', tone: 'navy' },
    greeting: `Hello ${b.fullName},`,
    paragraphs: ['HR has corrected one of your attendance records:'],
    details: [
      { label: 'Date', value: formatDateOnly(b.attendanceDate) },
      { label: 'Status', value: b.status.replace(/_/g, ' ') },
      { label: 'Total hours', value: String(b.totalHours) },
    ],
    cta: b.appUrl
      ? { label: 'View my attendance', url: `${b.appUrl.replace(/\/$/, '')}/employee/attendance` }
      : undefined,
    closing: ['If you believe this is incorrect, please contact HR.'],
  });
}
