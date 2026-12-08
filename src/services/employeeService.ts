
import { getSupabase } from '@/lib/supabase';
import {
  emailService,
  readFunctionError,
  type InvitationOutcome,
} from '@/services/emailService';

import type {
  AppRole,
  AuditLogItem,
  CompanySettings,
  Department,
  Employee,
  EmploymentStatus,
  LeavePolicy,
} from '@/types/hrms';

// ============================================================
// EMPLOYEE PAYLOAD TYPES
// ============================================================

export interface CreateEmployeePayload {
  full_name: string;
  email: string;
  phone?: string;
  department_id?: string | null;
  designation: string;
  date_of_joining: string;
  reporting_manager_id?: string | null;
  employment_status: EmploymentStatus;
  base_salary: number;
  hra: number;
  allowances: number;
  default_deductions: number;
  address?: string;
  createAuthAccount?: boolean;
  initialPassword?: string;
  role?: AppRole;
}

/** The created employee, plus how the login invitation went (if one was attempted). */
export type CreateEmployeeResult = Employee & {
  invitation?: InvitationOutcome;
};

export interface UpdateEmployeePayload {
  full_name: string;
  phone?: string | null;
  department_id?: string | null;
  designation: string;
  date_of_joining: string;
  reporting_manager_id?: string | null;
  employment_status: EmploymentStatus;
  base_salary: number;
  hra: number;
  allowances: number;
  default_deductions: number;
  address?: string | null;
  notes?: string | null;
}

// ============================================================
// EXPLICIT SUPABASE RELATIONSHIP
// ============================================================

const EMPLOYEE_DEPARTMENT_SELECT = `
  *,
  department:departments!employees_department_id_fkey (
    id,
    name,
    code
  )
`;

// ============================================================
// EMPLOYEE SERVICE
// ============================================================

