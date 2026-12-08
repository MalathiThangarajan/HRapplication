# NexusHR email setup

## What was added
- `send-email` (new): leave submitted/approved/rejected, queued profile and attendance emails.
- `resend-webhook` (new): verifies Resend signatures and records delivered/bounced/etc.
- `create-employee-user` (rewritten): branded invitation via Resend, plus `resend_invitation`.
- Migration `00004_email_tracking.sql`: `email_logs`, `email_delivery_events`, two queue triggers.
- Pages: `/accept-invite` (set password), `/hr/email-log` (HR only).

`approve-leave`, `notify-hr-leave`, `notify-leave-decision` and `send-login-alert` are unchanged.
The app does not call the three leave functions; it calls `send-email`.

## 1. Resend domain
1. Resend dashboard > Domains > Add domain (use a subdomain such as `mail.yourdomain.com`).
2. Add the SPF (TXT), DKIM (TXT) and MX records Resend shows at your DNS host. Wait for "Verified".
3. Create an API key (sending access). Keep it out of the repo and frontend.
4. Until verified, `onboarding@resend.dev` only delivers to your own Resend account email.

## 2. Supabase secrets (run locally, values are yours)
```bash
supabase link --project-ref <PROJECT_REF>
supabase secrets set RESEND_API_KEY=re_xxxxxxxx
supabase secrets set RESEND_FROM_EMAIL="NexusHR <hr@mail.yourdomain.com>"
supabase secrets set APP_URL=https://your-app-domain.com
supabase secrets set RESEND_WEBHOOK_SECRET=whsec_xxxxxxxx   # after step 4
```
`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically.

## 3. Database and deploy
```bash
supabase db push                      # applies 00004_email_tracking.sql
supabase functions deploy send-email
supabase functions deploy create-employee-user
supabase functions deploy resend-webhook --no-verify-jwt
```
Add `APP_URL`'s origin to Supabase > Authentication > URL Configuration > Redirect URLs
(include `https://your-app-domain.com/accept-invite`).

## 4. Delivery webhook
Resend > Webhooks > Add endpoint:
`https://<PROJECT_REF>.supabase.co/functions/v1/resend-webhook`
Select: email.sent, email.delivered, email.delivery_delayed, email.bounced, email.complained,
email.failed, email.suppressed. Copy the signing secret into `RESEND_WEBHOOK_SECRET`, redeploy not needed.

## 5. Supabase Auth SMTP (password reset, MFA/security mails)
Password reset still goes through Supabase Auth, which needs custom SMTP to reach real users.
Dashboard > Authentication > Notifications > Email > SMTP Settings:
host `smtp.resend.com`, port `465`, username `resend`, password = Resend API key,
sender = an address on your verified domain.

## 6. Test checklist (use real inboxes)
1. Create employee with blank password: toast says handed to email service; Email Log shows
   Accepted, then Delivered after the webhook; email arrives; link opens `/accept-invite`.
2. Click Activate, set password, land on the employee dashboard. Reuse the link: shows "not valid".
3. Resend invitation immediately: blocked for 2 minutes. After activation: refused.
4. Employee submits leave: employee and every HR admin get one email each. Refresh/retry: no duplicates.
5. HR approves and rejects (with remarks): employee gets one email each time.
6. HR changes designation/department: one email. Change salary only: none. Employee edits phone: none.
7. HR changes attendance status: one email. Save identical values: none.
8. Forgot password: reset email arrives via your SMTP.
9. Send to a bad address: Email Log shows Bounced; no automatic retry.
10. POST to the webhook without a valid signature: 401. As an employee, call send-email with an
    HR-only event: 403.

## Manual action still required
Everything in sections 1-5, plus real delivery testing (checklist above).
