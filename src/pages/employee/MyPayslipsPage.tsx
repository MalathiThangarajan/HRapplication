import { useEffect, useState } from 'react';
import { CreditCard, Download, Eye, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { payrollService } from '@/services/payrollService';
import type { PayslipRecord } from '@/types/hrms';
import { formatCurrency, formatDate, getMonthLabel } from '@/utils/formatters';
import { calculateSalaryBreakdown } from '@/utils/leaveCalculations';
import { downloadPayslipPdf } from '@/utils/pdfPayslip';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function MyPayslipsPage() {
  const { employee, companySettings } = useAuth();
  const [payslips, setPayslips] = useState<PayslipRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPayslip, setSelectedPayslip] = useState<PayslipRecord | null>(null);

  useEffect(() => {
    if (!employee) {
      setLoading(false);
      return;
    }
    payrollService
      .listMyPayslips(employee.id)
      .then(setPayslips)
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load payslips'))
      .finally(() => setLoading(false));
  }, [employee]);

  const currency = companySettings?.currency_symbol || '$';
  const baseSummary = employee
    ? calculateSalaryBreakdown({
        basicSalary: employee.base_salary,
        hra: employee.hra,
        allowances: employee.allowances,
        deductions: employee.default_deductions,
        workingDays: companySettings?.default_payroll_working_days ?? 22,
        unpaidLeaveDays: 0,
      })
    : null;

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Salary &amp; Payslips</h1>
        <p className="text-sm text-slate-500">
          Review your configured compensation structure, download PDF payslips, or print statements.
        </p>
      </div>

      {/* Salary Structure Summary */}
      {employee && baseSummary && (
        <Card className="no-print">
          <CardHeader>
            <CardTitle>Configured Salary Structure</CardTitle>
            <CardDescription>
              Read-only compensation profile managed by HR Administration
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs font-medium text-slate-500">Basic Salary</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {formatCurrency(employee.base_salary, currency)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs font-medium text-slate-500">HRA</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {formatCurrency(employee.hra, currency)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs font-medium text-slate-500">Allowances</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {formatCurrency(employee.allowances, currency)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs font-medium text-slate-500">Standard Deductions</p>
                <p className="mt-1 text-lg font-bold text-rose-700">
                  - {formatCurrency(employee.default_deductions, currency)}
                </p>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5">
                <p className="text-xs font-medium text-blue-900">Est. Monthly Net (No LOP)</p>
                <p className="mt-1 text-lg font-bold text-blue-950">
                  {formatCurrency(baseSummary.netSalary, currency)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Published Payslips Table */}
      <Card className="no-print">
        <CardHeader>
          <CardTitle>Published Monthly Payslips</CardTitle>
          <CardDescription>Click View to preview or Print, or download a branded PDF</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading payslips...</div>
          ) : payslips.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={CreditCard}
                title="No Payslips Available"
                description="Your monthly payslips will appear here once HR processes and publishes payroll."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3">Payslip #</th>
                    <th className="px-4 py-3">Period</th>
                    <th className="px-4 py-3">Gross Salary</th>
                    <th className="px-4 py-3">Deductions + LOP</th>
                    <th className="px-4 py-3">Net Salary</th>
                    <th className="px-4 py-3">Published</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payslips.map((ps) => {
                    const snap = ps.snapshot_data;
                    const sym = snap.currency_symbol || currency;
                    return (
                      <tr key={ps.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                          {ps.payslip_number}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {getMonthLabel(ps.pay_month, ps.pay_year)}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {formatCurrency(snap.gross_salary, sym)}
                        </td>
                        <td className="px-4 py-3 text-rose-700">
                          - {formatCurrency(Number(snap.deductions) + Number(snap.lop_amount), sym)}
                        </td>
                        <td className="px-4 py-3 font-bold text-slate-900">
                          {formatCurrency(snap.net_salary, sym)}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {formatDate(ps.published_at)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedPayslip(ps)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              View
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => downloadPayslipPdf(ps)}
                            >
                              <Download className="h-3.5 w-3.5" />
                              PDF
                            </Button>
                          </div>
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

      {/* Payslip Preview & Print Modal */}
      <Dialog
        open={Boolean(selectedPayslip)}
        onOpenChange={(o) => !o && setSelectedPayslip(null)}
      >
        <DialogContent className="max-w-2xl print-card">
          {selectedPayslip && (
            <>
              <DialogHeader className="no-print">
                <DialogTitle>
                  Payslip — {getMonthLabel(selectedPayslip.pay_month, selectedPayslip.pay_year)}
                </DialogTitle>
                <DialogDescription>Payslip #{selectedPayslip.payslip_number}</DialogDescription>
              </DialogHeader>

              <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {selectedPayslip.snapshot_data.company_name}
                    </h2>
                    <p className="text-xs text-slate-500">Official Salary Statement</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-blue-900">
                      {getMonthLabel(selectedPayslip.pay_month, selectedPayslip.pay_year)}
                    </p>
                    <p className="font-mono text-xs text-slate-500">
                      {selectedPayslip.payslip_number}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                  <div>
                    <p className="text-slate-400">Employee Name</p>
                    <p className="font-semibold text-slate-900">
                      {selectedPayslip.snapshot_data.employee_name}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Employee ID</p>
                    <p className="font-mono font-semibold text-slate-900">
                      {selectedPayslip.snapshot_data.employee_code}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Department</p>
                    <p className="font-semibold text-slate-900">
                      {selectedPayslip.snapshot_data.department}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Designation</p>
                    <p className="font-semibold text-slate-900">
                      {selectedPayslip.snapshot_data.designation}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Working / Unpaid Days</p>
                    <p className="font-semibold text-slate-900">
                      {selectedPayslip.snapshot_data.working_days}d /{' '}
                      {selectedPayslip.snapshot_data.unpaid_leave_days}d LOP
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Generated Date</p>
                    <p className="font-semibold text-slate-900">
                      {formatDate(selectedPayslip.snapshot_data.generated_at)}
                    </p>
                  </div>
                </div>

                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-900 text-white text-xs">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Component</th>
                        <th className="px-4 py-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="px-4 py-2.5">Basic Salary</td>
                        <td className="px-4 py-2.5 text-right font-medium">
                          {formatCurrency(
                            selectedPayslip.snapshot_data.basic_salary,
                            selectedPayslip.snapshot_data.currency_symbol
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5">House Rent Allowance (HRA)</td>
                        <td className="px-4 py-2.5 text-right font-medium">
                          {formatCurrency(
                            selectedPayslip.snapshot_data.hra,
                            selectedPayslip.snapshot_data.currency_symbol
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5">Allowances</td>
                        <td className="px-4 py-2.5 text-right font-medium">
                          {formatCurrency(
                            selectedPayslip.snapshot_data.allowances,
                            selectedPayslip.snapshot_data.currency_symbol
                          )}
                        </td>
                      </tr>
                      <tr className="bg-slate-50 font-semibold">
                        <td className="px-4 py-2.5">Gross Salary</td>
                        <td className="px-4 py-2.5 text-right">
                          {formatCurrency(
                            selectedPayslip.snapshot_data.gross_salary,
                            selectedPayslip.snapshot_data.currency_symbol
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 text-rose-700">Standard Deductions</td>
                        <td className="px-4 py-2.5 text-right text-rose-700">
                          -{' '}
                          {formatCurrency(
                            selectedPayslip.snapshot_data.deductions,
                            selectedPayslip.snapshot_data.currency_symbol
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 text-rose-700">
                          Loss of Pay ({selectedPayslip.snapshot_data.unpaid_leave_days} unpaid day(s))
                        </td>
                        <td className="px-4 py-2.5 text-right text-rose-700">
                          -{' '}
                          {formatCurrency(
                            selectedPayslip.snapshot_data.lop_amount,
                            selectedPayslip.snapshot_data.currency_symbol
                          )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/70 px-5 py-4">
                  <span className="text-sm font-bold text-blue-950">NET SALARY PAYABLE</span>
                  <span className="text-xl font-extrabold text-slate-900">
                    {formatCurrency(
                      selectedPayslip.snapshot_data.net_salary,
                      selectedPayslip.snapshot_data.currency_symbol
                    )}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2 no-print">
                <Button variant="outline" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Print Payslip
                </Button>
                <Button variant="primary" onClick={() => downloadPayslipPdf(selectedPayslip)}>
                  <Download className="h-4 w-4" />
                  Download PDF
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
