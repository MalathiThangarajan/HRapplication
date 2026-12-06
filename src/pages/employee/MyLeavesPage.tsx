import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck2, CalendarPlus, Eye, Paperclip, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { leaveService } from '@/services/leaveService';
import type { LeaveApplication, LeaveBalance, LeaveStatus } from '@/types/hrms';
import { formatDate, formatDateTime } from '@/utils/formatters';
import { getAvailableBalance } from '@/utils/leaveCalculations';
import { LeaveStatusBadge, LeaveTypeBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { DataTablePagination } from '@/components/common/DataTablePagination';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const PAGE_SIZE = 10;

export function MyLeavesPage() {
  const { employee, companySettings } = useAuth();
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<LeaveApplication[]>([]);
  const [balance, setBalance] = useState<LeaveBalance | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<LeaveStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [selectedApp, setSelectedApp] = useState<LeaveApplication | null>(null);
  const [openingAttachment, setOpeningAttachment] = useState(false);

  const loadLeaves = useCallback(async () => {
    if (!employee) {
      setLoading(false);
      return;
    }
    try {
      const [apps, bal] = await Promise.all([
        leaveService.listMyLeaveApplications(employee.id),
        leaveService.getMyLeaveBalance(employee.id, new Date().getFullYear()),
      ]);
      setApplications(apps);
      setBalance(bal);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load leave history');
    } finally {
      setLoading(false);
    }
  }, [employee]);

  useEffect(() => {
    loadLeaves();
  }, [loadLeaves]);

  // Realtime subscription so employee sees HR approval/rejection immediately
  useEffect(() => {
    if (!employee || !supabase) return;

    const channel = supabase
      .channel(`my-leaves-${employee.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'leave_applications',
          filter: `employee_id=eq.${employee.id}`,
        },
        (payload) => {
          loadLeaves();
          if (payload.eventType === 'UPDATE') {
            const updated = payload.new as LeaveApplication;
            if (updated.status === 'APPROVED') {
              toast.success(`Leave ${updated.application_code} Approved!`);
            } else if (updated.status === 'REJECTED') {
              toast.error(`Leave ${updated.application_code} Rejected`);
            }
          }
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
        () => loadLeaves()
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [employee, loadLeaves]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.application_code.toLowerCase().includes(q) ||
        a.leave_type.toLowerCase().includes(q) ||
        a.reason.toLowerCase().includes(q)
      );
    });
  }, [applications, search, statusFilter]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const handleOpenAttachment = async (path: string) => {
    setOpeningAttachment(true);
    try {
      const url = await leaveService.getAttachmentSignedUrl(path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to open attachment');
    } finally {
      setOpeningAttachment(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            My Leave Applications
          </h1>
          <p className="text-sm text-slate-500">
            Track real-time approval status, HR remarks, and updated leave balances.
          </p>
        </div>
        <Button asChild variant="primary">
          <Link to="/employee/apply-leave">
            <CalendarPlus className="h-4 w-4" />
            Apply for Leave
          </Link>
        </Button>
      </div>

      {/* Live Balances Strip */}
      <div className="grid gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-slate-400">Casual Available</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {getAvailableBalance(balance, 'casual')} days
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-slate-400">Sick Available</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {getAvailableBalance(balance, 'sick')} days
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-slate-400">Earned Available</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {getAvailableBalance(balance, 'earned')} days
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-slate-400">Unpaid Used (YTD)</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {balance?.unpaid_used ?? 0} days
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">Application History</CardTitle>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search ID, type, reason..."
                  className="pl-9"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <Select
                className="w-full sm:w-40"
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
                title="No Leave Applications Found"
                description="No requests match your current filter criteria."
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-y border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-3">App ID</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Start Date</th>
                      <th className="px-4 py-3">End Date</th>
                      <th className="px-4 py-3">Days</th>
                      <th className="px-4 py-3">Applied On</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">HR Remarks</th>
                      <th className="px-4 py-3 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paged.map((app) => (
                      <tr key={app.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {app.application_code}
                        </td>
                        <td className="px-4 py-3">
                          <LeaveTypeBadge type={app.leave_type} />
                        </td>
                        <td className="px-4 py-3 text-slate-700">{formatDate(app.start_date)}</td>
                        <td className="px-4 py-3 text-slate-700">{formatDate(app.end_date)}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {app.total_days}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {formatDate(app.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <LeaveStatusBadge status={app.status} />
                        </td>
                        <td className="px-4 py-3 max-w-[200px] truncate text-xs text-slate-600">
                          {app.hr_remarks || '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedApp(app)}
                          >
                            <Eye className="h-4 w-4" />
                            View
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

      <Dialog open={Boolean(selectedApp)} onOpenChange={(o) => !o && setSelectedApp(null)}>
        <DialogContent>
          {selectedApp && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <DialogTitle className="font-mono">{selectedApp.application_code}</DialogTitle>
                  <LeaveStatusBadge status={selectedApp.status} />
                </div>
                <DialogDescription>
                  Submitted {formatDateTime(selectedApp.created_at, companySettings?.timezone)}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div>
                    <p className="text-xs text-slate-400">Leave Type</p>
                    <p className="mt-1 font-semibold capitalize text-slate-900">
                      {selectedApp.leave_type} Leave
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Duration</p>
                    <p className="mt-1 font-semibold text-slate-900">
                      {selectedApp.total_days} working day(s)
                      {selectedApp.is_half_day ? ' (Half Day)' : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">From</p>
                    <p className="mt-1 font-medium text-slate-900">
                      {formatDate(selectedApp.start_date)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">To</p>
                    <p className="mt-1 font-medium text-slate-900">
                      {formatDate(selectedApp.end_date)}
                    </p>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Reason
                  </p>
                  <p className="mt-1 rounded-lg border border-slate-200 p-3 text-slate-700">
                    {selectedApp.reason}
                  </p>
                </div>

                {selectedApp.hr_remarks && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      HR Remarks
                    </p>
                    <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-800">
                      {selectedApp.hr_remarks}
                    </p>
                  </div>
                )}

                {selectedApp.attachment_path && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={openingAttachment}
                    onClick={() => handleOpenAttachment(selectedApp.attachment_path!)}
                  >
                    <Paperclip className="h-4 w-4" />
                    {openingAttachment ? 'Opening...' : 'View Supporting Attachment'}
                  </Button>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
