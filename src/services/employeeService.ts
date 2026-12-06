import { getSupabase } from '@/lib/supabase';
import type {
  AppRole,
  AuditLogItem,
  CompanySettings,
  Department,
  Employee,
  EmploymentStatus,
  LeavePolicy,
} from '@/types/hrms';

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

export const employeeService = {
  async listEmployees(): Promise<Employee[]> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('employees')
      .select('*, department:departments(*)')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []) as Employee[];
  },

  async listDepartments(): Promise<Department[]> {
    const supabase = getSupabase();
    const { data, error } = await supabase.from('departments').select('*').order('name');
    if (error) throw error;
    return (data ?? []) as Department[];
  },

  async getMyManagerInfo(): Promise<{ id: string; full_name: string; designation: string } | null> {
    const supabase = getSupabase();
    const { data, error } = await supabase.rpc('get_my_manager_info');
    if (error) return null;
    if (Array.isArray(data) && data.length > 0) return data[0];
    return null;
  },

  async createEmployee(payload: CreateEmployeePayload): Promise<Employee> {
    const supabase = getSupabase();
    const { data, error } = await supabase.rpc('provision_employee_record', {
      p_full_name: payload.full_name,
      p_email: payload.email,
      p_phone: payload.phone || null,
      p_department_id: payload.department_id || null,
      p_designation: payload.designation,
      p_date_of_joining: payload.date_of_joining,
      p_reporting_manager_id: payload.reporting_manager_id || null,
      p_employment_status: payload.employment_status,
      p_base_salary: payload.base_salary,
      p_hra: payload.hra,
      p_allowances: payload.allowances,
      p_default_deductions: payload.default_deductions,
      p_address: payload.address || null,
    });

    if (error) throw error;
    const emp = data as Employee;

    if (payload.createAuthAccount) {
      const { error: fnErr } = await supabase.functions.invoke('create-employee-user', {
        body: {
          email: payload.email,
          fullName: payload.full_name,
          password: payload.initialPassword || undefined,
          role: payload.role || 'employee',
          employeeId: emp.id,
        },
      });
      if (fnErr) {
        console.warn('Auth account provisioning warning:', fnErr.message);
      }
    }

    return emp;
  },

  async updateEmployee(employeeId: string, payload: UpdateEmployeePayload): Promise<Employee> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('employees')
      .update({
        full_name: payload.full_name,
        phone: payload.phone ?? null,
        department_id: payload.department_id ?? null,
        designation: payload.designation,
        date_of_joining: payload.date_of_joining,
        reporting_manager_id: payload.reporting_manager_id ?? null,
        employment_status: payload.employment_status,
        base_salary: payload.base_salary,
        hra: payload.hra,
        allowances: payload.allowances,
        default_deductions: payload.default_deductions,
        address: payload.address ?? null,
        notes: payload.notes ?? null,
      })
      .eq('id', employeeId)
      .select('*, department:departments(*)')
      .single();

    if (error) throw error;
    return data as Employee;
  },

  async deactivateEmployee(employeeId: string): Promise<void> {
    const supabase = getSupabase();
    const { error } = await supabase
      .from('employees')
      .update({ employment_status: 'inactive' })
      .eq('id', employeeId);
    if (error) throw error;
  },

  async updateSelfProfile(payload: {
    phone?: string;
    address?: string;
    emergency_contact_name?: string;
    emergency_contact_phone?: string;
    avatar_url?: string;
  }): Promise<Employee> {
    const supabase = getSupabase();
    const { data, error } = await supabase.rpc('update_employee_self_profile', {
      p_phone: payload.phone ?? null,
      p_address: payload.address ?? null,
      p_emergency_contact_name: payload.emergency_contact_name ?? null,
      p_emergency_contact_phone: payload.emergency_contact_phone ?? null,
      p_avatar_url: payload.avatar_url ?? null,
    });
    if (error) throw error;
    return data as Employee;
  },

  async uploadAvatar(userId: string, file: File): Promise<string> {
    const supabase = getSupabase();
    const ext = file.name.split('.').pop() || 'png';
    const path = `${userId}/avatar-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('avatars').upload(path, file, {
      upsert: true,
    });
    if (error) throw error;
    const { data } = supabase.storage.from('avatars').getPublicUrl(path);
    return data.publicUrl;
  },

  async getCompanySettings(): Promise<CompanySettings | null> {
    const supabase = getSupabase();
    const { data, error } = await supabase.from('company_settings').select('*').eq('id', 1).maybeSingle();
    if (error) throw error;
    return (data as CompanySettings | null) ?? null;
  },

  async updateCompanySettings(updates: Partial<CompanySettings>): Promise<CompanySettings> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('company_settings')
      .update(updates)
      .eq('id', 1)
      .select('*')
      .single();
    if (error) throw error;
    return data as CompanySettings;
  },

  async listLeavePolicies(): Promise<LeavePolicy[]> {
    const supabase = getSupabase();
    const { data, error } = await supabase.from('leave_policies').select('*').order('leave_type');
    if (error) throw error;
    return (data ?? []) as LeavePolicy[];
  },

  async updateLeavePolicy(id: string, updates: Partial<LeavePolicy>): Promise<LeavePolicy> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('leave_policies')
      .update(updates)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    return data as LeavePolicy;
  },

  async listAuditLogs(limit = 50): Promise<AuditLogItem[]> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as AuditLogItem[];
  },
};
