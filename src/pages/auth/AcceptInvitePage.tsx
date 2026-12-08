import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertTriangle, KeyRound, MailCheck } from 'lucide-react';
import { toast } from 'sonner';
import { getSupabase } from '@/lib/supabase';
import { authService } from '@/services/authService';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const schema = z
  .object({
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type Stage = 'ready' | 'verifying' | 'password' | 'error';

/**
 * Landing page for the activation link in the invitation email.
 *
 * The link carries a one-time token. We deliberately do NOT use it on page load:
 * some mail scanners open every link in an email, which would use up the token
 * before the employee clicks it. The token is only verified when the employee
 * presses "Activate my account".
 */
export function AcceptInvitePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const tokenHash = params.get('token_hash');
  const linkType = params.get('type');
  const linkLooksValid = Boolean(tokenHash) && linkType === 'invite';

  const [stage, setStage] = useState<Stage>(linkLooksValid ? 'ready' : 'error');
  const [saving, setSaving] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  const activate = async () => {
    if (!tokenHash) return;
    setStage('verifying');
    const { error } = await getSupabase().auth.verifyOtp({
      token_hash: tokenHash,
      type: 'invite',
    });
    if (error) {
      console.warn('Invitation verification failed:', error.message);
      setStage('error');
      return;
    }
    setStage('password');
  };

  const onSubmit = async (values: z.infer<typeof schema>) => {
    setSaving(true);
    try {
      await authService.updatePassword(values.password);
      toast.success('Your password is set. Welcome to NexusHR!');
      navigate('/auth/callback', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to set password');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        {stage === 'error' && (
          <div className="space-y-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-rose-50 text-rose-700">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900">Invitation link not valid</h1>
            <p className="text-sm text-slate-500">
              This invitation link is incomplete, has expired, or has already been used. Ask your HR
              team to send you a new invitation. If you have already set a password, you can sign in
              instead.
            </p>
            <Link to="/login" className="inline-block text-sm font-medium text-blue-900 underline">
              Go to sign in
            </Link>
          </div>
        )}

        {(stage === 'ready' || stage === 'verifying') && (
          <div className="space-y-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-900">
              <MailCheck className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900">Activate your account</h1>
            <p className="text-sm text-slate-500">
              Welcome! Confirm below to activate your NexusHR account and choose a password.
            </p>
            <Button
              type="button"
              variant="primary"
              className="w-full"
              disabled={stage === 'verifying'}
              onClick={activate}
            >
              {stage === 'verifying' ? 'Verifying...' : 'Activate my account'}
            </Button>
          </div>
        )}

        {stage === 'password' && (
          <div className="space-y-6">
            <div className="space-y-1">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-900">
                <KeyRound className="h-5 w-5" />
              </div>
              <h1 className="text-2xl font-bold text-slate-900">Choose your password</h1>
              <p className="text-sm text-slate-500">
                Use at least 8 characters. You will use it to sign in from now on.
              </p>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="password">New Password</Label>
                <Input id="password" type="password" autoComplete="new-password" {...register('password')} />
                {errors.password && <p className="text-xs text-rose-600">{errors.password.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword">Confirm Password</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  {...register('confirmPassword')}
                />
                {errors.confirmPassword && (
                  <p className="text-xs text-rose-600">{errors.confirmPassword.message}</p>
                )}
              </div>

              <Button type="submit" variant="primary" className="w-full" disabled={saving}>
                {saving ? 'Saving...' : 'Set Password & Continue'}
              </Button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
