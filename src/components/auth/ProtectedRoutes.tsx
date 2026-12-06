import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import type { AppRole } from '@/types/hrms';
import { SetupRequiredPage } from '@/pages/auth/SetupRequiredPage';

function FullPageLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-3">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-blue-900/20 border-t-blue-900" />
        <p className="text-sm font-medium text-slate-500">Verifying secure session...</p>
      </div>
    </div>
  );
}

export function RequireConfiguredSupabase({ children }: { children: React.ReactNode }) {
  const { isConfigured } = useAuth();
  if (!isConfigured) {
    return <SetupRequiredPage />;
  }
  return <>{children}</>;
}

export function ProtectedRoute({ allowedRoles }: { allowedRoles?: AppRole[] }) {
  const { loading, user, role, needsMfaSetup, needsMfaChallenge } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader />;

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (needsMfaSetup) {
    return <Navigate to="/mfa-setup" replace />;
  }

  if (needsMfaChallenge) {
    return <Navigate to="/mfa-challenge" state={{ from: location }} replace />;
  }

  if (allowedRoles && role && !allowedRoles.includes(role)) {
    const fallback = role === 'hr_admin' ? '/hr/dashboard' : '/employee/dashboard';
    return <Navigate to={fallback} replace />;
  }

  return <Outlet />;
}

export function RoleHomeRedirect() {
  const { loading, user, role, needsMfaSetup, needsMfaChallenge } = useAuth();

  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (needsMfaSetup) return <Navigate to="/mfa-setup" replace />;
  if (needsMfaChallenge) return <Navigate to="/mfa-challenge" replace />;

  return <Navigate to={role === 'hr_admin' ? '/hr/dashboard' : '/employee/dashboard'} replace />;
}
