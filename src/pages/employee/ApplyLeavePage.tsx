import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, CalendarPlus, CheckCircle2, FileUp, Info } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { employeeService } from '@/services/employeeService';
import { leaveService } from '@/services/leaveService';
import type { LeaveApplication, LeaveBalance, LeavePolicy, LeaveType } from '@/types/hrms';
import { calculateWorkingLeaveDays, getAvailableBalance } from '@/utils/leaveCalculations';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';

const leaveSchema = z
  .object({
    leave_type: z.enum(['casual', 'sick', 'earned', 'unpaid']),
    start_date: z.string().min(1, 'Start date is required'),
    end_date: z.string().min(1, 'End date is required'),
    is_half_day: z.boolean().optional(),
    half_day_session: z.enum(['first_half', 'second_half']).optional(),
    reason: z.string().trim().min(5, 'Please provide a clear reason (at least 5 characters)'),
  })
  .refine((v) => v.start_date <= v.end_date, {
    message: 'Start date cannot be after end date',
    path: ['end_date'],
  })
  .refine((v) => !v.is_half_day || v.start_date === v.end_date, {
    message: 'Half-day leave requires the same start and end date',
    path: ['end_date'],
  });

type LeaveFormValues = z.infer<typeof leaveSchema>;

export function ApplyLeavePage() {
  const navigate = useNavigate();
  const { user, employee, companySettings } = useAuth();

  const [balance, setBalance] = useState<LeaveBalance | null>(null);
  const [policies, setPolicies] = useState<LeavePolicy[]>([]);
  const [existingLeaves, setExistingLeaves] = useState<LeaveApplication[]>([]);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const todayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: companySettings?.timezone || 'UTC',
  }).format(new Date());

  const {
    register,
    watch,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LeaveFormValues>({
    resolver: zodResolver(leaveSchema),
    defaultValues: {
      leave_type: 'casual',
      start_date: todayIso,
      end_date: todayIso,
      is_half_day: false,
      half_day_session: 'first_half',
      reason: '',
    },
  });

  const watchedType = watch('leave_type') as LeaveType;
  const watchedStart = watch('start_date');
  const watchedEnd = watch('end_date');
  const watchedHalfDay = Boolean(watch('is_half_day'));

  useEffect(() => {
    if (!employee) return;
    Promise.all([
      leaveService.getMyLeaveBalance(employee.id, new Date().getFullYear()),
      employeeService.listLeavePolicies(),
      leaveService.listMyLeaveApplications(employee.id),
    ])
      .then(([bal, pol, apps]) => {
        setBalance(bal);
        setPolicies(pol);
        setExistingLeaves(apps);
      })
      .catch(() => undefined);
  }, [employee]);

  useEffect(() => {
    if (watchedHalfDay && watchedStart) {
      setValue('end_date', watchedStart);
    }
  }, [watchedHalfDay, watchedStart, setValue]);

  const activePolicy = policies.find((p) => p.leave_type === watchedType);
  const halfDayEnabled =
    Boolean(companySettings?.allow_half_day_leave ?? true) &&
    Boolean(activePolicy?.allow_half_day ?? true);

  const calculatedDays = useMemo(() => {
    return calculateWorkingLeaveDays({
      startDate: watchedStart,
      endDate: watchedEnd,
      isHalfDay: watchedHalfDay,
      weekendDays: companySettings?.weekend_days ?? [0, 6],
      holidays: companySettings?.holidays ?? [],
    });
  }, [watchedStart, watchedEnd, watchedHalfDay, companySettings]);

  const availableBalance = getAvailableBalance(balance, watchedType);
  const insufficientBalance =
    watchedType !== 'unpaid' && calculatedDays > availableBalance;

  const hasOverlap = useMemo(() => {
    if (!watchedStart || !watchedEnd || watchedStart > watchedEnd) return false;
    return existingLeaves.some(
      (l) =>
        (l.status === 'PENDING' || l.status === 'APPROVED') &&
        l.start_date <= watchedEnd &&
        l.end_date >= watchedStart
    );
  }, [existingLeaves, watchedStart, watchedEnd]);

  const pastDateViolation = useMemo(() => {
    if (!watchedStart) return false;
    const maxPast = companySettings?.allow_past_leave_days ?? 7;
    const minAllowed = new Date(`${todayIso}T00:00:00Z`);
    minAllowed.setUTCDate(minAllowed.getUTCDate() - maxPast);
    return new Date(`${watchedStart}T00:00:00Z`) < minAllowed;
  }, [watchedStart, todayIso, companySettings]);

  const onSubmit = async (values: LeaveFormValues) => {
    if (!user || !employee) {
      toast.error('Employee profile is required before applying for leave');
      return;
    }
    if (calculatedDays <= 0) {
      toast.error('Selected date range has 0 working days (weekends/holidays excluded)');
      return;
    }
    if (pastDateViolation) {
      toast.error(
        `Start date violates company past-date policy (max ${companySettings?.allow_past_leave_days ?? 7} days in past)`
      );
      return;
    }
    if (hasOverlap) {
      toast.error('This date range overlaps with an existing pending or approved leave');
      return;
    }
    if (insufficientBalance) {
      toast.error(`Insufficient ${values.leave_type} leave balance`);
      return;
    }

    setSubmitting(true);
    try {
      const created = await leaveService.submitLeaveApplication(user.id, {
        leave_type: values.leave_type,
        start_date: values.start_date,
        end_date: values.end_date,
        is_half_day: Boolean(values.is_half_day),
        half_day_session: values.is_half_day ? values.half_day_session : null,
        reason: values.reason,
        attachmentFile: attachment,
      });

      toast.success(`Leave application ${created.application_code} submitted`, {
        description: 'Status set to PENDING. HR has been notified.',
      });
      navigate('/employee/leaves');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit leave application');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Apply for Leave</h1>
        <p className="text-sm text-slate-500">
          Submit a time-off request. Working days automatically exclude configured weekends and company holidays.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Form Column */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarPlus className="h-5 w-5 text-blue-900" />
              Leave Request Form
            </CardTitle>
            <CardDescription>All fields marked below are validated against company policy</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
              {/* Auto-populated Employee Details */}
              <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 sm:grid-cols-3">
                <div>
                  <Label>Employee Name</Label>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {employee?.full_name || '—'}
                  </p>
                </div>
                <div>
                  <Label>Employee ID</Label>
                  <p className="mt-1 font-mono text-sm font-semibold text-slate-900">
                    {employee?.employee_code || '—'}
                  </p>
                </div>
                <div>
                  <Label>Department</Label>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {employee?.department?.name || 'General'}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="leave_type">Leave Type</Label>
                  <Select id="leave_type" {...register('leave_type')}>
                    <option value="casual">Casual Leave</option>
                    <option value="sick">Sick Leave</option>
                    <option value="earned">Earned Leave</option>
                    <option value="unpaid">Unpaid Leave (LOP)</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Calculated Leave Days</Label>
                  <div className="flex h-9 items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3">
                    <span className="text-sm font-bold text-slate-900">
                      {calculatedDays} working day(s)
                    </span>
                    <Badge variant={calculatedDays > 0 ? 'navy' : 'secondary'}>
                      Excl. weekends/holidays
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="start_date">Start Date</Label>
                  <Input id="start_date" type="date" {...register('start_date')} />
                  {errors.start_date && (
                    <p className="text-xs text-rose-600">{errors.start_date.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="end_date">End Date</Label>
                  <Input
                    id="end_date"
                    type="date"
                    disabled={watchedHalfDay}
                    {...register('end_date')}
                  />
                  {errors.end_date && (
                    <p className="text-xs text-rose-600">{errors.end_date.message}</p>
                  )}
                </div>
              </div>

              {halfDayEnabled && (
                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 px-4 py-3">
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 text-blue-900"
                      {...register('is_half_day')}
                    />
                    Apply as Half-Day Leave (0.5 day)
                  </label>
                  {watchedHalfDay && (
                    <Select className="w-44" {...register('half_day_session')}>
                      <option value="first_half">First Half (Morning)</option>
                      <option value="second_half">Second Half (Afternoon)</option>
                    </Select>
                  )}
                </div>
              )}

              {/* Policy & Validation Alerts */}
              {(pastDateViolation || hasOverlap || insufficientBalance) && (
                <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                  {pastDateViolation && (
                    <div className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>
                        Past-date limit exceeded: company policy allows at most{' '}
                        {companySettings?.allow_past_leave_days ?? 7} day(s) in the past.
                      </span>
                    </div>
                  )}
                  {hasOverlap && (
                    <div className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>
                        Overlapping dates detected with another pending or approved leave request.
                      </span>
                    </div>
                  )}
                  {insufficientBalance && (
                    <div className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>
                        Insufficient {watchedType} leave balance. Available: {availableBalance} day(s), Requested: {calculatedDays} day(s).
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="reason">Reason for Leave</Label>
                <Textarea
                  id="reason"
                  placeholder="Provide a brief explanation for your leave request..."
                  {...register('reason')}
                />
                {errors.reason && <p className="text-xs text-rose-600">{errors.reason.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="attachment">Supporting Document (Optional — PDF/PNG/JPG, max 5MB)</Label>
                <label
                  htmlFor="attachment"
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-3 text-sm text-slate-600 hover:bg-slate-100/70"
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <FileUp className="h-4 w-4 text-blue-900 shrink-0" />
                    <span className="truncate">
                      {attachment ? attachment.name : 'Click to attach medical note or supporting file'}
                    </span>
                  </div>
                  {attachment && (
                    <span className="text-xs font-medium text-emerald-700">Ready</span>
                  )}
                  <input
                    id="attachment"
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      if (file && file.size > 5 * 1024 * 1024) {
                        toast.error('File must be smaller than 5MB');
                        return;
                      }
                      setAttachment(file);
                    }}
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate('/employee/leaves')}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={
                    submitting ||
                    calculatedDays <= 0 ||
                    pastDateViolation ||
                    hasOverlap ||
                    insufficientBalance
                  }
                >
                  {submitting ? 'Submitting Request...' : 'Submit Leave Application'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Right Sidebar: Live Balances & Policy Summary */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Your {new Date().getFullYear()} Leave Balances</CardTitle>
              <CardDescription>Balances deduct only after HR approval</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {[
                {
                  type: 'casual' as LeaveType,
                  label: 'Casual Leave',
                  avail: getAvailableBalance(balance, 'casual'),
                  total: balance?.casual_total ?? 12,
                },
                {
                  type: 'sick' as LeaveType,
                  label: 'Sick Leave',
                  avail: getAvailableBalance(balance, 'sick'),
                  total: balance?.sick_total ?? 12,
                },
                {
                  type: 'earned' as LeaveType,
                  label: 'Earned Leave',
                  avail: getAvailableBalance(balance, 'earned'),
                  total: balance?.earned_total ?? 15,
                },
              ].map((item) => (
                <div
                  key={item.type}
                  className={`flex items-center justify-between rounded-xl border p-3 ${
                    watchedType === item.type
                      ? 'border-blue-300 bg-blue-50/50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div>
                    <p className="font-semibold text-slate-900">{item.label}</p>
                    <p className="text-xs text-slate-500">Annual quota: {item.total} days</p>
                  </div>
                  <span className="text-lg font-bold text-blue-900">{item.avail}d</span>
                </div>
              ))}

              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div>
                  <p className="font-semibold text-slate-900">Unpaid Leave Used</p>
                  <p className="text-xs text-slate-500">Impacts payroll LOP</p>
                </div>
                <span className="text-base font-bold text-slate-700">
                  {balance?.unpaid_used ?? 0}d
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Info className="h-4 w-4 text-blue-900" />
                Submission Workflow
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Saved immediately with unique Application ID</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Initial status is PENDING (balance unchanged)</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>HR receives instant in-app &amp; email notification</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Status updates live in My Leaves upon HR review</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
