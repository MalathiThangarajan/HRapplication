import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Edit,
  Eye,
  Mail,
  Plus,
  Search,
  UserX,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { employeeService } from '@/services/employeeService';
import { emailService } from '@/services/emailService';
import type { Department, Employee, EmploymentStatus } from '@/types/hrms';
import { formatCurrency, formatDate } from '@/utils/formatters';
import { EmploymentStatusBadge } from '@/components/common/StatusBadge';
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

interface EmployeeFormState {
  full_name: string;
  email: string;
  phone: string;
  department_id: string;
  designation: string;
  date_of_joining: string;
  reporting_manager_id: string;
  employment_status: EmploymentStatus;
  base_salary: number;
  hra: number;
  allowances: number;
  default_deductions: number;
  address: string;
  createAuthAccount: boolean;
  initialPassword: string;
}

const emptyForm: EmployeeFormState = {
  full_name: '',
  email: '',
  phone: '',
  department_id: '',
  designation: 'Software Engineer',
  date_of_joining: new Date().toISOString().slice(0, 10),
  reporting_manager_id: '',
  employment_status: 'active',
  base_salary: 4000,
  hra: 1200,
  allowances: 500,
  default_deductions: 300,
  address: '',
  createAuthAccount: false,
  initialPassword: '',
};

