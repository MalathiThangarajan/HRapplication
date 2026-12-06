import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  CalendarCheck2,
  Clock,
  CreditCard,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { employeeService } from '@/services/employeeService';
import { attendanceService } from '@/services/attendanceService';
import { leaveService } from '@/services/leaveService';
import { payrollService } from '@/services/payrollService';
import type {
  AttendanceRecord,
  Department,
  Employee,
  LeaveApplication,
  PayrollRecord,
} from '@/types/hrms';
import { formatCurrency, formatDate, formatDateTime, MONTH_NAMES } from '@/utils/formatters';
import { StatCard } from '@/components/common/StatCard';
import { LeaveStatusBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const CHART_COLORS = ['#1E3A8A', '#0F766E', '#D97706', '#4F46E5', '#0284C7', '#64748B'];

export function HrDashboardPage() {
  const { companySettings } = useAuth();
  const [loading, setLoading] = useState(true);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<LeaveApplication[]>([]);
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);

  const now = new Date();
  const curMonth = now.getMonth() + 1;
  const curYear = now.getFullYear();
  const timezone = companySettings?.timezone || 'UTC';
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(now);
  const currency = companySettings?.currency_symbol || '$';

  const loadAll = useCallback(async () => {
    try {
      const [emps, depts, attList, leaveList, payrollList] = await Promise.all([
        employeeService.listEmployees(),
        employeeService.listDepartments(),
        attendanceService.listAllAttendance({ month: curMonth, year: curYear }),
        leaveService.listAllLeaveApplications(),
        payrollService.listAllPayroll(undefined, curYear),
      ]);
      setEmployees(emps);
      setDepartments(depts);
      setAttendance(attList);
      setLeaves(leaveList);
      setPayrolls(payrollList);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load HR dashboard');
    } finally {
      setLoading(false);
    }
  }, [curMonth, curYear]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel('hr-dashboard-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_applications' }, loadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance' }, loadAll)
      .subscribe();
    return () => {
      supabase?.removeChannel(channel);
    };
  }, [loadAll]);

  const metrics = useMemo(() => {
    const totalEmployees = employees.length;
    const activeEmployees = employees.filter(
      (e) => e.employment_status === 'active' || e.employment_status === 'probation'
    ).length;

    const todayAtt = attendance.filter((a) => a.attendance_date === todayIso);
    const presentToday = todayAtt.filter(
      (a) => a.status === 'present' || a.status === 'half_day' || a.status === 'incomplete'
    ).length;
    const absentToday = Math.max(0, activeEmployees - presentToday);

    const pendingLeaves = leaves.filter((l) => l.status === 'PENDING').length;
    const approvedLeaves = leaves.filter((l) => l.status === 'APPROVED').length;

    const currentMonthPayroll = payrolls
      .filter((p) => p.pay_month === curMonth && p.pay_year === curYear)
      .reduce((acc, p) => acc + Number(p.net_salary || 0), 0);

    return {
      totalEmployees,
      activeEmployees,
      presentToday,
      absentToday,
      pendingLeaves,
      approvedLeaves,
      currentMonthPayroll,
    };
  }, [employees, attendance, leaves, payrolls, todayIso, curMonth, curYear]);

  // Chart 1: Department distribution
  const deptDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of departments) counts.set(d.name, 0);
    for (const e of employees) {
      const name = e.department?.name || 'Unassigned';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .filter((x) => x.count > 0);
  }, [employees, departments]);

  // Chart 2: Monthly attendance status breakdown
  const attendanceOverview = useMemo(() => {
    const counts = { Present: 0, 'Half Day': 0, Incomplete: 0, Absent: 0 };
    for (const a of attendance) {
      if (a.status === 'present') counts.Present += 1;
      else if (a.status === 'half_day') counts['Half Day'] += 1;
      else if (a.status === 'incomplete') counts.Incomplete += 1;
      else counts.Absent += 1;
    }
    return Object.entries(counts).map(([status, count]) => ({ status, count }));
  }, [attendance]);

  // Chart 3: Leave application trends by month (current year)
  const leaveTrends = useMemo(() => {
    return MONTH_NAMES.slice(0, curMonth).map((mName, idx) => {
      const m = idx + 1;
      const inMonth = leaves.filter((l) => {
        const d = new Date(l.created_at);
        return d.getFullYear() === curYear && d.getMonth() + 1 === m;
      });
      return {
        month: mName.slice(0, 3),
        Pending: inMonth.filter((l) => l.status === 'PENDING').length,
        Approved: inMonth.filter((l) => l.status === 'APPROVED').length,
        Rejected: inMonth.filter((l) => l.status === 'REJECTED').length,
      };
    });
  }, [leaves, curMonth, curYear]);

  // Chart 4: Monthly Payroll Totals
  const payrollOverview = useMemo(() => {
    return MONTH_NAMES.slice(0, curMonth).map((mName, idx) => {
      const m = idx + 1;
      const rows = payrolls.filter((p) => p.pay_month === m && p.pay_year === curYear);
      return {
        month: mName.slice(0, 3),
        Gross: rows.reduce((s, r) => s + Number(r.gross_salary), 0),
        Net: rows.reduce((s, r) => s + Number(r.net_salary), 0),
      };
    });
  }, [payrolls, curMonth, curYear]);

  // Recent Activity Feed
  const recentActivities = useMemo(() => {
    type ActivityItem = { id: string; title: string; detail: string; time: string; kind: string };
    const items: ActivityItem[] = [];

    for (const e of employees.slice(0, 3)) {
      items.push({
        id: `emp-${e.id}`,
        title: `Employee Added: ${e.full_name}`,
        detail: `${e.employee_code} · ${e.designation}`,
        time: e.created_at,
        kind: 'Employee',
      });
    }

    for (const l of leaves.slice(0, 5)) {
      items.push({
        id: `leave-${l.id}`,
        title: `Leave ${l.status}: ${l.application_code}`,
        detail: `${l.employee?.full_name || 'Employee'} (${l.total_days}d ${l.leave_type})`,
        time: l.reviewed_at || l.created_at,
        kind: 'Leave',
      });
    }

    for (const a of attendance.slice(0, 3)) {
      items.push({
        id: `att-${a.id}`,
        title: `Attendance: ${a.employee?.full_name || 'Employee'}`,
        detail: `${formatDate(a.attendance_date)} · ${a.status.replace('_', ' ')} (${a.total_hours}h)`,
        time: a.updated_at,
        kind: 'Attendance',
      });
    }

    return items
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
      .slice(0, 8);
  }, [employees, leaves, attendance]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            HR Executive Dashboard
          </h1>
          <p className="text-sm text-slate-500">
            Real-time workforce metrics, leave approvals, attendance, and payroll analytics.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/hr/employees">Manage Employees</Link>
          </Button>
          <Button asChild variant="primary" size="sm">
            <Link to="/hr/leaves">
              Review Pending Leaves ({metrics.pendingLeaves})
            </Link>
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <StatCard title="Total Employees" value={metrics.totalEmployees} icon={Users} tone="navy" />
        <StatCard
          title="Active Employees"
          value={metrics.activeEmployees}
          icon={UserCheck}
          tone="emerald"
        />
        <StatCard
          title="Present Today"
          value={metrics.presentToday}
          icon={Clock}
          tone="emerald"
        />
        <StatCard
          title="Absent Today"
          value={metrics.absentToday}
          icon={UserMinus}
          tone="rose"
        />
        <StatCard
          title="Pending Leaves"
          value={metrics.pendingLeaves}
          icon={CalendarCheck2}
          tone="amber"
        />
        <StatCard
          title="Approved Leaves"
          value={metrics.approvedLeaves}
          icon={CalendarCheck2}
          tone="navy"
        />
        <StatCard
          title="Monthly Payroll"
          value={formatCurrency(metrics.currentMonthPayroll, currency)}
          subtitle={MONTH_NAMES[curMonth - 1]}
          icon={CreditCard}
          tone="navy"
        />
      </div>

      {/* Charts Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Department Distribution */}
        <Card>
          <CardHeader>
            <CardTitle>Department-Wise Distribution</CardTitle>
            <CardDescription>Headcount across organizational departments</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {deptDistribution.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-400">
                Add employees to visualize department distribution
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={deptDistribution}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={90}
                    paddingAngle={3}
                  >
                    {deptDistribution.map((entry, idx) => (
                      <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Monthly Attendance Overview */}
        <Card>
          <CardHeader>
            <CardTitle>Monthly Attendance Overview</CardTitle>
            <CardDescription>
              {MONTH_NAMES[curMonth - 1]} {curYear} attendance records by status
            </CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={attendanceOverview}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="status" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#1E3A8A" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Leave Application Trends */}
        <Card>
          <CardHeader>
            <CardTitle>Leave Application Trends ({curYear})</CardTitle>
            <CardDescription>Monthly submissions by approval status</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={leaveTrends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Area
                  type="monotone"
                  dataKey="Approved"
                  stackId="1"
                  stroke="#059669"
                  fill="#10B981"
                  fillOpacity={0.3}
                />
                <Area
                  type="monotone"
                  dataKey="Pending"
                  stackId="1"
                  stroke="#D97706"
                  fill="#F59E0B"
                  fillOpacity={0.3}
                />
                <Area
                  type="monotone"
                  dataKey="Rejected"
                  stackId="1"
                  stroke="#DC2626"
                  fill="#EF4444"
                  fillOpacity={0.25}
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Payroll Overview */}
        <Card>
          <CardHeader>
            <CardTitle>Payroll Overview ({curYear})</CardTitle>
            <CardDescription>Published monthly gross vs. net payroll disbursements</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={payrollOverview}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="Gross" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Net" fill="#1E3A8A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Recent Leaves & Activity Feed */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Leave Requests</CardTitle>
              <CardDescription>Latest employee submissions awaiting or post-review</CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to="/hr/leaves">Open Approvals</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {leaves.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No leave requests yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {leaves.slice(0, 5).map((l) => (
                  <div key={l.id} className="flex items-center justify-between py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">
                        {l.employee?.full_name || 'Employee'} ·{' '}
                        <span className="font-mono text-xs text-slate-500">
                          {l.application_code}
                        </span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {l.leave_type.toUpperCase()} · {formatDate(l.start_date)} to{' '}
                        {formatDate(l.end_date)} ({l.total_days}d)
                      </p>
                    </div>
                    <LeaveStatusBadge status={l.status} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Recent Workforce Activity</CardTitle>
                <CardDescription>Employees, leave decisions, and attendance logs</CardDescription>
              </div>
              <Activity className="h-4 w-4 text-slate-400" />
            </div>
          </CardHeader>
          <CardContent>
            {recentActivities.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No recent activity.</p>
            ) : (
              <div className="space-y-3">
                {recentActivities.map((act) => (
                  <div
                    key={act.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/60 p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{act.title}</p>
                      <p className="text-slate-600 truncate">{act.detail}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {formatDateTime(act.time, timezone)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
