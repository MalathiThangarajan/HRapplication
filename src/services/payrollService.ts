import { getSupabase } from '@/lib/supabase';
import type { PayrollRecord, PayslipRecord } from '@/types/hrms';

export const payrollService = {
  async listMyPayslips(employeeId: string): Promise<PayslipRecord[]> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('payslips')
      .select('*')
      .eq('employee_id', employeeId)
      .order('pay_year', { ascending: false })
      .order('pay_month', { ascending: false });

    if (error) throw error;
    return (data ?? []) as PayslipRecord[];
  },

  async listAllPayroll(month?: number, year?: number): Promise<PayrollRecord[]> {
    const supabase = getSupabase();
    let query = supabase
      .from('payroll')
      .select(
        '*, employee:employees(id, employee_code, full_name, email, designation, department_id, department:departments(id, name, code))'
      )
      .order('pay_year', { ascending: false })
      .order('pay_month', { ascending: false });

    if (month) query = query.eq('pay_month', month);
    if (year) query = query.eq('pay_year', year);

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []) as PayrollRecord[];
  },

  async listAllPayslips(month?: number, year?: number): Promise<PayslipRecord[]> {
    const supabase = getSupabase();
    let query = supabase
      .from('payslips')
      .select('*')
      .order('pay_year', { ascending: false })
      .order('pay_month', { ascending: false });

    if (month) query = query.eq('pay_month', month);
    if (year) query = query.eq('pay_year', year);

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []) as PayslipRecord[];
  },

  async generateEmployeePayroll(params: {
    employeeId: string;
    month: number;
    year: number;
    basicSalary?: number;
    hra?: number;
    allowances?: number;
    deductions?: number;
    workingDays?: number;
    notes?: string;
  }): Promise<PayrollRecord> {
    const supabase = getSupabase();
    const { data, error } = await supabase.rpc('generate_employee_payroll', {
      p_employee_id: params.employeeId,
      p_month: params.month,
      p_year: params.year,
      p_basic: params.basicSalary ?? null,
      p_hra: params.hra ?? null,
      p_allowances: params.allowances ?? null,
      p_deductions: params.deductions ?? null,
      p_working_days: params.workingDays ?? null,
      p_notes: params.notes ?? null,
    });

    if (error) throw error;
    return data as PayrollRecord;
  },
};
