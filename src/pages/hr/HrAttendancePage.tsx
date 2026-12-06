import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock, Download, Edit, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { attendanceService } from '@/services/attendanceService';
import { employeeService } from '@/services/employeeService';
import type { AttendanceRecord, AttendanceStatus, Department, Employee } from '@/types/hrms';
import { formatDate, formatTime, MONTH_NAMES } from '@/utils/formatters';
import { AttendanceStatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { StatCard } from '@/components/common/StatCard';
import { DataTablePagination } from '@/components/common/DataTablePagination';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const PAGE_SIZE = 12;

export function HrAttendancePage() {
  const { companySettings } = useAuth();
  const now = new Date();
  const timezone = companySettings?.timezone || 'UTC';

  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [selectedDate, setSelectedDate] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | 'all'>('all');
  const [page, setPage] = useState(1);

  // Manual override modal
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [ovEmployeeId, setOvEmployeeId] = useState('');
  const [ovDate, setOvDate] = useState(new Date().toISOString().slice(0, 10));
  const [ovStatus, setOvStatus] = useState<AttendanceStatus>('present');
  const [ovHours, setOvHours] = useState(8);
  const [ovNotes, setOvNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [attList, emps, depts] = await Promise.all([
        attendanceService.listAllAttendance({
          date: selectedDate || undefined,
          month: selectedDate ? undefined : month,
          year: selectedDate ? undefined : year,
          employeeId: employeeFilter,
          status: statusFilter,
        }),
        employeeService.listEmployees(),
        employeeService.listDepartments(),
      ]);
      setRecords(attList);
      setEmployees(emps);
      setDepartments(depts);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load attendance records');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, month, year, employeeFilter, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (deptFilter !== 'ALL' && r.employee?.department_id !== deptFilter) return false;
      return true;
    });
  }, [records, deptFilter]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const stats = useMemo(() => {
    return {
      present: filtered.filter((r) => r.status === 'present').length,
      halfDay: filtered.filter((r) => r.status === 'half_day').length,
      absent: filtered.filter((r) => r.status === 'absent').length,
      missingCheckout: filtered.filter((r) => r.check_in_at && !r.check_out_at).length,
    };
  }, [filtered]);

  const handleExportCsv = () => {
    const headers = ['Date', 'Employee ID', 'Employee Name', 'Department', 'Check In', 'Check Out', 'Total Hours', 'Status'];
    const rows = filtered.map((r) => [
      r.attendance_date,
      r.employee?.employee_code || '',
      r.employee?.full_name || '',
      r.employee?.department?.name || '',
      r.check_in_at ? formatTime(r.check_in_at, timezone) : '',
      r.check_out_at ? formatTime(r.check_out_at, timezone) : '',
      String(r.total_hours),
      r.status,
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-report-${year}-${String(month).padStart(2, '0')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openOverride = (rec?: AttendanceRecord) => {
    if (rec) {
      setOvEmployeeId(rec.employee_id);
      setOvDate(rec.attendance_date);
      setOvStatus(rec.status);
      setOvHours(Number(rec.total_hours));
      setOvNotes(rec.notes || '');
    } else {
      setOvEmployeeId(employees[0]?.id || '');
      setOvDate(new Date().toISOString().slice(0, 10));
      setOvStatus('present');
      setOvHours(8);
      setOvNotes('');
    }
    setOverrideOpen(true);
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ovEmployeeId || !ovDate) return;
    setSaving(true);
    try {
      await attendanceService.upsertAttendanceOverride({
        employee_id: ovEmployeeId,
        attendance_date: ovDate,
        status: ovStatus,
        total_hours: Number(ovHours) || 0,
        notes: ovNotes.trim() || undefined,
      });
      toast.success('Attendance record updated');
      setOverrideOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save attendance');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Attendance Management
          </h1>
          <p className="text-sm text-slate-500">
            Monitor employee check-ins, missing check-outs, and export monthly attendance reports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={handleExportCsv} disabled={filtered.length === 0}>
            <Download className="h-4 w-4" />
            Export CSV Report
          </Button>
          <Button variant="primary" onClick={() => openOverride()}>
            <Plus className="h-4 w-4" />
            Record / Adjust Attendance
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Present Records" value={stats.present} icon={Clock} tone="emerald" />
        <StatCard title="Half-Day Records" value={stats.halfDay} icon={Clock} tone="amber" />
        <StatCard title="Absent Records" value={stats.absent} icon={Clock} tone="rose" />
        <StatCard
          title="Missing Check-Outs"
          value={stats.missingCheckout}
          icon={AlertTriangle}
          tone="amber"
        />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <CardTitle>Attendance Records</CardTitle>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Select
              value={month}
              disabled={Boolean(selectedDate)}
              onChange={(e) => {
                setMonth(Number(e.target.value));
                setPage(1);
              }}
            >
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx + 1}>
                  {m}
                </option>
              ))}
            </Select>
            <Select
              value={year}
              disabled={Boolean(selectedDate)}
              onChange={(e) => {
                setYear(Number(e.target.value));
                setPage(1);
              }}
            >
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
            <Input
              type="date"
              title="Filter specific date"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                setPage(1);
              }}
            />
            <Select
              value={deptFilter}
              onChange={(e) => {
                setDeptFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Select
              value={employeeFilter}
              onChange={(e) => {
                setEmployeeFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Employees</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name} ({emp.employee_code})
                </option>
              ))}
            </Select>
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as AttendanceStatus | 'all');
                setPage(1);
              }}
            >
              <option value="all">All Statuses</option>
              <option value="present">Present</option>
              <option value="half_day">Half Day</option>
              <option value="incomplete">Incomplete (Missing Out)</option>
              <option value="absent">Absent</option>
            </Select>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading attendance...</div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Clock}
                title="No Attendance Records"
                description="No attendance logs match the selected filters."
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-y border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">Check-In</th>
                      <th className="px-4 py-3">Check-Out</th>
                      <th className="px-4 py-3">Hours</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Adjust</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paged.map((rec) => {
                      const missingOut = Boolean(rec.check_in_at && !rec.check_out_at);
                      return (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                            {formatDate(rec.attendance_date)}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">
                              {rec.employee?.full_name || 'Unknown'}
                            </p>
                            <p className="font-mono text-xs text-slate-500">
                              {rec.employee?.employee_code}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {rec.employee?.department?.name || 'General'}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {formatTime(rec.check_in_at, timezone)}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {missingOut ? (
                              <span className="text-xs font-semibold text-amber-700">
                                Missing Check-Out
                              </span>
                            ) : (
                              formatTime(rec.check_out_at, timezone)
                            )}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900">
                            {rec.total_hours}h
                          </td>
                          <td className="px-4 py-3">
                            <AttendanceStatusBadge status={rec.status} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openOverride(rec)}
                            >
                              <Edit className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <DataTablePagination
                page={page}
                pageSize={PAGE_SIZE}
                totalItems={filtered.length}
                onPageChange={setPage}
              />
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={overrideOpen} onOpenChange={setOverrideOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>HR Attendance Override</DialogTitle>
            <DialogDescription>
              Regularize missing check-outs or record absent/half-day status.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveOverride} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Employee</Label>
              <Select value={ovEmployeeId} onChange={(e) => setOvEmployeeId(e.target.value)}>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} ({e.employee_code})
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" value={ovDate} onChange={(e) => setOvDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={ovStatus}
                  onChange={(e) => setOvStatus(e.target.value as AttendanceStatus)}
                >
                  <option value="present">Present</option>
                  <option value="half_day">Half Day</option>
                  <option value="absent">Absent</option>
                  <option value="incomplete">Incomplete</option>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Total Working Hours</Label>
              <Input
                type="number"
                step="0.25"
                min={0}
                max={24}
                value={ovHours}
                onChange={(e) => setOvHours(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>HR Notes</Label>
              <Input
                placeholder="Reason for adjustment..."
                value={ovNotes}
                onChange={(e) => setOvNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOverrideOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Record'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
