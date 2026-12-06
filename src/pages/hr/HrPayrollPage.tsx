import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, Download, FileSpreadsheet, Info, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { employeeService } from '@/services/employeeService';
import { payrollService } from '@/services/payrollService';
import type { Employee, PayrollRecord, PayslipRecord } from '@/types/hrms';
import { formatCurrency, getMonthLabel, MONTH_NAMES } from '@/utils/formatters';
import { calculateSalaryBreakdown } from '@/utils/leaveCalculations';
import { downloadPayslipPdf } from '@/utils/pdfPayslip';
import { EmptyState } from '@/components/common/EmptyState';
import { StatCard } from '@/components/common/StatCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

export function HrPayrollPage() {
  const { companySettings } = useAuth();
  const now = new Date();
  const currency = companySettings?.currency_symbol || '$';

  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);
  const [payslips, setPayslips] = useState<PayslipRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Generate / Edit Payroll modal
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [basic, setBasic] = useState(0);
  const [hra, setHra] = useState(0);
  const [allowances, setAllowances] = useState(0);
  const [deductions, setDeductions] = useState(0);
  const [workingDays, setWorkingDays] = useState(22);
  const [notes, setNotes] = useState('');
  const [generating, setGenerating] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [emps, pr, ps] = await Promise.all([
        employeeService.listEmployees(),
        payrollService.listAllPayroll(month, year),
        payrollService.listAllPayslips(month, year),
      ]);
      setEmployees(emps);
      setPayrolls(pr);
      setPayslips(ps);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load payroll data');
    } finally {
      setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totals = useMemo(() => {
    return {
      gross: payrolls.reduce((s, p) => s + Number(p.gross_salary), 0),
      lop: payrolls.reduce((s, p) => s + Number(p.lop_amount), 0),
      net: payrolls.reduce((s, p) => s + Number(p.net_salary), 0),
      count: payrolls.length,
    };
  }, [payrolls]);

  const openPayrollModal = (emp?: Employee) => {
    const target = emp || employees[0];
    if (!target) {
      toast.error('Add employees first before generating payroll');
      return;
    }
    setSelectedEmpId(target.id);
    setBasic(Number(target.base_salary));
    setHra(Number(target.hra));
    setAllowances(Number(target.allowances));
    setDeductions(Number(target.default_deductions));
    setWorkingDays(companySettings?.default_payroll_working_days ?? 22);
    setNotes('');
    setModalOpen(true);
  };

  const handleEmployeeChange = (empId: string) => {
    setSelectedEmpId(empId);
    const emp = employees.find((e) => e.id === empId);
    if (emp) {
      setBasic(Number(emp.base_salary));
      setHra(Number(emp.hra));
      setAllowances(Number(emp.allowances));
      setDeductions(Number(emp.default_deductions));
    }
  };

  const previewCalc = calculateSalaryBreakdown({
    basicSalary: basic,
    hra,
    allowances,
    deductions,
    workingDays,
    unpaidLeaveDays: 0,
  });

  const handleGenerateSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmpId) return;
    setGenerating(true);
    try {
      await payrollService.generateEmployeePayroll({
        employeeId: selectedEmpId,
        month,
        year,
        basicSalary: basic,
        hra,
        allowances,
        deductions,
        workingDays,
        notes: notes.trim() || undefined,
      });
      toast.success('Payroll & PDF payslip generated and published');
      setModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payroll generation failed');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateAllActive = async () => {
    const active = employees.filter(
      (e) => e.employment_status === 'active' || e.employment_status === 'probation'
    );
    if (active.length === 0) {
      toast.error('No active employees found');
      return;
    }

    setBulkRunning(true);
    let successCount = 0;
    try {
      for (const emp of active) {
        await payrollService.generateEmployeePayroll({
          employeeId: emp.id,
          month,
          year,
        });
        successCount += 1;
      }
      toast.success(`Generated payroll & payslips for ${successCount} active employee(s)`);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk payroll run encountered an error');
    } finally {
      setBulkRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Payroll &amp; Payslips
          </h1>
          <p className="text-sm text-slate-500">
            Configure salary components, auto-deduct approved unpaid leave (LOP), and publish PDF payslips.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => openPayrollModal()}>
            <Plus className="h-4 w-4" />
            Run Individual Payroll
          </Button>
          <Button variant="primary" onClick={handleGenerateAllActive} disabled={bulkRunning}>
            <Calculator className="h-4 w-4" />
            {bulkRunning ? 'Generating...' : `Generate All Active (${getMonthLabel(month, year)})`}
          </Button>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-900" />
        <span>
          <strong>Configurable Payroll Notice:</strong> Gross = Basic + HRA + Allowances. Net = Gross − Deductions − Loss of Pay (calculated from approved Unpaid Leave). Statutory tax/PF/ESI deductions must be validated separately for your jurisdiction.
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Payslips Generated"
          value={totals.count}
          subtitle={getMonthLabel(month, year)}
          icon={FileSpreadsheet}
          tone="navy"
        />
        <StatCard
          title="Total Gross"
          value={formatCurrency(totals.gross, currency)}
          icon={FileSpreadsheet}
          tone="slate"
        />
        <StatCard
          title="Total LOP Deducted"
          value={formatCurrency(totals.lop, currency)}
          icon={FileSpreadsheet}
          tone="amber"
        />
        <StatCard
          title="Total Net Payable"
          value={formatCurrency(totals.net, currency)}
          icon={FileSpreadsheet}
          tone="emerald"
        />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Payroll Ledger — {getMonthLabel(month, year)}</CardTitle>
            <CardDescription>Click PDF to download any published employee payslip</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="w-36"
            >
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx + 1}>
                  {m}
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
            <div className="p-8 text-center text-sm text-slate-500">Loading payroll...</div>
          ) : payrolls.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={FileSpreadsheet}
                title={`No Payroll Generated for ${getMonthLabel(month, year)}`}
                description="Use 'Generate All Active' or 'Run Individual Payroll' to calculate salaries and publish payslips."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Basic</th>
                    <th className="px-4 py-3">HRA + Allow.</th>
                    <th className="px-4 py-3">Gross</th>
                    <th className="px-4 py-3">Deductions</th>
                    <th className="px-4 py-3">Unpaid LOP</th>
                    <th className="px-4 py-3">Net Salary</th>
                    <th className="px-4 py-3 text-right">Payslip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payrolls.map((pr) => {
                    const ps = payslips.find((p) => p.payroll_id === pr.id);
                    return (
                      <tr key={pr.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">
                            {pr.employee?.full_name || 'Employee'}
                          </p>
                          <p className="font-mono text-xs text-slate-500">
                            {pr.employee?.employee_code}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {formatCurrency(pr.basic_salary, currency)}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {formatCurrency(Number(pr.hra) + Number(pr.allowances), currency)}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {formatCurrency(pr.gross_salary, currency)}
                        </td>
                        <td className="px-4 py-3 text-rose-700">
                          - {formatCurrency(pr.deductions, currency)}
                        </td>
                        <td className="px-4 py-3 text-amber-800">
                          - {formatCurrency(pr.lop_amount, currency)}{' '}
                          <span className="text-xs text-slate-400">({pr.unpaid_leave_days}d)</span>
                        </td>
                        <td className="px-4 py-3 font-bold text-slate-900">
                          {formatCurrency(pr.net_salary, currency)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {ps ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => downloadPayslipPdf(ps)}
                            >
                              <Download className="h-3.5 w-3.5" />
                              PDF
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">Draft</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Calculate &amp; Publish Payroll ({getMonthLabel(month, year)})</DialogTitle>
            <DialogDescription>
              Approved unpaid leave days for this month are automatically deducted as LOP on the server.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleGenerateSingle} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Employee</Label>
              <Select
                value={selectedEmpId}
                onChange={(e) => handleEmployeeChange(e.target.value)}
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name} ({emp.employee_code})
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Basic Salary</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={basic}
                  onChange={(e) => setBasic(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>HRA</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={hra}
                  onChange={(e) => setHra(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Allowances</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={allowances}
                  onChange={(e) => setAllowances(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Standard Deductions</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={deductions}
                  onChange={(e) => setDeductions(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Payroll Working Days</Label>
                <Input
                  type="number"
                  min={1}
                  max={31}
                  value={workingDays}
                  onChange={(e) => setWorkingDays(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Notes (Optional)</Label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 text-xs space-y-1">
              <div className="flex justify-between">
                <span>Calculated Gross:</span>
                <strong>{formatCurrency(previewCalc.grossSalary, currency)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Est. Net (before server LOP):</span>
                <strong>{formatCurrency(previewCalc.netSalary, currency)}</strong>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={generating}>
                {generating ? 'Publishing...' : 'Publish Payslip'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
