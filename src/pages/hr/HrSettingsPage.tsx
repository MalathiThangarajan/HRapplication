import { useCallback, useEffect, useState } from 'react';
import { Building2, CalendarDays, Plus, Shield, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { employeeService } from '@/services/employeeService';
import type { AuditLogItem, CompanySettings, HolidayItem, LeavePolicy } from '@/types/hrms';
import { formatDateTime } from '@/utils/formatters';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

const WEEKDAYS = [
  { label: 'Sun', value: 0 },
  { label: 'Mon', value: 1 },
  { label: 'Tue', value: 2 },
  { label: 'Wed', value: 3 },
  { label: 'Thu', value: 4 },
  { label: 'Fri', value: 5 },
  { label: 'Sat', value: 6 },
];

export function HrSettingsPage() {
  const { refreshUserContext } = useAuth();
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [policies, setPolicies] = useState<LeavePolicy[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayName, setNewHolidayName] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [cfg, pol, logs] = await Promise.all([
        employeeService.getCompanySettings(),
        employeeService.listLeavePolicies(),
        employeeService.listAuditLogs(30),
      ]);
      setSettings(cfg);
      setPolicies(pol);
      setAuditLogs(logs);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load settings');
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const toggleWeekend = (day: number) => {
    if (!settings) return;
    const exists = settings.weekend_days.includes(day);
    const next = exists
      ? settings.weekend_days.filter((d) => d !== day)
      : [...settings.weekend_days, day].sort();
    setSettings({ ...settings, weekend_days: next });
  };

  const addHoliday = () => {
    if (!settings || !newHolidayDate || !newHolidayName.trim()) {
      toast.error('Enter holiday date and name');
      return;
    }
    const holidays: HolidayItem[] = [
      ...(settings.holidays || []),
      { date: newHolidayDate, name: newHolidayName.trim() },
    ].sort((a, b) => a.date.localeCompare(b.date));
    setSettings({ ...settings, holidays });
    setNewHolidayDate('');
    setNewHolidayName('');
  };

  const removeHoliday = (date: string) => {
    if (!settings) return;
    setSettings({
      ...settings,
      holidays: (settings.holidays || []).filter((h) => h.date !== date),
    });
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      await employeeService.updateCompanySettings({
        company_name: settings.company_name,
        company_email: settings.company_email,
        timezone: settings.timezone,
        full_day_hours: Number(settings.full_day_hours),
        half_day_hours: Number(settings.half_day_hours),
        weekend_days: settings.weekend_days,
        holidays: settings.holidays,
        allow_past_leave_days: Number(settings.allow_past_leave_days),
        allow_half_day_leave: settings.allow_half_day_leave,
        default_payroll_working_days: Number(settings.default_payroll_working_days),
        currency_symbol: settings.currency_symbol,
      });
      await refreshUserContext();
      toast.success('Company settings & holiday calendar saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSavePolicy = async (policy: LeavePolicy) => {
    try {
      await employeeService.updateLeavePolicy(policy.id, {
        annual_quota: Number(policy.annual_quota),
        allow_half_day: policy.allow_half_day,
        max_consecutive_days: Number(policy.max_consecutive_days),
      });
      toast.success(`Updated ${policy.display_name} policy`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update policy');
    }
  };

  if (!settings) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading settings...</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Company Configuration &amp; Leave Policies
        </h1>
        <p className="text-sm text-slate-500">
          Configure work schedules, weekends, public holidays, leave quotas, and review audit logs.
        </p>
      </div>

      {/* Company Settings & Calendar */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-blue-900" />
            Organization, Attendance &amp; Holiday Rules
          </CardTitle>
          <CardDescription>
            Changes here automatically govern leave working-day calculations and attendance thresholds.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveCompany} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Company Name</Label>
                <Input
                  value={settings.company_name}
                  onChange={(e) => setSettings({ ...settings, company_name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>HR Notification Email</Label>
                <Input
                  value={settings.company_email || ''}
                  onChange={(e) => setSettings({ ...settings, company_email: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Timezone (IANA)</Label>
                <Input
                  value={settings.timezone}
                  onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                  placeholder="Asia/Kolkata"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Currency Symbol</Label>
                <Input
                  value={settings.currency_symbol}
                  onChange={(e) => setSettings({ ...settings, currency_symbol: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Full Day Hours</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={settings.full_day_hours}
                  onChange={(e) =>
                    setSettings({ ...settings, full_day_hours: Number(e.target.value) })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Half Day Hours</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={settings.half_day_hours}
                  onChange={(e) =>
                    setSettings({ ...settings, half_day_hours: Number(e.target.value) })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Past Leave Window (Days)</Label>
                <Input
                  type="number"
                  min={0}
                  value={settings.allow_past_leave_days}
                  onChange={(e) =>
                    setSettings({ ...settings, allow_past_leave_days: Number(e.target.value) })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Payroll Working Days/Month</Label>
                <Input
                  type="number"
                  min={1}
                  max={31}
                  value={settings.default_payroll_working_days}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      default_payroll_working_days: Number(e.target.value),
                    })
                  }
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Configured Weekend Days</Label>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((wd) => {
                  const active = settings.weekend_days.includes(wd.value);
                  return (
                    <button
                      key={wd.value}
                      type="button"
                      onClick={() => toggleWeekend(wd.value)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'border-blue-900 bg-blue-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {wd.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <Label>Company Public Holidays</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  type="date"
                  className="w-44"
                  value={newHolidayDate}
                  onChange={(e) => setNewHolidayDate(e.target.value)}
                />
                <Input
                  placeholder="Holiday Name (e.g., Independence Day)"
                  className="flex-1 min-w-[200px]"
                  value={newHolidayName}
                  onChange={(e) => setNewHolidayName(e.target.value)}
                />
                <Button type="button" variant="outline" onClick={addHoliday}>
                  <Plus className="h-4 w-4" />
                  Add Holiday
                </Button>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {(settings.holidays || []).map((h) => (
                  <div
                    key={h.date}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs"
                  >
                    <span className="font-mono font-semibold text-slate-800">{h.date}</span>
                    <span className="text-slate-600">{h.name}</span>
                    <button
                      type="button"
                      onClick={() => removeHoliday(h.date)}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" disabled={savingSettings}>
                {savingSettings ? 'Saving...' : 'Save Company Settings'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Leave Policies */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-blue-900" />
            Configurable Leave Quotas &amp; Policies
          </CardTitle>
          <CardDescription>
            Customize annual quotas for new leave balance cycles and consecutive limits.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {policies.map((pol) => (
              <div key={pol.id} className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-slate-900">{pol.display_name}</h4>
                  <Badge variant={pol.is_paid ? 'navy' : 'secondary'}>
                    {pol.is_paid ? 'Paid' : 'Unpaid'}
                  </Badge>
                </div>
                <div className="space-y-1">
                  <Label>Annual Quota (Days)</Label>
                  <Input
                    type="number"
                    min={0}
                    step="0.5"
                    value={pol.annual_quota}
                    onChange={(e) =>
                      setPolicies((prev) =>
                        prev.map((p) =>
                          p.id === pol.id ? { ...p, annual_quota: Number(e.target.value) } : p
                        )
                      )
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max Consecutive Days</Label>
                  <Input
                    type="number"
                    min={1}
                    value={pol.max_consecutive_days}
                    onChange={(e) =>
                      setPolicies((prev) =>
                        prev.map((p) =>
                          p.id === pol.id
                            ? { ...p, max_consecutive_days: Number(e.target.value) }
                            : p
                        )
                      )
                    }
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => handleSavePolicy(pol)}
                >
                  Save Policy
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Security Audit Logs */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-blue-900" />
            Recent Security &amp; HR Audit Logs
          </CardTitle>
          <CardDescription>Immutable trail of approvals, payroll runs, and role changes</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50/70 font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                      {formatDateTime(log.created_at, settings.timezone)}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant="secondary">{log.action}</Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">{log.entity_type}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 max-w-md truncate">
                      {JSON.stringify(log.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
