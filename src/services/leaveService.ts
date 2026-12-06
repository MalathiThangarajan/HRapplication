
import { getSupabase } from '@/lib/supabase';
import type {
  LeaveApplication,
  LeaveBalance,
  LeaveStatus,
  LeaveType,
} from '@/types/hrms';

export interface SubmitLeavePayload {
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  is_half_day?: boolean;
  half_day_session?: 'first_half' | 'second_half' | null;
  reason: string;
  attachmentFile?: File | null;
}

export const leaveService = {
  // ============================================================
  // 1. GET MY LEAVE BALANCE
  // ============================================================

  async getMyLeaveBalance(
    employeeId: string,
    year = new Date().getFullYear()
  ): Promise<LeaveBalance | null> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('leave_balances')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('year', year)
      .maybeSingle();

    if (error) {
      console.error('Failed to load my leave balance:', error);
      throw error;
    }

    if (data) {
      return data as LeaveBalance;
    }

    // Ensure leave balance row exists via RPC
    const { data: ensured, error: rpcErr } = await supabase.rpc(
      'ensure_leave_balance',
      {
        p_employee_id: employeeId,
        p_year: year,
      }
    );

    if (rpcErr) {
      console.error('Failed to ensure leave balance:', rpcErr);
      return null;
    }

    return ensured as LeaveBalance;
  },

  // ============================================================
  // 2. LIST MY LEAVE APPLICATIONS
  // ============================================================

  async listMyLeaveApplications(
    employeeId: string
  ): Promise<LeaveApplication[]> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('leave_applications')
      .select('*')
      .eq('employee_id', employeeId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Failed to load my leave applications:', error);
      throw error;
    }

    return (data ?? []) as LeaveApplication[];
  },

  // ============================================================
  // 3. LIST ALL LEAVE APPLICATIONS (HR)
  // ============================================================

  async listAllLeaveApplications(): Promise<LeaveApplication[]> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('leave_applications')
      .select(`
        *,
        employee:employees!leave_applications_employee_id_fkey (
          id,
          employee_code,
          full_name,
          email,
          designation,
          department_id,
          department:departments!employees_department_id_fkey (
            id,
            name,
            code
          )
        )
      `)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Failed to load HR leave applications:', error);
      throw error;
    }

    return (data ?? []) as LeaveApplication[];
  },

  // ============================================================
  // 4. GET EMPLOYEE LEAVE BALANCE
  // ============================================================

  async getEmployeeLeaveBalance(
    employeeId: string,
    year: number
  ): Promise<LeaveBalance | null> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('leave_balances')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('year', year)
      .maybeSingle();

    if (error) {
      console.error('Failed to load employee leave balance:', error);
      throw error;
    }

    return (data as LeaveBalance | null) ?? null;
  },

  // ============================================================
  // 5. UPLOAD LEAVE ATTACHMENT
  // ============================================================

  async uploadLeaveAttachment(
    userId: string,
    file: File
  ): Promise<string> {
    const supabase = getSupabase();

    const sanitizedName = file.name.replace(
      /[^a-zA-Z0-9._-]/g,
      '_'
    );

    const path = `${userId}/${Date.now()}-${sanitizedName}`;

    const { error } = await supabase.storage
      .from('leave-attachments')
      .upload(path, file);

    if (error) {
      console.error('Failed to upload leave attachment:', error);
      throw error;
    }

    return path;
  },

  // ============================================================
  // 6. GET ATTACHMENT SIGNED URL
  // ============================================================

  async getAttachmentSignedUrl(path: string): Promise<string> {
    const supabase = getSupabase();

    const { data, error } = await supabase.storage
      .from('leave-attachments')
      .createSignedUrl(path, 300);

    if (error) {
      console.error('Failed to generate attachment URL:', error);
      throw error;
    }

    return data.signedUrl;
  },

  // ============================================================
  // 7. SEND EMAIL NOTIFICATION
  // ============================================================

  async sendLeaveEmail(
    eventType:
      | 'leave_submitted'
      | 'leave_approved'
      | 'leave_rejected',
    applicationId: string
  ): Promise<boolean> {
    const supabase = getSupabase();

    try {
      const { data, error } = await supabase.functions.invoke(
        'send-email',
        {
          body: {
            event_type: eventType,
            application_id: applicationId,
          },
        }
      );

      if (error) {
        console.warn('Leave email notification failed:', error);
        return false;
      }

      console.log('Leave email notification response:', data);

      return Number(data?.sent ?? 0) > 0;
    } catch (error) {
      console.warn('Leave email notification error:', error);
      return false;
    }
  },

  // ============================================================
  // 8. SUBMIT LEAVE APPLICATION + EMAIL
  // ============================================================

  async submitLeaveApplication(
    userId: string,
    payload: SubmitLeavePayload
  ): Promise<LeaveApplication> {
    const supabase = getSupabase();

    let attachmentPath: string | null = null;

    // Upload attachment if provided
    if (payload.attachmentFile) {
      attachmentPath = await this.uploadLeaveAttachment(
        userId,
        payload.attachmentFile
      );
    }

    // Submit leave application using PostgreSQL RPC
    const { data, error } = await supabase.rpc(
      'submit_leave_application',
      {
        p_leave_type: payload.leave_type,
        p_start_date: payload.start_date,
        p_end_date: payload.end_date,
        p_is_half_day: Boolean(payload.is_half_day),
        p_half_day_session: payload.is_half_day
          ? payload.half_day_session || 'first_half'
          : null,
        p_reason: payload.reason.trim(),
        p_attachment_path: attachmentPath,
      }
    );

    if (error) {
      console.error('Failed to submit leave application:', error);
      throw error;
    }

    const created = data as LeaveApplication;

    if (!created?.id) {
      throw new Error(
        'Leave application was submitted, but no application ID was returned.'
      );
    }

    // Send employee and HR notification emails.
    // Email failure will not undo the successful leave submission.
    const emailSent = await this.sendLeaveEmail(
      'leave_submitted',
      created.id
    );

    console.log(
      'Leave submitted. Email notification status:',
      emailSent
    );

    return created;
  },

  // ============================================================
  // 9. APPROVE / REJECT LEAVE APPLICATION + EMAIL
  // ============================================================

  async reviewLeaveApplication(params: {
    applicationId: string;
    decision: Extract<LeaveStatus, 'APPROVED' | 'REJECTED'>;
    remarks?: string;
  }): Promise<{
    application: LeaveApplication;
    emailSent: boolean;
  }> {
    const supabase = getSupabase();

    // Update leave application using secure PostgreSQL RPC
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      'review_leave_application',
      {
        p_application_id: params.applicationId,
        p_decision: params.decision,
        p_remarks: params.remarks || null,
      }
    );

    if (rpcError) {
      console.error('Failed to review leave application:', rpcError);
      throw rpcError;
    }

    // Select the appropriate email event
    const eventType =
      params.decision === 'APPROVED'
        ? 'leave_approved'
        : 'leave_rejected';

    // Send notification after successful database update
    const emailSent = await this.sendLeaveEmail(
      eventType,
      params.applicationId
    );

    console.log(
      `Leave ${params.decision.toLowerCase()}. Email notification status:`,
      emailSent
    );

    return {
      application: rpcData as LeaveApplication,
      emailSent,
    };
  },
};
