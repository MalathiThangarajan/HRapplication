import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/context/AuthContext';
import {
  ProtectedRoute,
  RequireConfiguredSupabase,
  RoleHomeRedirect,
} from '@/components/auth/ProtectedRoutes';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/pages/auth/LoginPage';
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage';
import { MfaSetupPage } from '@/pages/auth/MfaSetupPage';
import { MfaChallengePage } from '@/pages/auth/MfaChallengePage';
import { AuthCallbackPage } from '@/pages/auth/AuthCallbackPage';
import { AcceptInvitePage } from '@/pages/auth/AcceptInvitePage';
import { EmployeeDashboardPage } from '@/pages/employee/EmployeeDashboardPage';
import { ApplyLeavePage } from '@/pages/employee/ApplyLeavePage';
import { MyLeavesPage } from '@/pages/employee/MyLeavesPage';
import { MyAttendancePage } from '@/pages/employee/MyAttendancePage';
import { MyPayslipsPage } from '@/pages/employee/MyPayslipsPage';
import { EmployeeProfilePage } from '@/pages/employee/EmployeeProfilePage';
import { HrDashboardPage } from '@/pages/hr/HrDashboardPage';
import { HrLeaveApprovalsPage } from '@/pages/hr/HrLeaveApprovalsPage';
import { EmployeeDirectoryPage } from '@/pages/hr/EmployeeDirectoryPage';
import { HrAttendancePage } from '@/pages/hr/HrAttendancePage';
import { HrPayrollPage } from '@/pages/hr/HrPayrollPage';
import { HrSettingsPage } from '@/pages/hr/HrSettingsPage';
import { HrEmailLogsPage } from '@/pages/hr/HrEmailLogsPage';
import { NotificationsPage } from '@/pages/NotificationsPage';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Toaster position="top-right" richColors closeButton />
        <RequireConfiguredSupabase>
          <Routes>
            {/* Public Auth Routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            <Route path="/accept-invite" element={<AcceptInvitePage />} />

            {/* MFA Enrollment & Challenge */}
            <Route path="/mfa-setup" element={<MfaSetupPage />} />
            <Route path="/mfa-challenge" element={<MfaChallengePage />} />

            {/* Role-based Root Redirect */}
            <Route path="/" element={<RoleHomeRedirect />} />

            {/* Employee Portal Routes (Strictly guarded for 'employee' role) */}
            <Route element={<ProtectedRoute allowedRoles={['employee']} />}>
              <Route element={<AppShell />}>
                <Route path="/employee/dashboard" element={<EmployeeDashboardPage />} />
                <Route path="/employee/attendance" element={<MyAttendancePage />} />
                <Route path="/employee/apply-leave" element={<ApplyLeavePage />} />
                <Route path="/employee/leaves" element={<MyLeavesPage />} />
                <Route path="/employee/payslips" element={<MyPayslipsPage />} />
                <Route path="/employee/profile" element={<EmployeeProfilePage />} />
              </Route>
            </Route>

            {/* HR Admin Portal Routes (Strictly guarded for 'hr_admin' role + mandatory MFA) */}
            <Route element={<ProtectedRoute allowedRoles={['hr_admin']} />}>
              <Route element={<AppShell />}>
                <Route path="/hr/dashboard" element={<HrDashboardPage />} />
                <Route path="/hr/leaves" element={<HrLeaveApprovalsPage />} />
                <Route path="/hr/employees" element={<EmployeeDirectoryPage />} />
                <Route path="/hr/attendance" element={<HrAttendancePage />} />
                <Route path="/hr/payroll" element={<HrPayrollPage />} />
                <Route path="/hr/settings" element={<HrSettingsPage />} />
                <Route path="/hr/email-log" element={<HrEmailLogsPage />} />
                <Route path="/hr/profile" element={<EmployeeProfilePage />} />
              </Route>
            </Route>

            {/* Shared Authenticated Routes */}
            <Route element={<ProtectedRoute allowedRoles={['employee', 'hr_admin']} />}>
              <Route element={<AppShell />}>
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route path="/profile" element={<EmployeeProfilePage />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </RequireConfiguredSupabase>
      </AuthProvider>
    </BrowserRouter>
  );
}
