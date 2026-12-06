
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { FormEvent } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '@/context/AuthContext';
import { authService } from '@/services/authService';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function MfaChallengePage() {
  const navigate = useNavigate();

  const {
    user,
    role,
    mfaStatus,
    needsMfaChallenge,
    refreshMfaStatus,
    refreshUserContext,
    signOut,
  } = useAuth();

  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!needsMfaChallenge) {
    return (
      <Navigate
        to={role === 'hr_admin' ? '/hr/dashboard' : '/employee/dashboard'}
        replace
      />
    );
  }

  const primaryFactor = mfaStatus.verifiedFactors[0];

  const handleVerify = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!primaryFactor) {
      toast.error(
        'No verified authenticator was found. Contact your HR Systems Administrator.'
      );
      return;
    }

    if (!/^\d{6}$/.test(code.trim())) {
      toast.error('Enter a valid 6-digit authenticator code');
      return;
    }

    setVerifying(true);

    try {
      await authService.verifyTotpFactor(
        primaryFactor.id,
        code.trim()
      );

      await refreshMfaStatus();
      await refreshUserContext();

      toast.success('2FA verification successful!');

      navigate(
        role === 'hr_admin'
          ? '/hr/dashboard'
          : '/employee/dashboard',
        { replace: true }
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Invalid authenticator code'
      );

      setCode('');
    } finally {
      setVerifying(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      navigate('/login', { replace: true });
    } catch {
      toast.error('Unable to sign out');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">

        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-900">
              <ShieldCheck className="h-5 w-5" />
            </div>

            <h1 className="text-2xl font-bold text-slate-900">
              Two-Factor Verification
            </h1>

            <p className="text-sm text-slate-500">
              Enter the 6-digit code from your authenticator app for{' '}
              <span className="font-medium text-slate-700">
                {user.email}
              </span>.
            </p>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            title="Sign Out"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>

        {!primaryFactor ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              No verified authenticator factor was found for this
              account. You cannot complete MFA verification yet.

              <p className="mt-2">
                Contact your HR Systems Administrator to reset
                or restore your authenticator enrollment.
              </p>
            </div>

            <Button
              variant="outline"
              className="w-full"
              onClick={handleSignOut}
            >
              Sign Out
            </Button>
          </div>
        ) : (
          <form onSubmit={handleVerify} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="mfa-code">
                Authenticator Code
              </Label>

              <Input
                id="mfa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                placeholder="000000"
                value={code}
                onChange={(e) =>
                  setCode(
                    e.target.value.replace(/\D/g, '').slice(0, 6)
                  )
                }
                className="h-12 text-center text-xl font-mono tracking-[0.4em]"
              />
            </div>

            <Button
              type="submit"
              variant="primary"
              className="w-full h-10"
              disabled={verifying || code.length !== 6}
            >
              {verifying
                ? 'Verifying...'
                : 'Verify & Continue'}
            </Button>
          </form>
        )}

        <p className="text-xs text-slate-500 leading-relaxed">
          Lost your authenticator device? Contact your HR Systems
          Administrator to reset MFA for your account.
        </p>
      </div>
    </div>
  );
}
