import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Eye,
  Paperclip,
  Search,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { employeeService } from '@/services/employeeService';
import { leaveService } from '@/services/leaveService';
import type {
  Department,
  LeaveApplication,
  LeaveBalance,
  LeaveStatus,
  LeaveType,
} from '@/types/hrms';
import { formatDate, formatDateTime } from '@/utils/formatters';
import { getAvailableBalance } from '@/utils/leaveCalculations';
import { StatCard } from '@/components/common/StatCard';
import { LeaveStatusBadge, LeaveTypeBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { DataTablePagination } from '@/components/common/DataTablePagination';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const PAGE_SIZE = 10;

export function HrLeaveApprovalsPage() {
  const { companySettings } = useAuth();
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<LeaveApplication[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<LeaveType | 'ALL'>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<LeaveStatus | 'ALL'>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(1);

  // Detail & Review modal state
  const [selectedApp, setSelectedApp] = useState<LeaveApplication | null>(null);
  const [empBalance, setEmpBalance] = useState<LeaveBalance | null>(null);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [approveRemarks, setApproveRemarks] = useState('');
  const [rejectRemarks, setRejectRemarks] = useState('');
  const [reviewing, setReviewing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [apps, depts] = await Promise.all([
        leaveService.listAllLeaveApplications(),
        employeeService.listDepartments(),
      ]);
      setApplications(apps);
      setDepartments(depts);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load leave applications');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel('hr-leaves-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_applications' }, loadData)
      .subscribe();
    return () => {
      supabase?.removeChannel(channel);
    };
  }, [loadData]);

  const openDetails = async (app: LeaveApplication) => {
    setSelectedApp(app);
    setApproveRemarks('');
    setRejectRemarks('');
    const yr = new Date(app.start_date).getFullYear();
    const bal = await leaveService.getEmployeeLeaveBalance(app.employee_id, yr).catch(() => null);
    setEmpBalance(bal);
  };

  const summary = useMemo(() => {
    return {
      total: applications.length,
      pending: applications.filter((a) => a.status === 'PENDING').length,
      approved: applications.filter((a) => a.status === 'APPROVED').length,
      rejected: applications.filter((a) => a.status === 'REJECTED').length,
    };
  }, [applications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = applications.filter((a) => {
      if (typeFilter !== 'ALL' && a.leave_type !== typeFilter) return false;
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (deptFilter !== 'ALL' && a.employee?.department_id !== deptFilter) return false;
      if (dateFrom && a.end_date < dateFrom) return false;
      if (dateTo && a.start_date > dateTo) return false;
      if (!q) return true;
      return (
        a.application_code.toLowerCase().includes(q) ||
        (a.employee?.full_name || '').toLowerCase().includes(q) ||
        (a.employee?.employee_code || '').toLowerCase().includes(q)
      );
    });
    return list.sort((a, b) => {
      const diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return sortAsc ? diff : -diff;
    });
  }, [applications, search, typeFilter, statusFilter, deptFilter, dateFrom, dateTo, sortAsc]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const handleApprove = async () => {
    if (!selectedApp) return;
    setReviewing(true);
    try {
      const res = await leaveService.reviewLeaveApplication({
        applicationId: selectedApp.id,
        decision: 'APPROVED',
        remarks: approveRemarks.trim() || undefined,
      });
      toast.success(`Approved ${selectedApp.application_code}`, {
        description: res.emailSent
          ? 'Leave balance deducted once. Approval email handed to the email service (see Email Log for delivery).'
          : 'Leave balance deducted once. Employee notified in-app; the email could not be sent (see Email Log).',
      });
      setApproveConfirmOpen(false);
      setSelectedApp(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval failed');
    } finally {
      setReviewing(false);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    if (rejectRemarks.trim().length < 3) {
      toast.error('Please enter rejection remarks (at least 3 characters)');
      return;
    }

    setReviewing(true);
    try {
      const res = await leaveService.reviewLeaveApplication({
        applicationId: selectedApp.id,
        decision: 'REJECTED',
        remarks: rejectRemarks.trim(),
      });
      toast.success(`Rejected ${selectedApp.application_code}`, {
        description: res.emailSent
          ? 'No leave balance deducted. Rejection email handed to the email service (see Email Log for delivery).'
          : 'No leave balance deducted. Employee notified in-app; the email could not be sent (see Email Log).',
      });
      setRejectModalOpen(false);
      setSelectedApp(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Rejection failed');
    } finally {
      setReviewing(false);
    }
  };

  const handleOpenAttachment = async (path: string) => {
    try {
      const url = await leaveService.getAttachmentSignedUrl(path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to open attachment');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Leave Approval Dashboard
        </h1>
        <p className="text-sm text-slate-500">
          Review, approve, or reject employee leave requests with atomic balance deduction and audit logging.
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Total Applications" value={summary.total} icon={CalendarCheck2} tone="navy" />
        <StatCard title="Pending Review" value={summary.pending} icon={Clock} tone="amber" />
        <StatCard title="Approved" value={summary.approved} icon={CheckCircle2} tone="emerald" />
        <StatCard title="Rejected" value={summary.rejected} icon={XCircle} tone="rose" />
      </div>

      {/* Filters & Table */}
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <CardTitle>Leave Applications</CardTitle>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSortAsc((p) => !p)}
              className="w-fit"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              Submitted: {sortAsc ? 'Oldest First' : 'Newest First'}
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search employee name, ID, or app code..."
                className="pl-9"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as LeaveStatus | 'ALL');
                setPage(1);
              }}
            >
              <option value="ALL">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
            </Select>

            <Select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value as LeaveType | 'ALL');
                setPage(1);
              }}
            >
              <option value="ALL">All Leave Types</option>
              <option value="casual">Casual Leave</option>
              <option value="sick">Sick Leave</option>
              <option value="earned">Earned Leave</option>
              <option value="unpaid">Unpaid Leave</option>
            </Select>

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

            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                title="From date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
              />
              <Input
                type="date"
                title="To date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading applications...</div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={CalendarCheck2}
                title="No Leave Applications Match"
                description="Try clearing or adjusting your search and filter criteria."
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-y border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-3">App ID</th>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Dates</th>
                      <th className="px-4 py-3">Days</th>
                      <th className="px-4 py-3">Reason</th>
                      <th className="px-4 py-3">Submitted</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paged.map((app) => (
                      <tr
                        key={app.id}
                        className="cursor-pointer hover:bg-slate-50/80"
                        onClick={() => openDetails(app)}
                      >
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {app.application_code}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">
                            {app.employee?.full_name || 'Unknown'}
                          </p>
                          <p className="font-mono text-xs text-slate-500">
                            {app.employee?.employee_code}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {app.employee?.department?.name || 'General'}
                        </td>
                        <td className="px-4 py-3">
                          <LeaveTypeBadge type={app.leave_type} />
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                          {formatDate(app.start_date)} – {formatDate(app.end_date)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {app.total_days}
                        </td>
                        <td className="px-4 py-3 max-w-[180px] truncate text-xs text-slate-600">
                          {app.reason}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                          {formatDate(app.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <LeaveStatusBadge status={app.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetails(app);
                            }}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Review
                          </Button>
                        </td>
                      </tr>
                    ))}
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

      {/* Application Detail & Approval Modal */}
      <Dialog open={Boolean(selectedApp)} onOpenChange={(o) => !o && setSelectedApp(null)}>
        <DialogContent className="max-w-xl">
          {selectedApp && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <DialogTitle className="font-mono">{selectedApp.application_code}</DialogTitle>
                  <LeaveStatusBadge status={selectedApp.status} />
                </div>
                <DialogDescription>
                  Submitted on {formatDateTime(selectedApp.created_at, companySettings?.timezone)}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div>
                    <p className="text-xs text-slate-400">Employee</p>
                    <p className="font-semibold text-slate-900">
                      {selectedApp.employee?.full_name}
                    </p>
                    <p className="font-mono text-xs text-slate-500">
                      {selectedApp.employee?.employee_code}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Department &amp; Designation</p>
                    <p className="font-medium text-slate-900">
                      {selectedApp.employee?.department?.name || 'General'}
                    </p>
                    <p className="text-xs text-slate-500">{selectedApp.employee?.designation}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Leave Type</p>
                    <div className="mt-1">
                      <LeaveTypeBadge type={selectedApp.leave_type} />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Duration</p>
                    <p className="mt-1 font-semibold text-slate-900">
                      {formatDate(selectedApp.start_date)} to {formatDate(selectedApp.end_date)} (
                      {selectedApp.total_days} day(s))
                    </p>
                  </div>
                </div>

                {selectedApp.leave_type !== 'unpaid' && (
                  <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs">
                    <span className="font-medium text-blue-950">
                      Employee Current {selectedApp.leave_type.toUpperCase()} Balance:
                    </span>
                    <span className="font-bold text-blue-900">
                      {getAvailableBalance(empBalance, selectedApp.leave_type)} day(s) available
                    </span>
                  </div>
                )}

                <div>
                  <Label>Employee Reason</Label>
                  <p className="mt-1 rounded-lg border border-slate-200 p-3 text-slate-700">
                    {selectedApp.reason}
                  </p>
                </div>

                {selectedApp.attachment_path && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenAttachment(selectedApp.attachment_path!)}
                  >
                    <Paperclip className="h-4 w-4" />
                    View Supporting Document
                  </Button>
                )}

                {selectedApp.status !== 'PENDING' && selectedApp.hr_remarks && (
                  <div>
                    <Label>HR Decision Remarks</Label>
                    <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-800">
                      {selectedApp.hr_remarks}
                    </p>
                  </div>
                )}

                {selectedApp.status === 'PENDING' && (
                  <div className="space-y-2 border-t border-slate-200 pt-3">
                    <Label htmlFor="approve-remarks">Optional HR Remarks (for approval)</Label>
                    <Input
                      id="approve-remarks"
                      placeholder="Optional note for employee..."
                      value={approveRemarks}
                      onChange={(e) => setApproveRemarks(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {selectedApp.status === 'PENDING' && (
                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => setRejectModalOpen(true)}
                  >
                    <XCircle className="h-4 w-4" />
                    Reject
                  </Button>
                  <Button
                    type="button"
                    variant="success"
                    onClick={() => setApproveConfirmOpen(true)}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve Leave
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Approve Confirmation Dialog */}
      <ConfirmDialog
        open={approveConfirmOpen}
        onOpenChange={setApproveConfirmOpen}
        title={`Approve ${selectedApp?.application_code}?`}
        description={`This will approve ${selectedApp?.total_days} day(s) of ${selectedApp?.leave_type} leave for ${selectedApp?.employee?.full_name}, deduct the balance exactly once (unless unpaid), and notify the employee via email.`}
        confirmLabel="Confirm Approval"
        variant="success"
        loading={reviewing}
        onConfirm={handleApprove}
      />

      {/* Reject Reason Modal (Requires remarks) */}
      <Dialog open={rejectModalOpen} onOpenChange={setRejectModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject {selectedApp?.application_code}</DialogTitle>
            <DialogDescription>
              Provide clear HR remarks explaining why this request is being rejected. No leave balance will be deducted.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReject} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reject-remarks">Rejection Reason / Remarks *</Label>
              <Textarea
                id="reject-remarks"
                required
                placeholder="e.g., Critical release sprint overlap; please reschedule..."
                value={rejectRemarks}
                onChange={(e) => setRejectRemarks(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRejectModalOpen(false)}
                disabled={reviewing}
              >
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={reviewing}>
                {reviewing ? 'Rejecting...' : 'Confirm Rejection'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
