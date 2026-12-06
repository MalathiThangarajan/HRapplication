
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  CalendarCheck2,
  CalendarDays,
  CalendarPlus,
  Clock,
  CreditCard,
  Download,
  LogIn,
  LogOut as LogOutIcon,
  UserCircle,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

import { attendanceService } from '@/services/attendanceService';
import { leaveService } from '@/services/leaveService';
import { payrollService } from '@/services/payrollService';
import { notificationService } from '@/services/notificationService';

import type {
  AttendanceRecord,
  LeaveApplication,
  LeaveBalance,
  NotificationItem,
  PayslipRecord,
} from '@/types/hrms';

import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatTime,
  getMonthLabel,
} from '@/utils/formatters';

import {
  getAvailableBalance,
  getTotalAvailablePaidLeave,
} from '@/utils/leaveCalculations';

import { downloadPayslipPdf } from '@/utils/pdfPayslip';

import { StatCard } from '@/components/common/StatCard';
import {
  AttendanceStatusBadge,
  LeaveStatusBadge,
  LeaveTypeBadge,
} from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

export function EmployeeDashboardPage() {
  const { user, employee, profile, companySettings } = useAuth();

  const [loading, setLoading] = useState(true);
  const [checkingAction, setCheckingAction] = useState(false);

  const [todayAttendance, setTodayAttendance] =
    useState<AttendanceRecord | null>(null);

  const [leaveBalance, setLeaveBalance] =
    useState<LeaveBalance | null>(null);

  const [leaves, setLeaves] = useState<LeaveApplication[]>([]);

  const [latestPayslip, setLatestPayslip] =
    useState<PayslipRecord | null>(null);

  const [notifications, setNotifications] =
    useState<NotificationItem[]>([]);

  const timezone = companySettings?.timezone || 'UTC';

  const todayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
  }).format(new Date());

  // Load employee dashboard data.
  const loadDashboard = useCallback(async () => {
    if (!user || !employee) {
      setLoading(false);
      return;
    }

    try {
      const [
        attendance,
        balance,
        leaveList,
        payslips,
        notificationList,
      ] = await Promise.all([
        attendanceService.getTodayAttendanceForEmployee(
          employee.id,
          todayIso
        ),
        leaveService.getMyLeaveBalance(
          employee.id,
          new Date().getFullYear()
        ),
        leaveService.listMyLeaveApplications(employee.id),
        payrollService.listMyPayslips(employee.id),
        notificationService.listMyNotifications(user.id, 5),
      ]);

      setTodayAttendance(attendance);
      setLeaveBalance(balance);
      setLeaves(leaveList);
      setLatestPayslip(payslips[0] ?? null);
      setNotifications(notificationList);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Failed to load dashboard data'
      );
    } finally {
      setLoading(false);
    }
  }, [user, employee, todayIso]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Realtime updates for employee leave applications and balances.
  useEffect(() => {
    const client = supabase;

    if (!employee || !client) {
      return;
    }

    const channel = client
      .channel(`emp-dashboard-${employee.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'leave_applications',
          filter: `employee_id=eq.${employee.id}`,
        },
        () => {
          void loadDashboard();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'leave_balances',
          filter: `employee_id=eq.${employee.id}`,
        },
        () => {
          void loadDashboard();
        }
      )
      .subscribe();

    return () => {
      client
        .removeChannel(channel)
        .catch((error: unknown) => {
          console.error(
            'Failed to remove employee dashboard realtime channel:',
            error
          );
        });
    };
  }, [employee, loadDashboard]);

  // Employee check-in.
  const handleCheckIn = async () => {
    if (checkingAction) return;

    setCheckingAction(true);

    try {
      const record = await attendanceService.checkIn();

      setTodayAttendance(record);

      toast.success('Checked in successfully');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Check-in failed'
      );
    } finally {
      setCheckingAction(false);
    }
  };

  // Employee check-out.
  const handleCheckOut = async () => {
    if (checkingAction) return;

    setCheckingAction(true);

    try {
      const record = await attendanceService.checkOut();

      setTodayAttendance(record);

      toast.success(
        `Checked out (${record.total_hours} hrs recorded)`
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Check-out failed'
      );
    } finally {
      setCheckingAction(false);
    }
  };

  // Loading state.
  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full rounded-xl" />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      </div>
    );
  }

  // Employee account without a linked employee record.
  if (!employee) {
    return (
      <EmptyState
        icon={UserCircle}
        title="Employee Profile Pending Linking"
        description="Your login account is active, but an HR Administrator has not yet created or linked your Employee Directory record."
      />
    );
  }

  const displayName =
    employee.full_name ||
    profile?.full_name ||
    user?.email ||
    'Employee';

  const casualBal = getAvailableBalance(leaveBalance, 'casual');
  const sickBal = getAvailableBalance(leaveBalance, 'sick');
  const earnedBal = getAvailableBalance(leaveBalance, 'earned');

  const totalLeaveBal =
    getTotalAvailablePaidLeave(leaveBalance);

  const pendingCount = leaves.filter(
    (leave) => leave.status === 'PENDING'
  ).length;

  const approvedCount = leaves.filter(
    (leave) => leave.status === 'APPROVED'
  ).length;

  const canCheckIn = !todayAttendance;

  const canCheckOut = Boolean(
    todayAttendance &&
    todayAttendance.check_in_at &&
    !todayAttendance.check_out_at
  );

  return (
    <div className="space-y-6">
      {/* Welcome Hero and Quick Actions */}
      <Card className="border-slate-200 bg-gradient-to-r from-slate-900 via-slate-900 to-blue-950 text-white shadow-sm">
        <CardContent className="p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="border-blue-400/30 bg-blue-500/20 text-blue-200">
                  {employee.employee_code}
                </Badge>

                <Badge className="border-white/15 bg-white/10 text-slate-200">
                  {employee.department?.name ||
                    'General Department'}
                </Badge>

                <span className="text-xs text-slate-300">
                  {employee.designation}
                </span>
              </div>

              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Welcome back, {displayName}
              </h1>

              <p className="text-sm text-slate-300">
                Manage your daily attendance, leave requests, and
                monthly payslips from one place.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="success"
                onClick={handleCheckIn}
                disabled={!canCheckIn || checkingAction}
                className="gap-1.5"
              >
                <LogIn className="h-4 w-4" />
                Check In
              </Button>

              <Button
                variant="destructive"
                onClick={handleCheckOut}
                disabled={!canCheckOut || checkingAction}
                className="gap-1.5"
              >
                <LogOutIcon className="h-4 w-4" />
                Check Out
              </Button>

              <Button
                asChild
                className="bg-white text-slate-900 hover:bg-slate-100"
              >
                <Link to="/employee/apply-leave">
                  <CalendarPlus className="h-4 w-4" />
                  Apply for Leave
                </Link>
              </Button>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2 border-t border-white/10 pt-4 text-xs">
            <Link
              to="/employee/attendance"
              className="rounded-lg bg-white/10 px-3 py-1.5 font-medium text-slate-200 hover:bg-white/20"
            >
              View Attendance
            </Link>

            <Link
              to="/employee/leaves"
              className="rounded-lg bg-white/10 px-3 py-1.5 font-medium text-slate-200 hover:bg-white/20"
            >
              My Leave History
            </Link>

            <Link
              to="/employee/payslips"
              className="rounded-lg bg-white/10 px-3 py-1.5 font-medium text-slate-200 hover:bg-white/20"
            >
              View Payslips
            </Link>

            <Link
              to="/employee/profile"
              className="rounded-lg bg-white/10 px-3 py-1.5 font-medium text-slate-200 hover:bg-white/20"
            >
              View Profile &amp; 2FA
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Leave and Application Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <StatCard
          title="Total Leave Balance"
          value={`${totalLeaveBal} d`}
          subtitle="Available paid leave"
          icon={CalendarDays}
          tone="navy"
        />

        <StatCard
          title="Casual Leave"
          value={`${casualBal} d`}
          subtitle={`of ${leaveBalance?.casual_total ?? 12} days`}
          icon={CalendarCheck2}
          tone="emerald"
        />

        <StatCard
          title="Sick Leave"
          value={`${sickBal} d`}
          subtitle={`of ${leaveBalance?.sick_total ?? 12} days`}
          icon={CalendarCheck2}
          tone="amber"
        />

        <StatCard
          title="Earned Leave"
          value={`${earnedBal} d`}
          subtitle={`of ${leaveBalance?.earned_total ?? 15} days`}
          icon={CalendarCheck2}
          tone="navy"
        />

        <StatCard
          title="Pending Leaves"
          value={pendingCount}
          subtitle="Awaiting HR review"
          icon={Clock}
          tone="amber"
        />

        <StatCard
          title="Approved Leaves"
          value={approvedCount}
          subtitle="Total approved requests"
          icon={CalendarCheck2}
          tone="emerald"
        />
      </div>

      {/* Attendance, Payslip and Notifications */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Today's Attendance */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Today's Attendance</CardTitle>

              {todayAttendance ? (
                <AttendanceStatusBadge
                  status={todayAttendance.status}
                />
              ) : (
                <Badge variant="secondary">
                  Not Checked In
                </Badge>
              )}
            </div>

            <CardDescription>
              {formatDate(todayIso, 'EEEE, MMM dd, yyyy')}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Check-In
                </p>

                <p className="mt-1 text-base font-bold text-slate-900">
                  {formatTime(
                    todayAttendance?.check_in_at,
                    timezone
                  )}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Check-Out
                </p>

                <p className="mt-1 text-base font-bold text-slate-900">
                  {formatTime(
                    todayAttendance?.check_out_at,
                    timezone
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-500">
                Working Hours Logged
              </span>

              <span className="font-semibold text-slate-900">
                {todayAttendance
                  ? `${todayAttendance.total_hours} hrs`
                  : '0.00 hrs'}
              </span>
            </div>

            <Button asChild variant="outline" className="w-full">
              <Link to="/employee/attendance">
                View Attendance Log
              </Link>
            </Button>
          </CardContent>
        </Card>

        {/* Latest Payslip */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Latest Payslip</CardTitle>
              <CreditCard className="h-4 w-4 text-blue-900" />
            </div>

            <CardDescription>
              {latestPayslip
                ? getMonthLabel(
                  latestPayslip.pay_month,
                  latestPayslip.pay_year
                )
                : 'No published payslips yet'}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {latestPayslip ? (
              <>
                <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4">
                  <p className="text-xs font-medium text-blue-900">
                    Net Payable Salary
                  </p>

                  <p className="mt-1 text-2xl font-bold text-slate-900">
                    {formatCurrency(
                      latestPayslip.snapshot_data.net_salary,
                      latestPayslip.snapshot_data.currency_symbol
                    )}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    Gross:{' '}
                    {formatCurrency(
                      latestPayslip.snapshot_data.gross_salary,
                      latestPayslip.snapshot_data.currency_symbol
                    )}{' '}
                    · Payslip #{latestPayslip.payslip_number}
                  </p>
                </div>

                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    className="flex-1"
                    onClick={() =>
                      downloadPayslipPdf(latestPayslip)
                    }
                  >
                    <Download className="h-4 w-4" />
                    Download PDF
                  </Button>

                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="flex-1"
                  >
                    <Link to="/employee/payslips">
                      All Payslips
                    </Link>
                  </Button>
                </div>
              </>
            ) : (
              <EmptyState
                icon={CreditCard}
                title="No Payslip Published"
                description="Once HR publishes your monthly payroll, your payslip summary will appear here."
                className="py-6"
              />
            )}
          </CardContent>
        </Card>

        {/* Recent Notifications */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Recent Notifications</CardTitle>
              <Bell className="h-4 w-4 text-slate-400" />
            </div>

            <CardDescription>
              Real-time security and HR updates
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-3">
            {notifications.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No recent notifications.
              </p>
            ) : (
              notifications.slice(0, 4).map((notification) => (
                <div
                  key={notification.id}
                  className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs"
                >
                  <p className="font-semibold text-slate-900">
                    {notification.title}
                  </p>

                  <p className="mt-0.5 line-clamp-2 text-slate-600">
                    {notification.message}
                  </p>

                  <p className="mt-1 text-[10px] text-slate-400">
                    {formatDateTime(
                      notification.created_at,
                      timezone
                    )}
                  </p>
                </div>
              ))
            )}

            <Button
              asChild
              variant="outline"
              size="sm"
              className="w-full"
            >
              <Link to="/notifications">
                Open Notification Center
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Recent Leave Applications */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Recent Leave Applications</CardTitle>

            <CardDescription>
              Live status synced with HR approvals
            </CardDescription>
          </div>

          <Button asChild variant="outline" size="sm">
            <Link to="/employee/leaves">View All</Link>
          </Button>
        </CardHeader>

        <CardContent>
          {leaves.length === 0 ? (
            <EmptyState
              icon={CalendarPlus}
              title="No Leave Requests Yet"
              description="Need time off? Submit a leave request and track HR review in real time."
              action={
                <Button asChild variant="primary" size="sm">
                  <Link to="/employee/apply-leave">
                    Apply for Leave
                  </Link>
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="pb-3 pr-4">
                      Application ID
                    </th>
                    <th className="pb-3 pr-4">Leave Type</th>
                    <th className="pb-3 pr-4">Dates</th>
                    <th className="pb-3 pr-4">Days</th>
                    <th className="pb-3 pr-4">Status</th>
                    <th className="pb-3">HR Remarks</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {leaves.slice(0, 5).map((application) => (
                    <tr
                      key={application.id}
                      className="hover:bg-slate-50/60"
                    >
                      <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-800">
                        {application.application_code}
                      </td>

                      <td className="py-3 pr-4">
                        <LeaveTypeBadge
                          type={application.leave_type}
                        />
                      </td>

                      <td className="py-3 pr-4 text-slate-700">
                        {formatDate(application.start_date)} –{' '}
                        {formatDate(application.end_date)}
                      </td>

                      <td className="py-3 pr-4 font-medium text-slate-900">
                        {application.total_days}
                      </td>

                      <td className="py-3 pr-4">
                        <LeaveStatusBadge
                          status={application.status}
                        />
                      </td>

                      <td className="max-w-xs truncate py-3 text-xs text-slate-500">
                        {application.hr_remarks || '—'}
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
