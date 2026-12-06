
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  Check,
  Copy,
  LogOut,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '@/context/AuthContext';
import { authService } from '@/services/authService';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

export function MfaSetupPage() {
  const navigate = useNavigate();

  const {
    user,
    role,
    mfaStatus,
    refreshMfaStatus,
    refreshUserContext,
    signOut,
  } = useAuth();

  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrCode, setQrCode] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');

  const [copied, setCopied] = useState(false);
  const [checkingFactors, setCheckingFactors] = useState(true);
  const [hasExistingFactor, setHasExistingFactor] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // ============================================================
  // CHECK EXISTING MFA FACTORS
  // ============================================================

  useEffect(() => {
    if (!user) {
      setCheckingFactors(false);
      return;
    }

    let mounted = true;

    const checkExistingFactors = async () => {
      try {
        const status = await authService.getMfaStatus();

        if (!mounted) return;

        if (status.hasVerifiedTotp) {
          setHasExistingFactor(true);
          await refreshMfaStatus();
        } else {
          setHasExistingFactor(false);
        }
      } catch (err) {
        if (!mounted) return;

        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to check existing MFA factors.'
        );
      } finally {
        if (mounted) {
          setCheckingFactors(false);
        }
      }
    };

    void checkExistingFactors();

    return () => {
      mounted = false;
    };
  }, [user, refreshMfaStatus]);

  // ============================================================
  // REDIRECT IF MFA IS ALREADY VERIFIED
  // ============================================================

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (
    mfaStatus.hasVerifiedTotp &&
    mfaStatus.currentLevel === 'aal2'
  ) {
    return (
      <Navigate
        to={role === 'hr_admin' ? '/hr/dashboard' : '/employee/dashboard'}
        replace
      />
    );
  }

  // ============================================================
  // GENERATE QR CODE
  // ============================================================

  const handleGenerateQr = async () => {
    if (enrolling || factorId) return;

    setEnrolling(true);
    setErrorMsg(null);

    try {
      const status = await authService.getMfaStatus();

      if (status.hasVerifiedTotp) {
        setHasExistingFactor(true);
        await refreshMfaStatus();

        toast.info(
          'An authenticator is already registered. Use your existing authenticator.'
        );

        return;
      }

      const data = await authService.enrollTotp(
        'NexusHR Authenticator'
      );

      // The service may report that an authenticator already exists.
      if ('alreadyVerified' in data && data.alreadyVerified) {
        setHasExistingFactor(true);
        await refreshMfaStatus();

        toast.info('Use your existing authenticator to sign in.');
        return;
      }

      // Validate the QR enrollment response.
      if (
        !('id' in data) ||
        !('totp' in data) ||
        !data.id ||
        !data.totp?.qr_code ||
        !data.totp?.secret
      ) {
        throw new Error(
          'Supabase did not return the expected QR code enrollment details.'
        );
      }

      setFactorId(data.id);
      setQrCode(data.totp.qr_code);
      setSecret(data.totp.secret);

      toast.success(
        'QR code generated. Scan it with your authenticator app.'
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not initialize two-factor authentication.';

      setErrorMsg(message);
      toast.error(message);
    } finally {
      setEnrolling(false);
    }
  };

  // ============================================================
  // COPY MANUAL SETUP SECRET
  // ============================================================

  const handleCopySecret = async () => {
    if (!secret) return;

    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);

      toast.success('Authenticator secret copied');

      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Unable to copy the secret');
    }
  };

  // ============================================================
  // VERIFY AND ACTIVATE MFA
  // ============================================================

  const handleVerify = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!factorId) {
      toast.error('Generate your QR code first.');
      return;
    }

    if (!/^\d{6}$/.test(code.trim())) {
      toast.error('Enter a valid six-digit authenticator code.');
      return;
    }

    setVerifying(true);
    setErrorMsg(null);

    try {
      await authService.verifyTotpFactor(factorId, code.trim());

      await refreshMfaStatus();
      await refreshUserContext();

      toast.success(
        'Two-Factor Authentication enabled and verified!'
      );

      navigate(
        role === 'hr_admin'
          ? '/hr/dashboard'
          : '/employee/dashboard',
        { replace: true }
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Invalid verification code. Please try again.';

      setErrorMsg(message);
      toast.error(message);
    } finally {
      setVerifying(false);
    }
  };

  // ============================================================
  // SIGN OUT
  // ============================================================

  const handleSignOut = async () => {
    try {
      await signOut();
      navigate('/login', { replace: true });
    } catch {
      toast.error('Unable to sign out.');
    }
  };

  // ============================================================
  // UI
  // ============================================================

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-lg space-y-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">

        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-blue-900" />

              <Badge variant="navy">
                {role === 'hr_admin'
                  ? 'Mandatory for HR Admin'
                  : 'Account Security'}
              </Badge>
            </div>

            <h1 className="pt-1 text-2xl font-bold text-slate-900">
              Set Up Two-Factor Authentication
            </h1>

            <p className="text-sm text-slate-500">
              Secure your NexusHR account using Google Authenticator,
              1Password, Authy, or Microsoft Authenticator.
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

        {checkingFactors ? (
          <div className="flex h-48 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-900/20 border-t-blue-900" />
          </div>
        ) : hasExistingFactor ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                <ShieldCheck className="h-5 w-5" />
                Authenticator already registered
              </div>

              Your account already has a verified authenticator.
              You do not need to scan another QR code.

              <p className="mt-2">
                Sign out and sign in again to verify using your
                existing authenticator.
              </p>
            </div>

            <Button className="w-full" onClick={handleSignOut}>
              Sign Out and Continue
            </Button>
          </div>
        ) : errorMsg && !factorId ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              {errorMsg}
            </div>

            <Button
              type="button"
              className="w-full"
              onClick={handleGenerateQr}
              disabled={enrolling}
            >
              {enrolling ? 'Checking...' : 'Try Again'}
            </Button>
          </div>
        ) : !factorId ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
              <p className="font-semibold text-slate-900">
                No verified authenticator found
              </p>

              <p className="mt-1">
                Generate a QR code to register your authenticator
                app with NexusHR.
              </p>
            </div>

            <Button
              type="button"
              variant="primary"
              className="h-11 w-full"
              onClick={handleGenerateQr}
              disabled={enrolling}
            >
              {enrolling ? 'Generating QR Code...' : 'Generate QR Code'}
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-6">
              {qrCode && (
                <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                  <img
                    src={qrCode}
                    alt="TOTP QR Code"
                    className="h-44 w-44"
                  />
                </div>
              )}

              <div className="w-full space-y-1.5">
                <Label>Manual Setup Secret Key</Label>

                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-800">
                    {secret}
                  </code>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCopySecret}
                  >
                    {copied ? (
                      <Check className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </div>
            </div>

            <form onSubmit={handleVerify} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="totp-code">
                  6-Digit Verification Code
                </Label>

                <Input
                  id="totp-code"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  placeholder="123456"
                  value={code}
                  onChange={(e) =>
                    setCode(
                      e.target.value.replace(/\D/g, '').slice(0, 6)
                    )
                  }
                  className="text-center text-lg font-mono tracking-[0.35em]"
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                className="h-10 w-full"
                disabled={verifying || code.length !== 6}
              >
                {verifying ? 'Verifying...' : 'Verify & Activate 2FA'}
              </Button>
            </form>

            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs text-amber-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />

              <div>
                <strong>Recovery Guidance:</strong> Store your manual
                setup key securely in an encrypted password manager.
                Never share it with anyone.
              </div>
            </div>
          </div>
        )}

        {errorMsg && factorId && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {errorMsg}
          </div>
        )}
      </div>
    </div>
  );
}
