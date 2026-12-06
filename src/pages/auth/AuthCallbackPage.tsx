import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const { loading, user, role, needsMfaSetup, needsMfaChallenge, markFreshSignIn } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate('/login', { replace: true });
      return;
    }
    markFreshSignIn(user.id);
    if (needsMfaSetup) {
      navigate('/mfa-setup', { replace: true });
    } else if (needsMfaChallenge) {
      navigate('/mfa-challenge', { replace: true });
    } else {
      navigate(role === 'hr_admin' ? '/hr/dashboard' : '/employee/dashboard', { replace: true });
    }
  }, [loading, user, role, needsMfaSetup, needsMfaChallenge, markFreshSignIn, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-3">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-blue-900/20 border-t-blue-900" />
        <p className="text-sm font-medium text-slate-500">Completing authentication...</p>
      </div>
    </div>
  );
}
