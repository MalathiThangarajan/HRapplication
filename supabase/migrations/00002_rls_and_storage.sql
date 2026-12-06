
-- ============================================================================
-- NexusHR - Migration 00002
-- Row Level Security (RLS), Storage & Realtime
-- ============================================================================

-- ============================================================================
-- 1. ENABLE RLS ON ALL APPLICATION TABLES
-- ============================================================================

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balance_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payslips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;


-- ============================================================================
-- 2. RLS POLICIES
-- ============================================================================

-- --------------------------------------------------------------------------
-- 2.1 COMPANY SETTINGS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Authenticated users can read company settings"
ON public.company_settings;

CREATE POLICY "Authenticated users can read company settings"
ON public.company_settings
FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "HR Admin can update company settings"
ON public.company_settings;

CREATE POLICY "HR Admin can update company settings"
ON public.company_settings
FOR UPDATE
TO authenticated
USING (public.is_hr_admin())
WITH CHECK (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.2 DEPARTMENTS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Authenticated users can read departments"
ON public.departments;

CREATE POLICY "Authenticated users can read departments"
ON public.departments
FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "HR Admin can manage departments"
ON public.departments;

CREATE POLICY "HR Admin can manage departments"
ON public.departments
FOR ALL
TO authenticated
USING (public.is_hr_admin())
WITH CHECK (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.3 PROFILES
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users can read own profile or HR Admin can read all"
ON public.profiles;

CREATE POLICY "Users can read own profile or HR Admin can read all"
ON public.profiles
FOR SELECT
TO authenticated
USING (
    id = auth.uid()
    OR public.is_hr_admin()
);

DROP POLICY IF EXISTS "Users can update own profile safely"
ON public.profiles;

CREATE POLICY "Users can update own profile safely"
ON public.profiles
FOR UPDATE
TO authenticated
USING (
    id = auth.uid()
    OR public.is_hr_admin()
)
WITH CHECK (
    id = auth.uid()
    OR public.is_hr_admin()
);

-- Restrict authenticated users to permitted profile columns.
-- This does not remove HR Admin access to these columns.
REVOKE UPDATE ON public.profiles FROM authenticated;

GRANT UPDATE (
    full_name,
    avatar_url,
    phone,
    address,
    emergency_contact_name,
    emergency_contact_phone,
    updated_at
)
ON public.profiles
TO authenticated;


-- --------------------------------------------------------------------------
-- 2.4 USER ROLES
-- --------------------------------------------------------------------------

-- Employees cannot insert or update their own roles.

DROP POLICY IF EXISTS "Users can read own role or HR Admin can read all"
ON public.user_roles;

CREATE POLICY "Users can read own role or HR Admin can read all"
ON public.user_roles
FOR SELECT
TO authenticated
USING (
    user_id = auth.uid()
    OR public.is_hr_admin()
);

DROP POLICY IF EXISTS "HR Admin can manage user roles"
ON public.user_roles;

CREATE POLICY "HR Admin can manage user roles"
ON public.user_roles
FOR ALL
TO authenticated
USING (public.is_hr_admin())
WITH CHECK (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.5 EMPLOYEES
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Employee reads own record or HR Admin reads all"
ON public.employees;

CREATE POLICY "Employee reads own record or HR Admin reads all"
ON public.employees
FOR SELECT
TO authenticated
USING (
    user_id = auth.uid()
    OR public.is_hr_admin()
);

DROP POLICY IF EXISTS "HR Admin can insert employees"
ON public.employees;

CREATE POLICY "HR Admin can insert employees"
ON public.employees
FOR INSERT
TO authenticated
WITH CHECK (public.is_hr_admin());

DROP POLICY IF EXISTS "HR Admin can update employees"
ON public.employees;

CREATE POLICY "HR Admin can update employees"
ON public.employees
FOR UPDATE
TO authenticated
USING (public.is_hr_admin())
WITH CHECK (public.is_hr_admin());

DROP POLICY IF EXISTS "HR Admin can delete employees"
ON public.employees;

CREATE POLICY "HR Admin can delete employees"
ON public.employees
FOR DELETE
TO authenticated
USING (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.6 ATTENDANCE
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Employee reads own attendance or HR Admin reads all"
ON public.attendance;

CREATE POLICY "Employee reads own attendance or HR Admin reads all"
ON public.attendance
FOR SELECT
TO authenticated
USING (
    employee_id = public.current_employee_id()
    OR public.is_hr_admin()
);

DROP POLICY IF EXISTS "HR Admin can manage all attendance"
ON public.attendance;

CREATE POLICY "HR Admin can manage all attendance"
ON public.attendance
FOR ALL
TO authenticated
USING (public.is_hr_admin())
WITH CHECK (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.7 LEAVE POLICIES
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Authenticated users can read leave policies"
ON public.leave_policies;

CREATE POLICY "Authenticated users can read leave policies"
ON public.leave_policies
FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "HR Admin can manage leave policies"
ON public.leave_policies;

CREATE POLICY "HR Admin can manage leave policies"
ON public.leave_policies
FOR ALL
TO authenticated
USING (public.is_hr_admin())
WITH CHECK (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.8 LEAVE BALANCES
-- --------------------------------------------------------------------------

-- Employees cannot modify their balances directly.

DROP POLICY IF EXISTS "Employee reads own leave balance or HR Admin reads all"
ON public.leave_balances;

CREATE POLICY "Employee reads own leave balance or HR Admin reads all"
ON public.leave_balances
FOR SELECT
TO authenticated
USING (
    employee_id = public.current_employee_id()
    OR public.is_hr_admin()
);

DROP POLICY IF EXISTS "HR Admin can manage leave balances"
ON public.leave_balances;

CREATE POLICY "HR Admin can manage leave balances"
ON public.leave_balances
FOR ALL
TO authenticated
USING (public.is_hr_admin())
WITH CHECK (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.9 LEAVE APPLICATIONS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Employee reads own leaves or HR Admin reads all"
ON public.leave_applications;

CREATE POLICY "Employee reads own leaves or HR Admin reads all"
ON public.leave_applications
FOR SELECT
TO authenticated
USING (
    employee_id = public.current_employee_id()
    OR public.is_hr_admin()
);

-- Employees must submit leave applications through the RPC.
-- Do not create a direct employee INSERT policy.

DROP POLICY IF EXISTS "Employee can insert own pending leave"
ON public.leave_applications;

DROP POLICY IF EXISTS "HR Admin can update other employees leaves"
ON public.leave_applications;

CREATE POLICY "HR Admin can update other employees leaves"
ON public.leave_applications
FOR UPDATE
TO authenticated
USING (
    public.is_hr_admin()
    AND employee_id <> COALESCE(
        public.current_employee_id(),
        '00000000-0000-0000-0000-000000000000'::uuid
    )
)
WITH CHECK (
    public.is_hr_admin()
    AND employee_id <> COALESCE(
        public.current_employee_id(),
        '00000000-0000-0000-0000-000000000000'::uuid
    )
);


-- --------------------------------------------------------------------------
-- 2.10 LEAVE BALANCE TRANSACTIONS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Employee reads own leave transactions or HR Admin reads all"
ON public.leave_balance_transactions;

CREATE POLICY "Employee reads own leave transactions or HR Admin reads all"
ON public.leave_balance_transactions
FOR SELECT
TO authenticated
USING (
    employee_id = public.current_employee_id()
    OR public.is_hr_admin()
);


-- --------------------------------------------------------------------------
-- 2.11 PAYROLL
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Employee reads own payroll or HR Admin reads all"
ON public.payroll;

CREATE POLICY "Employee reads own payroll or HR Admin reads all"
ON public.payroll
FOR SELECT
TO authenticated
USING (
    employee_id = public.current_employee_id()
    OR public.is_hr_admin()
);

DROP POLICY IF EXISTS "HR Admin can manage payroll"
ON public.payroll;

CREATE POLICY "HR Admin can manage payroll"
ON public.payroll
FOR ALL
TO authenticated
USING (public.is_hr_admin())
WITH CHECK (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.12 PAYSLIPS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Employee reads own payslips or HR Admin reads all"
ON public.payslips;

CREATE POLICY "Employee reads own payslips or HR Admin reads all"
ON public.payslips
FOR SELECT
TO authenticated
USING (
    employee_id = public.current_employee_id()
    OR public.is_hr_admin()
);

DROP POLICY IF EXISTS "HR Admin can manage payslips"
ON public.payslips;

CREATE POLICY "HR Admin can manage payslips"
ON public.payslips
FOR ALL
TO authenticated
USING (public.is_hr_admin())
WITH CHECK (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.13 NOTIFICATIONS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users read own notifications"
ON public.notifications;

CREATE POLICY "Users read own notifications"
ON public.notifications
FOR SELECT
TO authenticated
USING (
    recipient_user_id = auth.uid()
);

DROP POLICY IF EXISTS "Users update own notifications read state"
ON public.notifications;

CREATE POLICY "Users update own notifications read state"
ON public.notifications
FOR UPDATE
TO authenticated
USING (
    recipient_user_id = auth.uid()
)
WITH CHECK (
    recipient_user_id = auth.uid()
);

-- Employees may update only the read status of their notifications.
REVOKE UPDATE ON public.notifications FROM authenticated;

GRANT UPDATE (is_read)
ON public.notifications
TO authenticated;

-- Only HR Admins can directly insert notifications.

DROP POLICY IF EXISTS "HR Admin can insert notifications"
ON public.notifications;

CREATE POLICY "HR Admin can insert notifications"
ON public.notifications
FOR INSERT
TO authenticated
WITH CHECK (public.is_hr_admin());


-- --------------------------------------------------------------------------
-- 2.14 AUDIT LOGS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "HR Admin reads audit logs"
ON public.audit_logs;

CREATE POLICY "HR Admin reads audit logs"
ON public.audit_logs
FOR SELECT
TO authenticated
USING (public.is_hr_admin());


-- ============================================================================
-- 3. STORAGE BUCKETS
-- ============================================================================

INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES
(
    'leave-attachments',
    'leave-attachments',
    false,
    5242880,
    ARRAY[
        'application/pdf',
        'image/png',
        'image/jpeg',
        'image/webp'
    ]
),
(
    'avatars',
    'avatars',
    true,
    2097152,
    ARRAY[
        'image/png',
        'image/jpeg',
        'image/webp'
    ]
),
(
    'company-assets',
    'company-assets',
    true,
    2097152,
    ARRAY[
        'image/png',
        'image/jpeg',
        'image/svg+xml',
        'image/webp'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;


-- ============================================================================
-- 4. STORAGE POLICIES
-- ============================================================================

-- --------------------------------------------------------------------------
-- 4.1 LEAVE ATTACHMENTS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users upload own leave attachments"
ON storage.objects;

CREATE POLICY "Users upload own leave attachments"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'leave-attachments'
    AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Users read own or HR Admin reads leave attachments"
ON storage.objects;

CREATE POLICY "Users read own or HR Admin reads leave attachments"
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'leave-attachments'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_hr_admin()
    )
);


-- --------------------------------------------------------------------------
-- 4.2 AVATARS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users upload own avatar"
ON storage.objects;

CREATE POLICY "Users upload own avatar"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'avatars'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_hr_admin()
    )
);

DROP POLICY IF EXISTS "Users update own avatar"
ON storage.objects;

CREATE POLICY "Users update own avatar"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
    bucket_id = 'avatars'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_hr_admin()
    )
)
WITH CHECK (
    bucket_id = 'avatars'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_hr_admin()
    )
);

DROP POLICY IF EXISTS "Public read avatars"
ON storage.objects;

CREATE POLICY "Public read avatars"
ON storage.objects
FOR SELECT
TO public
USING (
    bucket_id = 'avatars'
);


-- --------------------------------------------------------------------------
-- 4.3 COMPANY ASSETS
-- --------------------------------------------------------------------------

DROP POLICY IF EXISTS "HR Admin manages company assets"
ON storage.objects;

CREATE POLICY "HR Admin manages company assets"
ON storage.objects
FOR ALL
TO authenticated
USING (
    bucket_id = 'company-assets'
    AND public.is_hr_admin()
)
WITH CHECK (
    bucket_id = 'company-assets'
    AND public.is_hr_admin()
);

DROP POLICY IF EXISTS "Public read company assets"
ON storage.objects;

CREATE POLICY "Public read company assets"
ON storage.objects
FOR SELECT
TO public
USING (
    bucket_id = 'company-assets'
);


-- ============================================================================
-- 5. SUPABASE REALTIME PUBLICATION
-- ============================================================================

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime
    ADD TABLE public.leave_applications;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime
    ADD TABLE public.leave_balances;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime
    ADD TABLE public.notifications;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime
    ADD TABLE public.attendance;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;


-- ============================================================================
-- 6. MIGRATION VERIFICATION
-- ============================================================================

-- Confirm RLS is enabled on all application tables.

SELECT
    schemaname,
    tablename,
    rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
      'company_settings',
      'departments',
      'profiles',
      'user_roles',
      'employees',
      'attendance',
      'leave_policies',
      'leave_balances',
      'leave_applications',
      'leave_balance_transactions',
      'payroll',
      'payslips',
      'notifications',
      'audit_logs'
  )
ORDER BY tablename;

-- List policies created for application tables.

SELECT
    schemaname,
    tablename,
    policyname,
    cmd,
    roles
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, policyname;
