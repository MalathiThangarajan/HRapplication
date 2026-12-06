import type { Factor } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import type { AppRole, CompanySettings, Employee, Profile } from '@/types/hrms';

const LOGIN_ALERT_STORAGE_KEY = 'nexushr_login_alert_token';

export interface MfaStatus {
  currentLevel: 'aal1' | 'aal2' | null;
  nextLevel: 'aal1' | 'aal2' | null;
  verifiedFactors: Factor[];
  hasVerifiedTotp: boolean;
}

export const authService = {
  async signInWithPassword(email: string, password: string) {
    const supabase = getSupabase();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) throw error;
    return data;
  },

  async signInWithGoogle() {
    const supabase = getSupabase();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) throw error;
    return data;
  },

  async requestPasswordReset(email: string) {
    const supabase = getSupabase();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw error;
  },

  async updatePassword(newPassword: string) {
    const supabase = getSupabase();
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
  },

  async signOut() {
    const supabase = getSupabase();
    sessionStorage.removeItem(LOGIN_ALERT_STORAGE_KEY);
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  },

  async getMfaStatus(): Promise<MfaStatus> {
    const supabase = getSupabase();
    const [{ data: aalData, error: aalErr }, { data: factorsData, error: factorsErr }] =
      await Promise.all([
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        supabase.auth.mfa.listFactors(),
      ]);

    if (aalErr) throw aalErr;
    if (factorsErr) throw factorsErr;

    const verifiedFactors = (factorsData?.totp ?? []).filter((f) => f.status === 'verified');
    return {
      currentLevel: (aalData?.currentLevel as 'aal1' | 'aal2' | null) ?? null,
      nextLevel: (aalData?.nextLevel as 'aal1' | 'aal2' | null) ?? null,
      verifiedFactors,
      hasVerifiedTotp: verifiedFactors.length > 0,
    };
  },

  async enrollTotp(friendlyName = 'NexusHR Authenticator') {
    const supabase = getSupabase();
    // Clean up any stale unverified TOTP factors before enrolling a fresh one
    const { data: existing } = await supabase.auth.mfa.listFactors();
    const unverified = (existing?.totp ?? []).filter((f) => f.status === 'unverified');
    for (const factor of unverified) {
      await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => undefined);
    }

    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName,
    });
    if (error) throw error;
    return data;
  },

  async verifyTotpFactor(factorId: string, code: string) {
    const supabase = getSupabase();
    const { data, error } = await supabase.auth.mfa.challengeAndVerify({
      factorId,
      code: code.trim(),
    });
    if (error) throw error;
    return data;
  },

  async unenrollFactor(factorId: string) {
    const supabase = getSupabase();
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) throw error;
  },

  async fetchUserContext(userId: string): Promise<{
    role: AppRole;
    profile: Profile | null;
    employee: Employee | null;
    companySettings: CompanySettings | null;
  }> {
    const supabase = getSupabase();
    const [roleRes, profileRes, empRes, settingsRes] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', userId).maybeSingle(),
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase
        .from('employees')
        .select('*, department:departments(*)')
        .eq('user_id', userId)
        .maybeSingle(),
      supabase.from('company_settings').select('*').eq('id', 1).maybeSingle(),
    ]);

    const role: AppRole = roleRes.data?.role === 'hr_admin' ? 'hr_admin' : 'employee';
    return {
      role,
      profile: (profileRes.data as Profile | null) ?? null,
      employee: (empRes.data as Employee | null) ?? null,
      companySettings: (settingsRes.data as CompanySettings | null) ?? null,
    };
  },

  /**
   * Sends login alert email via Supabase Edge Function exactly once per fresh sign-in
   * after required MFA verification completes. Never throws to block user login.
   */
  async triggerLoginAlertOnce(sessionKey: string): Promise<void> {
    if (!sessionKey) return;
    const alreadySent = sessionStorage.getItem(LOGIN_ALERT_STORAGE_KEY);
    if (alreadySent === sessionKey) return;

    sessionStorage.setItem(LOGIN_ALERT_STORAGE_KEY, sessionKey);
    try {
      const supabase = getSupabase();
      const deviceInfo = [
        navigator.platform || 'Unknown OS',
        navigator.userAgent?.slice(0, 120) || 'Browser',
      ].join(' · ');

      await supabase.functions.invoke('send-login-alert', {
        body: {
          deviceInfo,
          loginTime: new Date().toISOString(),
        },
      });
    } catch (err) {
      // Non-blocking: email delivery failure must never block an authenticated user
      console.warn('Login email alert could not be dispatched:', err);
    }
  },

  clearLoginAlertFlag() {
    sessionStorage.removeItem(LOGIN_ALERT_STORAGE_KEY);
  },
};
