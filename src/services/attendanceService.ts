
import { getSupabase } from '@/lib/supabase';
import { emailService } from '@/services/emailService';
import type { AttendanceRecord, AttendanceStatus } from '@/types/hrms';

// Explicit foreign-key relationships prevent Supabase PGRST201 errors.
const ATTENDANCE_EMPLOYEE_SELECT = `
  *,
  employee:employees!attendance_employee_id_fkey (
    id,
    employee_code,
    full_name,
    email,
    department_id,
    designation,
    department:departments!employees_department_id_fkey (
      id,
      name,
      code
    )
  )
`;

export const attendanceService = {
  // Employee check-in
  async checkIn(): Promise<AttendanceRecord> {
    const supabase = getSupabase();

    const { data, error } = await supabase.rpc('attendance_check_in');

    if (error) {
      throw error;
    }

    return data as AttendanceRecord;
  },

  // Employee check-out
  async checkOut(): Promise<AttendanceRecord> {
    const supabase = getSupabase();

    const { data, error } = await supabase.rpc('attendance_check_out');

    if (error) {
      throw error;
    }

    return data as AttendanceRecord;
  },

  // Get logged-in employee attendance
  async getMyAttendance(params?: {
    month?: number;
    year?: number;
  }): Promise<AttendanceRecord[]> {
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

    if (error) {
      throw error;
    }

    return (data ?? []) as AttendanceRecord[];
  },

  // Get attendance for a particular employee on a particular date
  async getTodayAttendanceForEmployee(
    employeeId: string,
    todayIso: string
  ): Promise<AttendanceRecord | null> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('attendance')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('attendance_date', todayIso)
      .maybeSingle();

    if (error) {
      throw error;
    }

    return (data as AttendanceRecord | null) ?? null;
  },

  // HR Admin: Get all attendance records with employee details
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
      .select(ATTENDANCE_EMPLOYEE_SELECT)
      .order('attendance_date', { ascending: false });

    // Filter by specific date
    if (filters?.date) {
      query = query.eq('attendance_date', filters.date);
    }
    // Filter by month and year
    else if (filters?.month && filters?.year) {
      const start = `${filters.year}-${String(filters.month).padStart(2, '0')}-01`;

      const endDate = new Date(filters.year, filters.month, 0);

      const end = `${filters.year}-${String(filters.month).padStart(2, '0')}-${String(
        endDate.getDate()
      ).padStart(2, '0')}`;

      query = query.gte('attendance_date', start).lte('attendance_date', end);
    }

    // Filter by employee
    if (filters?.employeeId && filters.employeeId !== 'all') {
      query = query.eq('employee_id', filters.employeeId);
    }

    // Filter by attendance status
    if (filters?.status && filters.status !== 'all') {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query;

    if (error) {
      throw error;
    }

    return (data ?? []) as AttendanceRecord[];
  },

  // HR Admin: Manually add or update attendance
  async upsertAttendanceOverride(payload: {
    employee_id: string;
    attendance_date: string;
    status: AttendanceStatus;
    total_hours: number;
    notes?: string;
  }): Promise<AttendanceRecord> {
    const supabase = getSupabase();

    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError) {
      throw userError;
    }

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
        {
          onConflict: 'employee_id,attendance_date',
        }
      )
      .select('*')
      .single();

    if (error) {
      throw error;
    }

    // A database trigger queues an email when HR changes status/hours. Ask the
    // server to send it. Best-effort: never blocks or fails the override.
    void emailService.notifyAttendanceCorrected((data as AttendanceRecord).id);

    return data as AttendanceRecord;
  },
};
