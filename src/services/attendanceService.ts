import { getSupabase } from '@/lib/supabase';
import type { AttendanceRecord, AttendanceStatus } from '@/types/hrms';

export const attendanceService = {
  async checkIn(): Promise<AttendanceRecord> {
    const supabase = getSupabase();
    const { data, error } = await supabase.rpc('attendance_check_in');
    if (error) throw error;
    return data as AttendanceRecord;
  },

  async checkOut(): Promise<AttendanceRecord> {
    const supabase = getSupabase();
    const { data, error } = await supabase.rpc('attendance_check_out');
    if (error) throw error;
    return data as AttendanceRecord;
  },

  async getMyAttendance(params?: { month?: number; year?: number }): Promise<AttendanceRecord[]> {
    const supabase = getSupabase();
    let query = supabase
      .from('attendance')
      .select('*')
      .order('attendance_date', { ascending: false });

    if (params?.month && params?.year) {
      const start = `${params.year}-${String(params.month).padStart(2, '0')}-01`;
      const endDate = new Date(params.year, params.month, 0);
      const end = `${params.year}-${String(params.month).padStart(2, '0')}-${String(
        endDate.getDate()
      ).padStart(2, '0')}`;
      query = query.gte('attendance_date', start).lte('attendance_date', end);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []) as AttendanceRecord[];
  },

  async getTodayAttendanceForEmployee(employeeId: string, todayIso: string): Promise<AttendanceRecord | null> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('attendance')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('attendance_date', todayIso)
      .maybeSingle();
    if (error) throw error;
    return (data as AttendanceRecord | null) ?? null;
  },

  async listAllAttendance(filters?: {
    date?: string;
    month?: number;
    year?: number;
    employeeId?: string;
    status?: AttendanceStatus | 'all';
  }): Promise<AttendanceRecord[]> {
    const supabase = getSupabase();
    let query = supabase
      .from('attendance')
      .select(
        '*, employee:employees(id, employee_code, full_name, email, department_id, designation, department:departments(id, name, code))'
      )
      .order('attendance_date', { ascending: false });

    if (filters?.date) {
      query = query.eq('attendance_date', filters.date);
    } else if (filters?.month && filters?.year) {
      const start = `${filters.year}-${String(filters.month).padStart(2, '0')}-01`;
      const endDate = new Date(filters.year, filters.month, 0);
      const end = `${filters.year}-${String(filters.month).padStart(2, '0')}-${String(
        endDate.getDate()
      ).padStart(2, '0')}`;
      query = query.gte('attendance_date', start).lte('attendance_date', end);
    }

    if (filters?.employeeId && filters.employeeId !== 'all') {
      query = query.eq('employee_id', filters.employeeId);
    }
    if (filters?.status && filters.status !== 'all') {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []) as AttendanceRecord[];
  },

  async upsertAttendanceOverride(payload: {
    employee_id: string;
    attendance_date: string;
    status: AttendanceStatus;
    total_hours: number;
    notes?: string;
  }): Promise<AttendanceRecord> {
    const supabase = getSupabase();
    const { data: userData } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from('attendance')
      .upsert(
        {
          employee_id: payload.employee_id,
          attendance_date: payload.attendance_date,
          status: payload.status,
          total_hours: payload.total_hours,
          notes: payload.notes ?? null,
          is_manual_override: true,
          updated_by: userData.user?.id ?? null,
        },
        { onConflict: 'employee_id,attendance_date' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return data as AttendanceRecord;
  },
};