export function EmployeeDirectoryPage() {
  const { companySettings } = useAuth();
  const [loading, setLoading] = useState(true);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [designationFilter, setDesignationFilter] = useState('ALL');
  const [sortField, setSortField] = useState<'full_name' | 'employee_code' | 'date_of_joining'>(
    'employee_code'
  );
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [formState, setFormState] = useState<EmployeeFormState>(emptyForm);
  const [saving, setSaving] = useState(false);

  const [viewingEmp, setViewingEmp] = useState<Employee | null>(null);
  const [deactivatingEmp, setDeactivatingEmp] = useState<Employee | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  const currency = companySettings?.currency_symbol || '$';

  const loadData = useCallback(async () => {
    try {
      const [emps, depts] = await Promise.all([
        employeeService.listEmployees(),
        employeeService.listDepartments(),
      ]);
      setEmployees(emps);
      setDepartments(depts);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load employees');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const designations = useMemo(() => {
    return Array.from(new Set(employees.map((e) => e.designation).filter(Boolean))).sort();
  }, [employees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = employees.filter((e) => {
      if (deptFilter !== 'ALL' && e.department_id !== deptFilter) return false;
      if (designationFilter !== 'ALL' && e.designation !== designationFilter) return false;
      if (!q) return true;
      return (
        e.full_name.toLowerCase().includes(q) ||
        e.employee_code.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q)
      );
    });
    return list.sort((a, b) => {
      const valA = a[sortField] || '';
      const valB = b[sortField] || '';
      const cmp = String(valA).localeCompare(String(valB));
      return sortAsc ? cmp : -cmp;
    });
  }, [employees, search, deptFilter, designationFilter, sortField, sortAsc]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const openAddModal = () => {
    setEditingEmp(null);
    setFormState({
      ...emptyForm,
      department_id: departments[0]?.id || '',
    });
    setFormOpen(true);
  };

  const openEditModal = (emp: Employee) => {
    setEditingEmp(emp);
    setFormState({
      full_name: emp.full_name,
      email: emp.email,
      phone: emp.phone || '',
      department_id: emp.department_id || '',
      designation: emp.designation,
      date_of_joining: emp.date_of_joining,
      reporting_manager_id: emp.reporting_manager_id || '',
      employment_status: emp.employment_status,
      base_salary: Number(emp.base_salary),
      hra: Number(emp.hra),
      allowances: Number(emp.allowances),
      default_deductions: Number(emp.default_deductions),
      address: emp.address || '',
      createAuthAccount: false,
      initialPassword: '',
    });
    setFormOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.full_name.trim() || !formState.email.trim()) {
      toast.error('Full name and email are required');
      return;
    }

    setSaving(true);
    try {
      if (editingEmp) {
        await employeeService.updateEmployee(editingEmp.id, {
          full_name: formState.full_name.trim(),
          phone: formState.phone.trim() || null,
          department_id: formState.department_id || null,
          designation: formState.designation.trim(),
          date_of_joining: formState.date_of_joining,
          reporting_manager_id: formState.reporting_manager_id || null,
          employment_status: formState.employment_status,
          base_salary: Number(formState.base_salary) || 0,
          hra: Number(formState.hra) || 0,
          allowances: Number(formState.allowances) || 0,
          default_deductions: Number(formState.default_deductions) || 0,
          address: formState.address.trim() || null,
        });
        toast.success(`Updated ${formState.full_name}`);
      } else {
        const created = await employeeService.createEmployee({
          full_name: formState.full_name.trim(),
          email: formState.email.trim(),
          phone: formState.phone.trim() || undefined,
          department_id: formState.department_id || null,
          designation: formState.designation.trim(),
          date_of_joining: formState.date_of_joining,
          reporting_manager_id: formState.reporting_manager_id || null,
          employment_status: formState.employment_status,
          base_salary: Number(formState.base_salary) || 0,
          hra: Number(formState.hra) || 0,
          allowances: Number(formState.allowances) || 0,
          default_deductions: Number(formState.default_deductions) || 0,
          address: formState.address.trim() || undefined,
          createAuthAccount: formState.createAuthAccount,
          initialPassword: formState.initialPassword || undefined,
          role: 'employee',
        });
        if (created.invitation && !created.invitation.emailAccepted) {
          // Account exists, but the email did not go out: do not claim success.
          toast.warning(`Added ${formState.full_name}, but the invitation email was not sent`, {
            description: `${created.invitation.detail} Use "Resend invitation" on their row once fixed.`,
          });
        } else if (created.invitation?.method === 'invite') {
          toast.success(`Added ${formState.full_name} to Employee Directory`, {
            description:
              'Invitation email handed to the email service. Check the Email Log for delivery status.',
          });
        } else {
          toast.success(`Added ${formState.full_name} to Employee Directory`);
        }
      }

      setFormOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save employee');
    } finally {
      setSaving(false);
    }
  };

  const [resendingId, setResendingId] = useState<string | null>(null);

  const handleResendInvitation = async (emp: Employee) => {
    setResendingId(emp.id);
    try {
      const outcome = await emailService.resendInvitation(emp.id);
      if (outcome.emailAccepted) {
        toast.success(`Invitation re-sent to ${emp.full_name}`, {
          description: 'Handed to the email service. Check the Email Log for delivery status.',
        });
      } else {
        toast.warning(`Invitation could not be sent to ${emp.full_name}`, {
          description: outcome.detail,
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to resend invitation');
    } finally {
      setResendingId(null);
    }
  };

  const handleDeactivate = async () => {
    if (!deactivatingEmp) return;
    setDeactivating(true);
    try {
      await employeeService.deactivateEmployee(deactivatingEmp.id);
      toast.success(`${deactivatingEmp.full_name} has been deactivated`);
      setDeactivatingEmp(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to deactivate employee');
    } finally {
      setDeactivating(false);
    }
  };

  const toggleSort = (field: 'full_name' | 'employee_code' | 'date_of_joining') => {
    if (sortField === field) {
      setSortAsc((p) => !p);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Employee Directory</h1>
          <p className="text-sm text-slate-500">
            Manage employee profiles, organizational reporting, and compensation baselines.
          </p>
        </div>
        <Button variant="primary" onClick={openAddModal}>
          <Plus className="h-4 w-4" />
          Add Employee
        </Button>
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>Directory ({filtered.length})</CardTitle>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search name or ID..."
                  className="pl-9"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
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
                value={designationFilter}
                onChange={(e) => {
                  setDesignationFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="ALL">All Designations</option>
                {designations.map((des) => (
                  <option key={des} value={des}>
                    {des}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading directory...</div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Users}
                title="No Employees Found"
                description="Add employees to your directory or refine your filters."
                action={
                  <Button variant="primary" size="sm" onClick={openAddModal}>
                    <Plus className="h-4 w-4" />
                    Add First Employee
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-y border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort('employee_code')}
                          className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-800"
                        >
                          Employee ID
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort('full_name')}
                          className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-800"
                        >
                          Employee
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">Designation</th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort('date_of_joining')}
                          className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-800"
                        >
                          Joined
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-4 py-3">Base Salary</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paged.map((emp) => (
                      <tr key={emp.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {emp.employee_code}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{emp.full_name}</p>
                          <p className="text-xs text-slate-500">{emp.email}</p>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {emp.department?.name || 'General'}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{emp.designation}</td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {formatDate(emp.date_of_joining)}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {formatCurrency(emp.base_salary, currency)}
                        </td>
                        <td className="px-4 py-3">
                          <EmploymentStatusBadge status={emp.employment_status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              title="View Profile"
                              onClick={() => setViewingEmp(emp)}
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                            {emp.employment_status !== 'inactive' &&
                              emp.employment_status !== 'terminated' && (
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Resend invitation (only works for employees who have not activated their account)"
                                disabled={resendingId === emp.id}
                                onClick={() => void handleResendInvitation(emp)}
                              >
                                <Mail className="h-4 w-4" />
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Edit Employee"
                              onClick={() => openEditModal(emp)}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            {emp.employment_status !== 'inactive' && (
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Deactivate Employee"
                                className="text-rose-600 hover:text-rose-700"
                                onClick={() => setDeactivatingEmp(emp)}
                              >
                                <UserX className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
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

      {/* Add / Edit Employee Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingEmp ? `Edit ${editingEmp.full_name}` : 'Add New Employee'}</DialogTitle>
            <DialogDescription>
              {editingEmp
                ? `Employee ID: ${editingEmp.employee_code}`
                : 'Creates the employee record and initializes annual leave balances automatically.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEmployee} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Full Name *</Label>
                <Input
                  required
                  value={formState.full_name}
                  onChange={(e) => setFormState((s) => ({ ...s, full_name: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Work Email *</Label>
                <Input
                  type="email"
                  required
                  disabled={Boolean(editingEmp)}
                  value={formState.email}
                  onChange={(e) => setFormState((s) => ({ ...s, email: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input
                  value={formState.phone}
                  onChange={(e) => setFormState((s) => ({ ...s, phone: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Select
                  value={formState.department_id}
                  onChange={(e) => setFormState((s) => ({ ...s, department_id: e.target.value }))}
                >
                  <option value="">Select Department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Designation *</Label>
                <Input
                  required
                  value={formState.designation}
                  onChange={(e) => setFormState((s) => ({ ...s, designation: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Date of Joining *</Label>
                <Input
                  type="date"
                  required
                  value={formState.date_of_joining}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, date_of_joining: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Reporting Manager</Label>
                <Select
                  value={formState.reporting_manager_id}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, reporting_manager_id: e.target.value }))
                  }
                >
                  <option value="">None</option>
                  {employees
                    .filter((m) => m.id !== editingEmp?.id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name} ({m.employee_code})
                      </option>
                    ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Employment Status</Label>
                <Select
                  value={formState.employment_status}
                  onChange={(e) =>
                    setFormState((s) => ({
                      ...s,
                      employment_status: e.target.value as EmploymentStatus,
                    }))
                  }
                >
                  <option value="active">Active</option>
                  <option value="probation">Probation</option>
                  <option value="on_leave">On Leave</option>
                  <option value="inactive">Inactive</option>
                  <option value="terminated">Terminated</option>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-4">
              <div className="space-y-1">
                <Label>Basic Salary</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.base_salary}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, base_salary: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>HRA</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.hra}
                  onChange={(e) => setFormState((s) => ({ ...s, hra: Number(e.target.value) }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Allowances</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.allowances}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, allowances: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Deductions</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.default_deductions}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, default_deductions: Number(e.target.value) }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Address</Label>
              <Textarea
                rows={2}
                value={formState.address}
                onChange={(e) => setFormState((s) => ({ ...s, address: e.target.value }))}
              />
            </div>

            {!editingEmp && (
              <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300"
                    checked={formState.createAuthAccount}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, createAuthAccount: e.target.checked }))
                    }
                  />
                  Also provision login account (leave the password empty to email an activation link)
                </label>
                {formState.createAuthAccount && (
                  <div className="space-y-1.5">
                    <Label>Initial Password (leave empty to email an activation link)</Label>
                    <Input
                      type="password"
                      placeholder="Min 8 characters, or blank for email invite"
                      value={formState.initialPassword}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, initialPassword: e.target.value }))
                      }
                    />
                  </div>
                )}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? 'Saving...' : editingEmp ? 'Save Changes' : 'Create Employee'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View Employee Modal */}
      <Dialog open={Boolean(viewingEmp)} onOpenChange={(o) => !o && setViewingEmp(null)}>
        <DialogContent>
          {viewingEmp && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <DialogTitle>{viewingEmp.full_name}</DialogTitle>
                  <EmploymentStatusBadge status={viewingEmp.employment_status} />
                </div>
                <DialogDescription>
                  {viewingEmp.employee_code} · {viewingEmp.designation}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div>
                    <p className="text-xs text-slate-400">Email</p>
                    <p className="font-medium text-slate-900">{viewingEmp.email}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Phone</p>
                    <p className="font-medium text-slate-900">{viewingEmp.phone || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Department</p>
                    <p className="font-medium text-slate-900">
                      {viewingEmp.department?.name || 'General'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Date of Joining</p>
                    <p className="font-medium text-slate-900">
                      {formatDate(viewingEmp.date_of_joining)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Basic / HRA / Allowances</p>
                    <p className="font-semibold text-slate-900">
                      {formatCurrency(viewingEmp.base_salary, currency)} /{' '}
                      {formatCurrency(viewingEmp.hra, currency)} /{' '}
                      {formatCurrency(viewingEmp.allowances, currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Account Linked</p>
                    <p className="font-medium text-slate-900">
                      {viewingEmp.user_id ? 'Linked to Auth User' : 'Pending Signup/Invite'}
                    </p>
                  </div>
                </div>
                {viewingEmp.address && (
                  <div>
                    <Label>Address</Label>
                    <p className="mt-1 rounded-lg border border-slate-200 p-3 text-slate-700">
                      {viewingEmp.address}
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deactivatingEmp)}
        onOpenChange={(o) => !o && setDeactivatingEmp(null)}
        title={`Deactivate ${deactivatingEmp?.full_name}?`}
        description="This marks the employee as inactive and prevents future leave applications while preserving historical attendance and payroll records."
        confirmLabel="Deactivate Employee"
        variant="destructive"
        loading={deactivating}
        onConfirm={handleDeactivate}
      />
    </div>
  );
}
