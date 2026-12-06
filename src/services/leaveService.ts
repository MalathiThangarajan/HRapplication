import { getSupabase } from '@/lib/supabase';
import type { LeaveApplication, LeaveBalance, LeaveStatus, LeaveType } from '@/types/hrms';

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
  async getMyLeaveBalance(employeeId: string, year = new Date().getFullYear()): Promise<LeaveBalance | null> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('leave_balances')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('year', year)
      .maybeSingle();

    if (error) throw error;
    if (data) return data as LeaveBalance;

    // Ensure leave balance row exists via RPC
    const { data: ensured, error: rpcErr } = await supabase.rpc('ensure_leave_balance', {
      p_employee_id: employeeId,
      p_year: year,
    });
    if (rpcErr) return null;
    return ensured as LeaveBalance;
  },

  async listMyLeaveApplications(employeeId: string): Promise<LeaveApplication[]> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('leave_applications')
      .select('*')
      .eq('employee_id', employeeId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []) as LeaveApplication[];
  },

  async listAllLeaveApplications(): Promise<LeaveApplication[]> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('leave_applications')
      .select(
        '*, employee:employees(id, employee_code, full_name, email, designation, department_id, department:departments(id, name, code))'
      )
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []) as LeaveApplication[];
  },

  async getEmployeeLeaveBalance(employeeId: string, year: number): Promise<LeaveBalance | null> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('leave_balances')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('year', year)
      .maybeSingle();
    if (error) throw error;
    return (data as LeaveBalance | null) ?? null;
  },

  async uploadLeaveAttachment(userId: string, file: File): Promise<string> {
    const supabase = getSupabase();
    const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${userId}/${Date.now()}-${sanitizedName}`;
    const { error } = await supabase.storage.from('leave-attachments').upload(path, file);
    if (error) throw error;
    return path;
  },

  async getAttachmentSignedUrl(path: string): Promise<string> {
    const supabase = getSupabase();
    const { data, error } = await supabase.storage
      .from('leave-attachments')
      .createSignedUrl(path, 300);
    if (error) throw error;
    return data.signedUrl;
  },

  async submitLeaveApplication(userId: string, payload: SubmitLeavePayload): Promise<LeaveApplication> {
    const supabase = getSupabase();
    let attachmentPath: string | null = null;

    if (payload.attachmentFile) {
      attachmentPath = await this.uploadLeaveAttachment(userId, payload.attachmentFile);
    }

    const { data, error } = await supabase.rpc('submit_leave_application', {
      p_leave_type: payload.leave_type,
      p_start_date: payload.start_date,
      p_end_date: payload.end_date,
      p_is_half_day: Boolean(payload.is_half_day),
      p_half_day_session: payload.is_half_day ? payload.half_day_session || 'first_half' : null,
      p_reason: payload.reason.trim(),
      p_attachment_path: attachmentPath,
    });

    if (error) throw error;
    const created = data as LeaveApplication;

    // Dispatch HR email notification non-blockingly via Edge Function
    supabase.functions
      .invoke('notify-hr-leave', {
        body: { applicationId: created.id },
      })
      .catch((err) => {
        console.warn('HR leave email notification warning:', err);
      });

    return created;
  },

  async reviewLeaveApplication(params: {
    applicationId: string;
    decision: Extract<LeaveStatus, 'APPROVED' | 'REJECTED'>;
    remarks?: string;
  }): Promise<{ application: LeaveApplication; emailSent: boolean }> {
    const supabase = getSupabase();

    // Try unified Edge Function first (executes transactional RPC + sends Resend email server-side)
    try {
      const { data, error } = await supabase.functions.invoke('approve-leave', {
        body: {
          applicationId: params.applicationId,
          decision: params.decision,
          remarks: params.remarks || null,
        },
      });

      if (!error && data?.ok) {
        return {
          application: data.application as LeaveApplication,
          emailSent: Boolean(data.email?.sent),
        };
      }
      if (data?.error) {
        throw new Error(data.error);
      }
    } catch (fnErr) {
      // If Edge Function is not deployed yet, fall back cleanly to the transactional PostgreSQL RPC
      // while re-throwing genuine business logic errors!
      const msg = fnErr instanceof Error ? fnErr.message : String(fnErr);
      if (
        msg.includes('already been') ||
        msg.includes('Insufficient') ||
        msg.includes('Forbidden') ||
        msg.includes('Remarks') ||
        msg.includes('remarks') ||
        msg.includes('own leave')
      ) {
        throw fnErr;
      }
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc('review_leave_application', {
      p_application_id: params.applicationId,
      p_decision: params.decision,
      p_remarks: params.remarks || null,
    });

    if (rpcError) throw rpcError;

    // Attempt email notification separately
    let emailSent = false;
    try {
      const { data: emailRes } = await supabase.functions.invoke('notify-leave-decision', {
        body: { applicationId: params.applicationId },
      });
      emailSent = Boolean(emailRes?.email?.sent);
    } catch {
      emailSent = false;
    }

    return {
      application: rpcData as LeaveApplication,
      emailSent,
    };
  },
};
