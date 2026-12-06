import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { authService, type MfaStatus } from '@/services/authService';
import type { AppRole, CompanySettings, Employee, Profile } from '@/types/hrms';

const PENDING_LOGIN_ALERT_KEY = 'nexushr_pending_login_alert';

interface AuthContextValue {
  isConfigured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  role: AppRole | null;
  profile: Profile | null;
  employee: Employee | null;
  companySettings: CompanySettings | null;
  mfaStatus: MfaStatus;
  needsMfaSetup: boolean;
  needsMfaChallenge: boolean;
  isFullyAuthenticated: boolean;
  refreshUserContext: () => Promise<void>;
  refreshMfaStatus: () => Promise<MfaStatus>;
  markFreshSignIn: (userId: string) => void;
  signOut: () => Promise<void>;
}

const defaultMfaStatus: MfaStatus = {
  currentLevel: null,
  nextLevel: null,
  verifiedFactors: [],
  hasVerifiedTotp: false,
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [mfaStatus, setMfaStatus] = useState<MfaStatus>(defaultMfaStatus);

  const loadContextForUser = useCallback(async (activeSession: Session | null) => {
    if (!activeSession?.user) {
      setRole(null);
      setProfile(null);
      setEmployee(null);
      setMfaStatus(defaultMfaStatus);
      return;
    }

    const [ctx, mfa] = await Promise.all([
      authService.fetchUserContext(activeSession.user.id),
      authService.getMfaStatus().catch(() => defaultMfaStatus),
    ]);

    setRole(ctx.role);
    setProfile(ctx.profile);
    setEmployee(ctx.employee);
    setCompanySettings(ctx.companySettings);
    setMfaStatus(mfa);
  }, []);

  const refreshUserContext = useCallback(async () => {
    if (!session) return;
    await loadContextForUser(session);
  }, [session, loadContextForUser]);

  const refreshMfaStatus = useCallback(async (): Promise<MfaStatus> => {
    const status = await authService.getMfaStatus();
    setMfaStatus(status);
    return status;
  }, []);

  const markFreshSignIn = useCallback((userId: string) => {
    sessionStorage.setItem(PENDING_LOGIN_ALERT_KEY, userId);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        setUser(data.session?.user ?? null);
        await loadContextForUser(data.session);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (event === 'SIGNED_OUT') {
        sessionStorage.removeItem(PENDING_LOGIN_ALERT_KEY);
        authService.clearLoginAlertFlag();
        setRole(null);
        setProfile(null);
        setEmployee(null);
        setMfaStatus(defaultMfaStatus);
        setLoading(false);
        return;
      }

      if (event === 'SIGNED_IN' && nextSession?.user) {
        // Only mark fresh sign-in if there wasn't already a session alert sent for this token
        if (!sessionStorage.getItem('nexushr_login_alert_token')) {
          sessionStorage.setItem(PENDING_LOGIN_ALERT_KEY, nextSession.user.id);
        }
      }

      await loadContextForUser(nextSession);
      if (mounted) setLoading(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadContextForUser]);

  const needsMfaSetup = useMemo(() => {
    if (!user || !role) return false;
    return role === 'hr_admin' && !mfaStatus.hasVerifiedTotp;
  }, [user, role, mfaStatus.hasVerifiedTotp]);

  const needsMfaChallenge = useMemo(() => {
    if (!user || !role) return false;
    return mfaStatus.hasVerifiedTotp && mfaStatus.currentLevel !== 'aal2' && mfaStatus.nextLevel === 'aal2';
  }, [user, role, mfaStatus.hasVerifiedTotp, mfaStatus.currentLevel, mfaStatus.nextLevel]);

  const isFullyAuthenticated = useMemo(() => {
    return Boolean(user && role && !needsMfaSetup && !needsMfaChallenge);
  }, [user, role, needsMfaSetup, needsMfaChallenge]);

  // Send login notification email ONLY after required MFA verification succeeds
  useEffect(() => {
    if (!isFullyAuthenticated || !user || !session) return;
    const pendingUserId = sessionStorage.getItem(PENDING_LOGIN_ALERT_KEY);
    if (pendingUserId === user.id) {
      sessionStorage.removeItem(PENDING_LOGIN_ALERT_KEY);
      const tokenKey = `${user.id}:${session.expires_at ?? 'active'}`;
      authService.triggerLoginAlertOnce(tokenKey);
    }
  }, [isFullyAuthenticated, user, session]);

  const signOut = useCallback(async () => {
    await authService.signOut();
    setSession(null);
    setUser(null);
    setRole(null);
    setProfile(null);
    setEmployee(null);
    setMfaStatus(defaultMfaStatus);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      isConfigured: isSupabaseConfigured,
      loading,
      session,
      user,
      role,
      profile,
      employee,
      companySettings,
      mfaStatus,
      needsMfaSetup,
      needsMfaChallenge,
      isFullyAuthenticated,
      refreshUserContext,
      refreshMfaStatus,
      markFreshSignIn,
      signOut,
    }),
    [
      loading,
      session,
      user,
      role,
      profile,
      employee,
      companySettings,
      mfaStatus,
      needsMfaSetup,
      needsMfaChallenge,
      isFullyAuthenticated,
      refreshUserContext,
      refreshMfaStatus,
      markFreshSignIn,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
