import { FunctionsHttpError } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';

// ============================================================
// TYPES
// ============================================================

export interface InvitationOutcome {
  method: 'invite' | 'password';
  /** true = the email provider API accepted the message. It does not prove delivery. */
  emailAccepted: boolean;
  detail: string;
}

export type EmailLogStatus =
  | 'pending'
  | 'sending'
  | 'accepted'
  | 'delivered'
  | 'delivery_delayed'
  | 'bounced'
  | 'complained'
  | 'suppressed'
  | 'failed';

export interface EmailLogItem {
  id: string;
  event_type: string;
  recipient_email: string;
  subject: string | null;
  status: EmailLogStatus;
  attempts: number;
  last_error: string | null;
  created_at: string;
  accepted_at: string | null;
  delivered_at: string | null;
}

// ============================================================
// HELPERS
// ============================================================

/** Edge Functions return JSON errors with non-2xx codes; surface their message. */
export async function readFunctionError(
  error: unknown,
  fallback: string
): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json();
      if (typeof body?.error === 'string') return body.error;
      if (typeof body?.message === 'string') return body.message;
    } catch {
      // body was not JSON
    }
  }
  return fallback;
}

// ============================================================
// EMAIL SERVICE
// ============================================================

export const emailService = {
  // ----------------------------------------------------------
  // Ask the server to send the profile-change email that the
  // database trigger queued. The server decides what changed and
  // whether anything needs sending; the browser sends no content.
  // Never throws: an email problem must not fail a profile save.
  // ----------------------------------------------------------
  async notifyProfileUpdated(employeeId: string): Promise<void> {
    try {
      const { error } = await getSupabase().functions.invoke('send-email', {
        body: { event_type: 'employee_profile_updated', employee_id: employeeId },
      });
      if (error) console.warn('Profile update email request failed:', error);
    } catch (error) {
      console.warn('Profile update email request error:', error);
    }
  },

  async notifyAttendanceCorrected(attendanceId: string): Promise<void> {
    try {
      const { error } = await getSupabase().functions.invoke('send-email', {
        body: { event_type: 'attendance_corrected', attendance_id: attendanceId },
      });
      if (error) console.warn('Attendance email request failed:', error);
    } catch (error) {
      console.warn('Attendance email request error:', error);
    }
  },

  // ----------------------------------------------------------
  // HR: send a fresh activation link to an employee who has not
  // activated yet. Throws an Error with the server's message.
  // ----------------------------------------------------------
  async resendInvitation(employeeId: string): Promise<InvitationOutcome> {
    const { data, error } = await getSupabase().functions.invoke(
      'create-employee-user',
      { body: { action: 'resend_invitation', employeeId } }
    );

    if (error) {
      throw new Error(
        await readFunctionError(error, 'Unable to resend the invitation.')
      );
    }
    if (!data?.invitation) {
      throw new Error(data?.error || 'Unexpected response while resending the invitation.');
    }
    return data.invitation as InvitationOutcome;
  },

  // ----------------------------------------------------------
  // HR: recent email activity (RLS limits this table to HR Admins)
  // ----------------------------------------------------------
  async listRecentLogs(limit = 100): Promise<EmailLogItem[]> {
    const { data, error } = await getSupabase()
      .from('email_logs')
      .select(
        'id, event_type, recipient_email, subject, status, attempts, last_error, created_at, accepted_at, delivered_at'
      )
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Failed to load email logs:', error);
      throw error;
    }
    return (data ?? []) as EmailLogItem[];
  },
};