export const employeeService = {

  // ==========================================================
  // 1. LIST ALL EMPLOYEES
  // ==========================================================

  async listEmployees(): Promise<Employee[]> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('employees')
      .select(EMPLOYEE_DEPARTMENT_SELECT)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Failed to load employees:', error);
      throw error;
    }

    return (data ?? []) as Employee[];
  },

  // ==========================================================
  // 2. LIST DEPARTMENTS
  // ==========================================================

  async listDepartments(): Promise<Department[]> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('departments')
      .select('*')
      .order('name');

    if (error) {
      console.error('Failed to load departments:', error);
      throw error;
    }

    return (data ?? []) as Department[];
  },

  // ==========================================================
  // 3. GET MY MANAGER INFORMATION
  // ==========================================================

  async getMyManagerInfo(): Promise<{
    id: string;
    full_name: string;
    designation: string;
  } | null> {
    const supabase = getSupabase();

    const { data, error } = await supabase.rpc(
      'get_my_manager_info'
    );

    if (error) {
      console.error('Failed to load manager information:', error);
      return null;
    }

    if (Array.isArray(data) && data.length > 0) {
      return data[0];
    }

    return null;
  },

  // ==========================================================
  // 4. CREATE EMPLOYEE AND AUTH LOGIN ACCOUNT
  // ==========================================================

  async createEmployee(
    payload: CreateEmployeePayload
  ): Promise<CreateEmployeeResult> {
    const supabase = getSupabase();

    const normalizedEmail = payload.email.trim().toLowerCase();

    if (!normalizedEmail || !payload.full_name.trim()) {
      throw new Error('Employee name and email are required.');
    }

    // Step 1: Create employee database record
    const { data, error } = await supabase.rpc(
      'provision_employee_record',
      {
        p_full_name: payload.full_name.trim(),
        p_email: normalizedEmail,
        p_phone: payload.phone || null,
        p_department_id: payload.department_id || null,
        p_designation: payload.designation,
        p_date_of_joining: payload.date_of_joining,
        p_reporting_manager_id:
          payload.reporting_manager_id || null,
        p_employment_status: payload.employment_status,
        p_base_salary: payload.base_salary,
        p_hra: payload.hra,
        p_allowances: payload.allowances,
        p_default_deductions: payload.default_deductions,
        p_address: payload.address || null,
      }
    );

    if (error) {
      console.error('Failed to create employee:', error);
      throw error;
    }

    const employee = data as Employee;

    if (!employee?.id) {
      throw new Error(
        'Employee record was created, but no employee ID was returned.'
      );
    }

    // Step 2: Always provision the employee's Auth account
    const { data: authData, error: authError } =
      await supabase.functions.invoke(
        'create-employee-user',
        {
          body: {
            email: normalizedEmail,
            fullName: payload.full_name.trim(),
            password: payload.initialPassword || undefined,
            employeeId: employee.id,
          },
        }
      );

    if (authError) {
      console.error(
        'Employee Auth provisioning failed:',
        authError
      );

      const serverMessage = await readFunctionError(authError, '');

      throw new Error(
        'Employee record was created, but login account provisioning failed' +
        (serverMessage ? `: ${serverMessage}` : '.') +
        ' You can retry with "Resend invitation" in the Employee Directory.'
      );
    }

    if (!authData?.ok || !authData?.userId) {
      console.error(
        'Unexpected employee Auth response:',
        authData
      );

      throw new Error(
        authData?.error ||
        'Employee was created, but the login account could not be provisioned.'
      );
    }

    console.log(
      'Employee and login account created successfully:',
      employee.id
    );

    return {
      ...employee,
      invitation: authData.invitation as InvitationOutcome | undefined,
    };
  },

  // ==========================================================
  // 5. UPDATE EMPLOYEE
  // ==========================================================

  async updateEmployee(
    employeeId: string,
    payload: UpdateEmployeePayload
  ): Promise<Employee> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('employees')
      .update({
        full_name: payload.full_name,
        phone: payload.phone ?? null,
        department_id: payload.department_id ?? null,
        designation: payload.designation,
        date_of_joining: payload.date_of_joining,
        reporting_manager_id:
          payload.reporting_manager_id ?? null,
        employment_status: payload.employment_status,
        base_salary: payload.base_salary,
        hra: payload.hra,
        allowances: payload.allowances,
        default_deductions: payload.default_deductions,
        address: payload.address ?? null,
        notes: payload.notes ?? null,
      })
      .eq('id', employeeId)
      .select(EMPLOYEE_DEPARTMENT_SELECT)
      .single();

    if (error) {
      console.error('Failed to update employee:', error);
      throw error;
    }

    // A database trigger queues an email when the designation, department,
    // reporting manager or name changed. Ask the server to send it. Best-effort:
    // never blocks or fails the save.
    void emailService.notifyProfileUpdated(employeeId);

    return data as Employee;
  },

  // ==========================================================
  // 6. DEACTIVATE EMPLOYEE
  // ==========================================================

  async deactivateEmployee(employeeId: string): Promise<void> {
    const supabase = getSupabase();

    const { error } = await supabase
      .from('employees')
      .update({
        employment_status: 'inactive',
      })
      .eq('id', employeeId);

    if (error) {
      console.error('Failed to deactivate employee:', error);
      throw error;
    }
  },

  // ==========================================================
  // 7. UPDATE EMPLOYEE SELF PROFILE
  // ==========================================================

  async updateSelfProfile(payload: {
    phone?: string;
    address?: string;
    emergency_contact_name?: string;
    emergency_contact_phone?: string;
    avatar_url?: string;
  }): Promise<Employee> {
    const supabase = getSupabase();

    const { data, error } = await supabase.rpc(
      'update_employee_self_profile',
      {
        p_phone: payload.phone ?? null,
        p_address: payload.address ?? null,
        p_emergency_contact_name:
          payload.emergency_contact_name ?? null,
        p_emergency_contact_phone:
          payload.emergency_contact_phone ?? null,
        p_avatar_url: payload.avatar_url ?? null,
      }
    );

    if (error) {
      console.error('Failed to update employee profile:', error);
      throw error;
    }

    return data as Employee;
  },

  // ==========================================================
  // 8. UPLOAD EMPLOYEE AVATAR
  // ==========================================================

  async uploadAvatar(
    userId: string,
    file: File
  ): Promise<string> {
    const supabase = getSupabase();

    const ext = file.name.split('.').pop() || 'png';

    const path = `${userId}/avatar-${Date.now()}.${ext}`;

    const { error } = await supabase.storage
      .from('avatars')
      .upload(path, file, {
        upsert: true,
      });

    if (error) {
      console.error('Failed to upload avatar:', error);
      throw error;
    }

    const { data } = supabase.storage
      .from('avatars')
      .getPublicUrl(path);

    return data.publicUrl;
  },

  // ==========================================================
  // 9. GET COMPANY SETTINGS
  // ==========================================================

  async getCompanySettings(): Promise<CompanySettings | null> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('company_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      console.error('Failed to load company settings:', error);
      throw error;
    }

    return (data as CompanySettings | null) ?? null;
  },

  // ==========================================================
  // 10. UPDATE COMPANY SETTINGS
  // ==========================================================

  async updateCompanySettings(
    updates: Partial<CompanySettings>
  ): Promise<CompanySettings> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('company_settings')
      .update(updates)
      .eq('id', 1)
      .select('*')
      .single();

    if (error) {
      console.error('Failed to update company settings:', error);
      throw error;
    }

    return data as CompanySettings;
  },

  // ==========================================================
  // 11. LIST LEAVE POLICIES
  // ==========================================================

  async listLeavePolicies(): Promise<LeavePolicy[]> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('leave_policies')
      .select('*')
      .order('leave_type');

    if (error) {
      console.error('Failed to load leave policies:', error);
      throw error;
    }

    return (data ?? []) as LeavePolicy[];
  },

  // ==========================================================
  // 12. UPDATE LEAVE POLICY
  // ==========================================================

  async updateLeavePolicy(
    id: string,
    updates: Partial<LeavePolicy>
  ): Promise<LeavePolicy> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('leave_policies')
      .update(updates)
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      console.error('Failed to update leave policy:', error);
      throw error;
    }

    return data as LeavePolicy;
  },

  // ==========================================================
  // 13. LIST AUDIT LOGS
  // ==========================================================

  async listAuditLogs(limit = 50): Promise<AuditLogItem[]> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Failed to load audit logs:', error);
      throw error;
    }

    return (data ?? []) as AuditLogItem[];
  },
};
