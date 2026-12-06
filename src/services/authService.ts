
import { getSupabase } from '@/lib/supabase';
import type {
  AppRole,
  CompanySettings,
  Employee,
  Profile,
} from '@/types/hrms';

const LOGIN_ALERT_STORAGE_KEY = 'nexushr_login_alert_token';
const MFA_FACTOR_NAME = 'NexusHR Authenticator';

type LocalMfaFactor = {
  id: string;
  friendly_name?: string | null;
  status: 'verified' | 'unverified';
};

type LocalMfaFactorList = {
  totp?: LocalMfaFactor[];
};

export interface MfaStatus {
  currentLevel: 'aal1' | 'aal2' | null;
  nextLevel: 'aal1' | 'aal2' | null;
  verifiedFactors: LocalMfaFactor[];
  hasVerifiedTotp: boolean;
}

export const authService = {
  // ============================================================
  // 1. SIGN IN
  // ============================================================

  async signInWithPassword(email: string, password: string) {
    const supabase = getSupabase();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error) throw error;

    return data;
  },

  // ============================================================
  // 2. GOOGLE SIGN IN
  // ============================================================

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

  // ============================================================
  // 3. PASSWORD RESET
  // ============================================================

  async requestPasswordReset(email: string) {
    const supabase = getSupabase();

    const { error } = await supabase.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      {
        redirectTo: `${window.location.origin}/reset-password`,
      }
    );

    if (error) throw error;
  },

  // ============================================================
  // 4. UPDATE PASSWORD
  // ============================================================

  async updatePassword(newPassword: string) {
    const supabase = getSupabase();

    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) throw error;
  },

  // ============================================================
  // 5. SIGN OUT
  // ============================================================

  async signOut() {
    const supabase = getSupabase();

    sessionStorage.removeItem(LOGIN_ALERT_STORAGE_KEY);

    const { error } = await supabase.auth.signOut();

    if (error) throw error;
  },

  // ============================================================
  // 6. GET MFA STATUS
  // ============================================================

  async getMfaStatus(): Promise<MfaStatus> {
    const supabase = getSupabase();

    const [aalResult, factorsResult] = await Promise.all([
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      supabase.auth.mfa.listFactors(),
    ]);

    if (aalResult.error) throw aalResult.error;
    if (factorsResult.error) throw factorsResult.error;

    const factorList = factorsResult.data as unknown as LocalMfaFactorList;

    const totpFactors: LocalMfaFactor[] = factorList.totp ?? [];

    const verifiedFactors = totpFactors.filter(
      (factor) => factor.status === 'verified'
    );

    return {
      currentLevel:
        (aalResult.data.currentLevel as 'aal1' | 'aal2' | null) ?? null,

      nextLevel:
        (aalResult.data.nextLevel as 'aal1' | 'aal2' | null) ?? null,

      verifiedFactors,

      hasVerifiedTotp: verifiedFactors.length > 0,
    };
  },

  // ============================================================
  // 7. ENROLL TOTP
  // ============================================================

  async enrollTotp(friendlyName = MFA_FACTOR_NAME) {
    const supabase = getSupabase();

    const { data: existing, error: listError } =
      await supabase.auth.mfa.listFactors();

    if (listError) {
      throw new Error(
        `Unable to retrieve MFA factors: ${listError.message}`
      );
    }

    const factorList = existing as unknown as LocalMfaFactorList;

    const totpFactors: LocalMfaFactor[] = factorList.totp ?? [];

    // Do not enroll another factor if a verified factor exists.
    const verifiedFactor = totpFactors.find(
      (factor) => factor.status === 'verified'
    );

    if (verifiedFactor) {
      return {
        alreadyVerified: true,
        factorId: verifiedFactor.id,
      };
    }

    // Remove only unverified factors.
    const unverifiedFactors = totpFactors.filter(
      (factor) => factor.status === 'unverified'
    );

    for (const factor of unverifiedFactors) {
      const { error } = await supabase.auth.mfa.unenroll({
        factorId: factor.id,
      });

      if (error) {
        throw new Error(
          `Unable to remove previous unverified factor: ${error.message}`
        );
      }
    }

    const uniqueFriendlyName = `${friendlyName} ${Date.now()}`;

    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: uniqueFriendlyName,
    });

    if (error) {
      throw new Error(`MFA enrollment failed: ${error.message}`);
    }

    return {
      alreadyVerified: false,
      ...data,
    };
  },

  // ============================================================
  // 8. VERIFY TOTP
  // ============================================================

  async verifyTotpFactor(factorId: string, code: string) {
    const supabase = getSupabase();

    const { data, error } =
      await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: code.trim(),
      });

    if (error) throw error;

    return data;
  },

  // ============================================================
  // 9. REMOVE MFA FACTOR
  // ============================================================

  async unenrollFactor(factorId: string) {
    const supabase = getSupabase();

    const { error } = await supabase.auth.mfa.unenroll({
      factorId,
    });

    if (error) throw error;
  },

  // ============================================================
  // 10. FETCH USER CONTEXT
  // ============================================================

  async fetchUserContext(userId: string): Promise<{
    role: AppRole;
    profile: Profile | null;
    employee: Employee | null;
    companySettings: CompanySettings | null;
  }> {
    const supabase = getSupabase();

    const [roleRes, profileRes, empRes, settingsRes] =
      await Promise.all([
        supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', userId)
          .maybeSingle(),

        supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle(),

        // Fetch employee without the ambiguous department relationship.
        supabase
          .from('employees')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle(),

        supabase
          .from('company_settings')
          .select('*')
          .eq('id', 1)
          .maybeSingle(),
      ]);

    // Handle database errors explicitly.
    if (roleRes.error) {
      throw new Error(
        `User role loading failed: ${roleRes.error.message}`
      );
    }

    if (profileRes.error) {
      throw new Error(
        `Profile loading failed: ${profileRes.error.message}`
      );
    }

    if (empRes.error) {
      throw new Error(
        `Employee loading failed: ${empRes.error.message}`
      );
    }

    if (settingsRes.error) {
      throw new Error(
        `Company settings loading failed: ${settingsRes.error.message}`
      );
    }

    const role: AppRole =
      roleRes.data?.role === 'hr_admin'
        ? 'hr_admin'
        : 'employee';

    return {
      role,
      profile: (profileRes.data as Profile | null) ?? null,
      employee: (empRes.data as Employee | null) ?? null,
      companySettings:
        (settingsRes.data as CompanySettings | null) ?? null,
    };
  },

  // ============================================================
  // 11. LOGIN ALERT
  // ============================================================

  async triggerLoginAlertOnce(sessionKey: string): Promise<void> {
    if (!sessionKey) return;

    const alreadySent = sessionStorage.getItem(
      LOGIN_ALERT_STORAGE_KEY
    );

    if (alreadySent === sessionKey) return;

    sessionStorage.setItem(LOGIN_ALERT_STORAGE_KEY, sessionKey);

    try {
      const supabase = getSupabase();

      const deviceInfo = [
        navigator.platform || 'Unknown OS',
        navigator.userAgent?.slice(0, 120) || 'Browser',
      ].join(' · ');

      const { error } = await supabase.functions.invoke(
        'send-login-alert',
        {
          body: {
            deviceInfo,
            loginTime: new Date().toISOString(),
          },
        }
      );

      if (error) {
        console.warn('Login alert warning:', error);
      }
    } catch (error) {
      console.warn(
        'Login alert could not be dispatched:',
        error
      );
    }
  },

  // ============================================================
  // 12. CLEAR LOGIN ALERT
  // ============================================================

  clearLoginAlertFlag() {
    sessionStorage.removeItem(LOGIN_ALERT_STORAGE_KEY);
  },
};
