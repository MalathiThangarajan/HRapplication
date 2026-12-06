import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, LogIn, LogOut as LogOutIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { attendanceService } from '@/services/attendanceService';
import type { AttendanceRecord } from '@/types/hrms';
import { formatDate, formatTime, MONTH_NAMES } from '@/utils/formatters';
import { AttendanceStatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { StatCard } from '@/components/common/StatCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';

export function MyAttendancePage() {
  const { employee, companySettings } = useAuth();
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const timezone = companySettings?.timezone || 'UTC';
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());

  const loadData = useCallback(async () => {
    if (!employee) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [list, todayRec] = await Promise.all([
        attendanceService.getMyAttendance({ month, year }),
        attendanceService.getTodayAttendanceForEmployee(employee.id, todayIso),
      ]);
      setRecords(list);
      setTodayRecord(todayRec);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load attendance');
    } finally {
      setLoading(false);
    }
  }, [employee, month, year, todayIso]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCheckIn = async () => {
    setSubmitting(true);
    try {
      const row = await attendanceService.checkIn();
      setTodayRecord(row);
      toast.success('Checked in successfully');
      loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Check-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async () => {
    setSubmitting(true);
    try {
      const row = await attendanceService.checkOut();
      setTodayRecord(row);
      toast.success(`Checked out (${row.total_hours} hrs logged)`);
      loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Check-out failed');
    } finally {
      setSubmitting(false);
    }
  };

  const stats = useMemo(() => {
    const presentDays = records.filter((r) => r.status === 'present').length;
    const halfDays = records.filter((r) => r.status === 'half_day').length;
    const incompleteDays = records.filter((r) => r.status === 'incomplete').length;
    const totalHours = records.reduce((acc, r) => acc + Number(r.total_hours || 0), 0);
    return {
      presentDays,
      halfDays,
      incompleteDays,
      totalHours: totalHours.toFixed(2),
    };
  }, [records]);

  const canCheckIn = !todayRecord;
  const canCheckOut = Boolean(todayRecord && todayRecord.check_in_at && !todayRecord.check_out_at);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Attendance</h1>
          <p className="text-sm text-slate-500">
            Server-verified timestamps ({timezone}). Full day: {companySettings?.full_day_hours ?? 8}h · Half day: {companySettings?.half_day_hours ?? 4}h.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="success" disabled={!canCheckIn || submitting} onClick={handleCheckIn}>
            <LogIn className="h-4 w-4" />
            Check In
          </Button>
          <Button variant="destructive" disabled={!canCheckOut || submitting} onClick={handleCheckOut}>
            <LogOutIcon className="h-4 w-4" />
            Check Out
          </Button>
        </div>
      </div>

      {/* Today Banner */}
      <Card className="border-blue-100 bg-blue-50/40">
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-900">
              Today · {formatDate(todayIso, 'EEEE, MMM dd, yyyy')}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              {todayRecord ? (
                <AttendanceStatusBadge status={todayRecord.status} />
              ) : (
                <Badge variant="secondary">Not Checked In</Badge>
              )}
              <span className="text-sm text-slate-700">
                Check-In: <strong>{formatTime(todayRecord?.check_in_at, timezone)}</strong>
              </span>
              <span className="text-sm text-slate-700">
                Check-Out: <strong>{formatTime(todayRecord?.check_out_at, timezone)}</strong>
              </span>
              <span className="text-sm text-slate-700">
                Hours: <strong>{todayRecord?.total_hours ?? 0}h</strong>
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Present Days" value={stats.presentDays} icon={Clock} tone="emerald" />
        <StatCard title="Half Days" value={stats.halfDays} icon={Clock} tone="amber" />
        <StatCard title="Incomplete" value={stats.incompleteDays} icon={Clock} tone="rose" />
        <StatCard title="Total Hours" value={`${stats.totalHours}h`} icon={Clock} tone="navy" />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Monthly Attendance History</CardTitle>
            <CardDescription>Daily check-in, check-out, and working hours</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="w-36"
            >
              {MONTH_NAMES.map((name, idx) => (
                <option key={name} value={idx + 1}>
                  {name}
                </option>
              ))}
            </Select>
            <Select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="w-28"
            >
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading attendance log...</div>
          ) : records.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Clock}
                title="No Attendance Records"
                description="No attendance entries found for the selected month."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Check-In</th>
                    <th className="px-4 py-3">Check-Out</th>
                    <th className="px-4 py-3">Total Hours</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {formatDate(rec.attendance_date, 'EEE, MMM dd, yyyy')}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {formatTime(rec.check_in_at, timezone)}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {formatTime(rec.check_out_at, timezone)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {rec.total_hours} hrs
                      </td>
                      <td className="px-4 py-3">
                        <AttendanceStatusBadge status={rec.status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {rec.notes || (rec.is_manual_override ? 'HR Adjusted' : '—')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
