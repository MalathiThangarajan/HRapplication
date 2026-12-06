import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Check, Copy, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { authService } from '@/services/authService';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

export function MfaSetupPage() {
  const navigate = useNavigate();
  const { user, role, mfaStatus, refreshMfaStatus, refreshUserContext, signOut } = useAuth();

  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrCode, setQrCode] = useState<string>('');
  const [secret, setSecret] = useState<string>('');
  const [code, setCode] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    authService
      .enrollTotp('NexusHR Authenticator')
      .then((data) => {
        if (!mounted) return;
        setFactorId(data.id);
        setQrCode(data.totp.qr_code);
        setSecret(data.totp.secret);
      })
      .catch((err) => {
        if (!mounted) return;
        setErrorMsg(err instanceof Error ? err.message : 'Could not initialize 2FA enrollment');
      })
      .finally(() => {
        if (mounted) setInitializing(false);
      });

    return () => {
      mounted = false;
    };
  }, [user]);

  if (!user) return <Navigate to="/login" replace />;
  if (mfaStatus.hasVerifiedTotp && mfaStatus.currentLevel === 'aal2') {
    return <Navigate to={role === 'hr_admin' ? '/hr/dashboard' : '/employee/dashboard'} replace />;
  }

  const handleCopySecret = async () => {
    if (!secret) return;
    await navigator.clipboard.writeText(secret);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId || code.trim().length < 6) {
      toast.error('Please enter the 6-digit code from your authenticator app');
      return;
    }

    setVerifying(true);
    try {
      await authService.verifyTotpFactor(factorId, code);
      await refreshMfaStatus();
      await refreshUserContext();
      toast.success('Two-Factor Authentication enabled and verified!');
      navigate(role === 'hr_admin' ? '/hr/dashboard' : '/employee/dashboard', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-lg space-y-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-blue-900" />
              <Badge variant="navy">
                {role === 'hr_admin' ? 'Mandatory for HR Admin' : 'Account Security'}
              </Badge>
            </div>
            <h1 className="pt-1 text-2xl font-bold text-slate-900">
              Set Up Two-Factor Authentication
            </h1>
            <p className="text-sm text-slate-500">
              Scan the QR code below with Google Authenticator, 1Password, Authy, or Microsoft Authenticator.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={signOut} title="Sign Out">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>

        {errorMsg ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {errorMsg}
          </div>
        ) : initializing ? (
          <div className="flex h-48 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-900/20 border-t-blue-900" />
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-6">
              {qrCode && (
                <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
                  <img src={qrCode} alt="TOTP QR Code" className="h-44 w-44" />
                </div>
              )}
              <div className="w-full space-y-1.5">
                <Label>Manual Setup Secret Key</Label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-800">
                    {secret}
                  </code>
                  <Button type="button" variant="outline" size="sm" onClick={handleCopySecret}>
                    {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            </div>

            <form onSubmit={handleVerify} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="totp-code">6-Digit Verification Code</Label>
                <Input
                  id="totp-code"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  className="text-center text-lg font-mono tracking-[0.35em]"
                />
              </div>
              <Button type="submit" variant="primary" className="w-full h-10" disabled={verifying}>
                {verifying ? 'Verifying...' : 'Verify & Activate 2FA'}
              </Button>
            </form>

            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs text-amber-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <strong>Recovery Guidance:</strong> Save your manual setup key in an encrypted password manager. If you lose access to your authenticator device, an authorized administrator must reset your MFA factor via Supabase Auth administration.
              </div>
            </div>

            {role !== 'hr_admin' && (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => navigate('/employee/profile')}
              >
                Cancel &amp; Return to Profile
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
