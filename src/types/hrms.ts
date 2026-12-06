export type AppRole = 'hr_admin' | 'employee';

export type EmploymentStatus = 'active' | 'on_leave' | 'probation' | 'inactive' | 'terminated';

export type AttendanceStatus = 'present' | 'absent' | 'half_day' | 'incomplete';

export type LeaveType = 'casual' | 'sick' | 'earned' | 'unpaid';

export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type NotificationType =
  | 'leave_submitted'
  | 'leave_approved'
  | 'leave_rejected'
  | 'attendance_reminder'
  | 'payroll_published'
  | 'security_alert'
  | 'system';

export interface HolidayItem {
  date: string; // YYYY-MM-DD
  name: string;
}

export interface CompanySettings {
  id: number;
  company_name: string;
  company_logo_url: string | null;
  company_email: string | null;
  timezone: string;
  work_start_time: string;
  work_end_time: string;
  half_day_hours: number;
  full_day_hours: number;
  weekend_days: number[];
  holidays: HolidayItem[];
  allow_past_leave_days: number;
  allow_half_day_leave: boolean;
  default_payroll_working_days: number;
  currency_symbol: string;
  currency_code: string;
  updated_at: string;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description: string | null;
  head_employee_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  phone: string | null;
  address: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserRoleRow {
  id: string;
  user_id: string;
  role: AppRole;
  assigned_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Employee {
  id: string;
  user_id: string | null;
  employee_code: string;
  full_name: string;
  email: string;
  phone: string | null;
  department_id: string | null;
  designation: string;
  date_of_joining: string;
  reporting_manager_id: string | null;
  employment_status: EmploymentStatus;
  base_salary: number;
  hra: number;
  allowances: number;
  default_deductions: number;
  address: string | null;
  profile_photo_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  department?: Department | null;
}

export interface AttendanceRecord {
  id: string;
  employee_id: string;
  attendance_date: string;
  check_in_at: string | null;
  check_out_at: string | null;
  total_hours: number;
  status: AttendanceStatus;
  notes: string | null;
  is_manual_override: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  employee?: Pick<Employee, 'id' | 'employee_code' | 'full_name' | 'email' | 'department_id' | 'designation'> & {
    department?: Pick<Department, 'id' | 'name' | 'code'> | null;
  };
}

export interface LeavePolicy {
  id: string;
  leave_type: LeaveType;
  display_name: string;
  annual_quota: number;
  allow_half_day: boolean;
  min_notice_days: number;
  max_consecutive_days: number;
  carry_forward_limit: number;
  is_paid: boolean;
  description: string | null;
  updated_at: string;
}

export interface LeaveBalance {
  id: string;
  employee_id: string;
  year: number;
  casual_total: number;
  casual_used: number;
  sick_total: number;
  sick_used: number;
  earned_total: number;
  earned_used: number;
  unpaid_used: number;
  updated_at: string;
}

export interface LeaveApplication {
  id: string;
  application_code: string;
  employee_id: string;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  is_half_day: boolean;
  half_day_session: 'first_half' | 'second_half' | null;
  total_days: number;
  reason: string;
  attachment_path: string | null;
  status: LeaveStatus;
  reviewer_id: string | null;
  reviewed_at: string | null;
  hr_remarks: string | null;
  created_at: string;
  updated_at: string;
  employee?: Pick<Employee, 'id' | 'employee_code' | 'full_name' | 'email' | 'designation' | 'department_id'> & {
    department?: Pick<Department, 'id' | 'name' | 'code'> | null;
  };
}

export interface PayrollRecord {
  id: string;
  employee_id: string;
  pay_month: number;
  pay_year: number;
  working_days: number;
  unpaid_leave_days: number;
  basic_salary: number;
  hra: number;
  allowances: number;
  gross_salary: number;
  deductions: number;
  lop_amount: number;
  net_salary: number;
  status: 'draft' | 'published' | 'paid';
  notes: string | null;
  generated_by: string | null;
  generated_at: string;
  created_at: string;
  updated_at: string;
  employee?: Pick<Employee, 'id' | 'employee_code' | 'full_name' | 'email' | 'designation' | 'department_id'> & {
    department?: Pick<Department, 'id' | 'name' | 'code'> | null;
  };
}

export interface PayslipSnapshot {
  company_name: string;
  company_logo_url?: string | null;
  currency_symbol: string;
  currency_code: string;
  employee_code: string;
  employee_name: string;
  employee_email: string;
  department: string;
  designation: string;
  pay_month: number;
  pay_year: number;
  working_days: number;
  unpaid_leave_days: number;
  basic_salary: number;
  hra: number;
  allowances: number;
  gross_salary: number;
  deductions: number;
  lop_amount: number;
  net_salary: number;
  generated_at: string;
}

export interface PayslipRecord {
  id: string;
  payroll_id: string;
  payslip_number: string;
  employee_id: string;
  pay_month: number;
  pay_year: number;
  snapshot_data: PayslipSnapshot;
  published_at: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  recipient_user_id: string;
  title: string;
  message: string;
  type: NotificationType;
  link_path: string | null;
  is_read: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
  created_at: string;
}
