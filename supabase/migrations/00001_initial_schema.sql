-- ============================================================================
-- NexusHR - Complete Supabase PostgreSQL Schema, Functions & Triggers
-- Migration 00001: Initial Schema, Enums, Tables, Indexes, and Transactional RPCs
-- ============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. ENUMS
-- ============================================================================
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('hr_admin', 'employee');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.employment_status AS ENUM ('active', 'on_leave', 'probation', 'inactive', 'terminated');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.attendance_status AS ENUM ('present', 'absent', 'half_day', 'incomplete');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.leave_type AS ENUM ('casual', 'sick', 'earned', 'unpaid');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.leave_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.notification_type AS ENUM (
    'leave_submitted',
    'leave_approved',
    'leave_rejected',
    'attendance_reminder',
    'payroll_published',
    'security_alert',
    'system'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- 2. UTILITY TRIGGER FUNCTION FOR updated_at
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. CORE TABLES
-- ============================================================================

-- 3.1 Company Settings (Single-row configuration)
CREATE TABLE IF NOT EXISTS public.company_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name text NOT NULL DEFAULT 'NexusHR Technologies',
  company_logo_url text,
  company_email text DEFAULT 'hr@nexushr.example.com',
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  work_start_time time NOT NULL DEFAULT '09:30:00',
  work_end_time time NOT NULL DEFAULT '18:30:00',
  half_day_hours numeric(4,2) NOT NULL DEFAULT 4.00,
  full_day_hours numeric(4,2) NOT NULL DEFAULT 8.00,
  weekend_days integer[] NOT NULL DEFAULT ARRAY[0, 6], -- 0=Sunday, 6=Saturday
  holidays jsonb NOT NULL DEFAULT '[]'::jsonb,        -- [{"date":"2026-01-26","name":"Republic Day"}]
  allow_past_leave_days integer NOT NULL DEFAULT 7,
  allow_half_day_leave boolean NOT NULL DEFAULT true,
  default_payroll_working_days integer NOT NULL DEFAULT 22,
  currency_symbol text NOT NULL DEFAULT '$',
  currency_code text NOT NULL DEFAULT 'USD',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.2 Departments
CREATE TABLE IF NOT EXISTS public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  code text NOT NULL UNIQUE,
  description text,
  head_employee_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.3 Profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL DEFAULT '',
  avatar_url text,
  phone text,
  address text,
  emergency_contact_name text,
  emergency_contact_phone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.4 User Roles (Strictly protected RBAC mapping)
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'employee',
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.5 Employees
CREATE SEQUENCE IF NOT EXISTS public.employee_code_seq START WITH 1001;

CREATE TABLE IF NOT EXISTS public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  employee_code text NOT NULL UNIQUE DEFAULT ('EMP-' || nextval('public.employee_code_seq')::text),
  full_name text NOT NULL,
  email text NOT NULL UNIQUE,
  phone text,
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  designation text NOT NULL DEFAULT 'Software Engineer',
  date_of_joining date NOT NULL DEFAULT CURRENT_DATE,
  reporting_manager_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  employment_status public.employment_status NOT NULL DEFAULT 'active',
  base_salary numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
  hra numeric(12,2) NOT NULL DEFAULT 0 CHECK (hra >= 0),
  allowances numeric(12,2) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  default_deductions numeric(12,2) NOT NULL DEFAULT 0 CHECK (default_deductions >= 0),
  address text,
  profile_photo_url text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.departments
  DROP CONSTRAINT IF EXISTS fk_departments_head_employee;
ALTER TABLE public.departments
  ADD CONSTRAINT fk_departments_head_employee
  FOREIGN KEY (head_employee_id) REFERENCES public.employees(id) ON DELETE SET NULL;

-- 3.6 Attendance
CREATE TABLE IF NOT EXISTS public.attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  check_in_at timestamptz,
  check_out_at timestamptz,
  total_hours numeric(5,2) NOT NULL DEFAULT 0,
  status public.attendance_status NOT NULL DEFAULT 'incomplete',
  notes text,
  is_manual_override boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_attendance_employee_date UNIQUE (employee_id, attendance_date),
  CONSTRAINT chk_attendance_checkout_after_checkin CHECK (
    check_out_at IS NULL OR check_in_at IS NULL OR check_out_at >= check_in_at
  )
);

-- 3.7 Leave Policies
CREATE TABLE IF NOT EXISTS public.leave_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leave_type public.leave_type NOT NULL UNIQUE,
  display_name text NOT NULL,
  annual_quota numeric(5,1) NOT NULL DEFAULT 0 CHECK (annual_quota >= 0),
  allow_half_day boolean NOT NULL DEFAULT true,
  min_notice_days integer NOT NULL DEFAULT 0 CHECK (min_notice_days >= 0),
  max_consecutive_days integer NOT NULL DEFAULT 30 CHECK (max_consecutive_days >= 1),
  carry_forward_limit numeric(5,1) NOT NULL DEFAULT 0 CHECK (carry_forward_limit >= 0),
  is_paid boolean NOT NULL DEFAULT true,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.8 Leave Balances
CREATE TABLE IF NOT EXISTS public.leave_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  year integer NOT NULL CHECK (year >= 2020 AND year <= 2100),
  casual_total numeric(5,1) NOT NULL DEFAULT 12 CHECK (casual_total >= 0),
  casual_used numeric(5,1) NOT NULL DEFAULT 0 CHECK (casual_used >= 0),
  sick_total numeric(5,1) NOT NULL DEFAULT 12 CHECK (sick_total >= 0),
  sick_used numeric(5,1) NOT NULL DEFAULT 0 CHECK (sick_used >= 0),
  earned_total numeric(5,1) NOT NULL DEFAULT 15 CHECK (earned_total >= 0),
  earned_used numeric(5,1) NOT NULL DEFAULT 0 CHECK (earned_used >= 0),
  unpaid_used numeric(5,1) NOT NULL DEFAULT 0 CHECK (unpaid_used >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_leave_balance_employee_year UNIQUE (employee_id, year),
  CONSTRAINT chk_casual_balance CHECK (casual_used <= casual_total),
  CONSTRAINT chk_sick_balance CHECK (sick_used <= sick_total),
  CONSTRAINT chk_earned_balance CHECK (earned_used <= earned_total)
);

-- 3.9 Leave Applications
CREATE SEQUENCE IF NOT EXISTS public.leave_app_code_seq START WITH 1001;

CREATE TABLE IF NOT EXISTS public.leave_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_code text NOT NULL UNIQUE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_type public.leave_type NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  is_half_day boolean NOT NULL DEFAULT false,
  half_day_session text CHECK (half_day_session IN ('first_half', 'second_half') OR half_day_session IS NULL),
  total_days numeric(5,1) NOT NULL CHECK (total_days > 0),
  reason text NOT NULL CHECK (length(trim(reason)) >= 3),
  attachment_path text,
  status public.leave_status NOT NULL DEFAULT 'PENDING',
  reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  hr_remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_leave_dates CHECK (start_date <= end_date),
  CONSTRAINT chk_half_day_single_day CHECK (NOT is_half_day OR start_date = end_date)
);

-- 3.10 Leave Balance Transactions (Idempotency Ledger preventing duplicate deduction)
CREATE TABLE IF NOT EXISTS public.leave_balance_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_application_id uuid NOT NULL REFERENCES public.leave_applications(id) ON DELETE CASCADE,
  leave_type public.leave_type NOT NULL,
  year integer NOT NULL,
  delta_days numeric(5,1) NOT NULL,
  balance_before numeric(5,1) NOT NULL,
  balance_after numeric(5,1) NOT NULL,
  transaction_type text NOT NULL CHECK (transaction_type IN ('APPROVAL_DEDUCTION', 'UNPAID_RECORD', 'MANUAL_ADJUSTMENT')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_leave_tx_app_type UNIQUE (leave_application_id, transaction_type)
);

-- 3.11 Payroll
CREATE TABLE IF NOT EXISTS public.payroll (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  pay_month integer NOT NULL CHECK (pay_month BETWEEN 1 AND 12),
  pay_year integer NOT NULL CHECK (pay_year BETWEEN 2020 AND 2100),
  working_days integer NOT NULL DEFAULT 22 CHECK (working_days >= 1),
  unpaid_leave_days numeric(5,1) NOT NULL DEFAULT 0 CHECK (unpaid_leave_days >= 0),
  basic_salary numeric(12,2) NOT NULL CHECK (basic_salary >= 0),
  hra numeric(12,2) NOT NULL DEFAULT 0 CHECK (hra >= 0),
  allowances numeric(12,2) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  gross_salary numeric(12,2) NOT NULL CHECK (gross_salary >= 0),
  deductions numeric(12,2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  lop_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (lop_amount >= 0),
  net_salary numeric(12,2) NOT NULL CHECK (net_salary >= 0),
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'paid')),
  notes text,
  generated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_payroll_emp_period UNIQUE (employee_id, pay_month, pay_year)
);

-- 3.12 Payslips
CREATE SEQUENCE IF NOT EXISTS public.payslip_num_seq START WITH 5001;

CREATE TABLE IF NOT EXISTS public.payslips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_id uuid NOT NULL UNIQUE REFERENCES public.payroll(id) ON DELETE CASCADE,
  payslip_number text NOT NULL UNIQUE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  pay_month integer NOT NULL CHECK (pay_month BETWEEN 1 AND 12),
  pay_year integer NOT NULL CHECK (pay_year BETWEEN 2020 AND 2100),
  snapshot_data jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3.13 Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  type public.notification_type NOT NULL DEFAULT 'system',
  link_path text,
  is_read boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3.14 Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 4. INDEXES
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_employees_user_id ON public.employees(user_id);
CREATE INDEX IF NOT EXISTS idx_employees_dept ON public.employees(department_id);
CREATE INDEX IF NOT EXISTS idx_employees_status ON public.employees(employment_status);
CREATE INDEX IF NOT EXISTS idx_attendance_emp_date ON public.attendance(employee_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON public.attendance(attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_leave_apps_emp_status ON public.leave_applications(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_leave_apps_status_created ON public.leave_applications(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leave_apps_dates ON public.leave_applications(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_payroll_period ON public.payroll(pay_year DESC, pay_month DESC);
CREATE INDEX IF NOT EXISTS idx_payslips_emp ON public.payslips(employee_id, pay_year DESC, pay_month DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications(recipient_user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);

-- ============================================================================
-- 5. UPDATED_AT TRIGGERS
-- ============================================================================
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'company_settings', 'departments', 'profiles', 'user_roles',
    'employees', 'attendance', 'leave_policies', 'leave_balances',
    'leave_applications', 'payroll'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', tbl, tbl);
  END LOOP;
END $$;

-- ============================================================================
-- 6. SECURITY & HELPER FUNCTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_hr_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role = 'hr_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_employee_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id
  FROM public.employees
  WHERE user_id = auth.uid()
  LIMIT 1;
$$;

-- Safe helper so an employee can see only their reporting manager's name/designation
CREATE OR REPLACE FUNCTION public.get_my_manager_info()
RETURNS TABLE(id uuid, full_name text, designation text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id, m.full_name, m.designation
  FROM public.employees e
  JOIN public.employees m ON m.id = e.reporting_manager_id
  WHERE e.user_id = auth.uid()
  LIMIT 1;
$$;

-- Ensure a leave_balances row exists for an employee & year based on active policies
CREATE OR REPLACE FUNCTION public.ensure_leave_balance(p_employee_id uuid, p_year integer)
RETURNS public.leave_balances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bal public.leave_balances;
  v_casual numeric(5,1) := 12;
  v_sick numeric(5,1) := 12;
  v_earned numeric(5,1) := 15;
BEGIN
  SELECT * INTO v_bal
  FROM public.leave_balances
  WHERE employee_id = p_employee_id AND year = p_year;

  IF FOUND THEN
    RETURN v_bal;
  END IF;

  SELECT COALESCE((SELECT annual_quota FROM public.leave_policies WHERE leave_type = 'casual'), 12) INTO v_casual;
  SELECT COALESCE((SELECT annual_quota FROM public.leave_policies WHERE leave_type = 'sick'), 12) INTO v_sick;
  SELECT COALESCE((SELECT annual_quota FROM public.leave_policies WHERE leave_type = 'earned'), 15) INTO v_earned;

  INSERT INTO public.leave_balances (
    employee_id, year, casual_total, sick_total, earned_total
  ) VALUES (
    p_employee_id, p_year, v_casual, v_sick, v_earned
  )
  ON CONFLICT (employee_id, year) DO NOTHING;

  SELECT * INTO v_bal
  FROM public.leave_balances
  WHERE employee_id = p_employee_id AND year = p_year;

  RETURN v_bal;
END;
$$;

-- Calculate working days between two dates excluding configured weekends and holidays
CREATE OR REPLACE FUNCTION public.calculate_leave_working_days(
  p_start_date date,
  p_end_date date,
  p_is_half_day boolean DEFAULT false
)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.company_settings;
  v_cur date;
  v_dow integer;
  v_holiday_dates text[];
  v_count numeric(5,1) := 0;
BEGIN
  IF p_start_date > p_end_date THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_settings FROM public.company_settings WHERE id = 1;

  SELECT COALESCE(
    array_agg(h->>'date'),
    ARRAY[]::text[]
  )
  INTO v_holiday_dates
  FROM jsonb_array_elements(COALESCE(v_settings.holidays, '[]'::jsonb)) AS h;

  v_cur := p_start_date;
  WHILE v_cur <= p_end_date LOOP
    v_dow := EXTRACT(DOW FROM v_cur)::integer;
    IF NOT (v_dow = ANY(COALESCE(v_settings.weekend_days, ARRAY[0, 6])))
       AND NOT (to_char(v_cur, 'YYYY-MM-DD') = ANY(v_holiday_dates)) THEN
      v_count := v_count + 1;
    END IF;
    v_cur := v_cur + 1;
  END LOOP;

  IF p_is_half_day THEN
    IF p_start_date <> p_end_date THEN
      RAISE EXCEPTION 'Half-day leave must start and end on the same date';
    END IF;
    IF v_count >= 1 THEN
      RETURN 0.5;
    ELSE
      RETURN 0;
    END IF;
  END IF;

  RETURN v_count;
END;
$$;

-- ============================================================================
-- 7. AUTH USER ONBOARDING TRIGGER (Strictly assigns 'employee' role only)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name text;
  v_emp_id uuid;
BEGIN
  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(NEW.email, '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, lower(NEW.email), v_full_name)
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;

  -- Security: NEVER trust client-supplied role metadata. Always default to 'employee'.
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'employee')
  ON CONFLICT (user_id) DO NOTHING;

  -- Link to pre-provisioned employee record if matching email exists
  UPDATE public.employees
  SET user_id = NEW.id
  WHERE lower(email) = lower(NEW.email)
    AND user_id IS NULL
  RETURNING id INTO v_emp_id;

  IF v_emp_id IS NOT NULL THEN
    PERFORM public.ensure_leave_balance(v_emp_id, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 8. TRANSACTIONAL RPCs
-- ============================================================================

-- 8.1 Employee Self-Profile Update (Restricted strictly to safe personal fields)
CREATE OR REPLACE FUNCTION public.update_employee_self_profile(
  p_phone text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_emergency_contact_name text DEFAULT NULL,
  p_emergency_contact_phone text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.profiles
  SET
    phone = COALESCE(p_phone, phone),
    address = COALESCE(p_address, address),
    emergency_contact_name = COALESCE(p_emergency_contact_name, emergency_contact_name),
    emergency_contact_phone = COALESCE(p_emergency_contact_phone, emergency_contact_phone),
    avatar_url = COALESCE(p_avatar_url, avatar_url)
  WHERE id = v_uid;

  UPDATE public.employees
  SET
    phone = COALESCE(p_phone, phone),
    address = COALESCE(p_address, address),
    profile_photo_url = COALESCE(p_avatar_url, profile_photo_url)
  WHERE user_id = v_uid
  RETURNING * INTO v_emp;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee record not found for current user';
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
  VALUES (v_uid, 'UPDATE_SELF_PROFILE', 'employee', v_emp.id::text, jsonb_build_object('fields', ARRAY['phone', 'address', 'emergency_contact']));

  RETURN v_emp;
END;
$$;

-- 8.2 HR Provision Employee (Creates employee + initializes leave balance)
CREATE OR REPLACE FUNCTION public.provision_employee_record(
  p_full_name text,
  p_email text,
  p_phone text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_designation text DEFAULT 'Employee',
  p_date_of_joining date DEFAULT CURRENT_DATE,
  p_reporting_manager_id uuid DEFAULT NULL,
  p_employment_status public.employment_status DEFAULT 'active',
  p_base_salary numeric DEFAULT 0,
  p_hra numeric DEFAULT 0,
  p_allowances numeric DEFAULT 0,
  p_default_deductions numeric DEFAULT 0,
  p_address text DEFAULT NULL
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auth_user_id uuid;
  v_emp public.employees;
BEGIN
  IF NOT public.is_hr_admin() THEN
    RAISE EXCEPTION 'Forbidden: HR Admin privileges required';
  END IF;

  SELECT id INTO v_auth_user_id
  FROM auth.users
  WHERE lower(email) = lower(trim(p_email))
  LIMIT 1;

  INSERT INTO public.employees (
    user_id, full_name, email, phone, department_id, designation,
    date_of_joining, reporting_manager_id, employment_status,
    base_salary, hra, allowances, default_deductions, address
  ) VALUES (
    v_auth_user_id, trim(p_full_name), lower(trim(p_email)), p_phone, p_department_id, p_designation,
    COALESCE(p_date_of_joining, CURRENT_DATE), p_reporting_manager_id, COALESCE(p_employment_status, 'active'),
    COALESCE(p_base_salary, 0), COALESCE(p_hra, 0), COALESCE(p_allowances, 0), COALESCE(p_default_deductions, 0), p_address
  )
  RETURNING * INTO v_emp;

  PERFORM public.ensure_leave_balance(v_emp.id, EXTRACT(YEAR FROM CURRENT_DATE)::integer);

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
  VALUES (v_uid, 'CREATE_EMPLOYEE', 'employee', v_emp.id::text, jsonb_build_object('employee_code', v_emp.employee_code, 'email', v_emp.email));

  RETURN v_emp;
END;
$$;

-- 8.3 HR Role Assignment (Only HR Admin can assign roles; prevents self-demotion)
CREATE OR REPLACE FUNCTION public.assign_user_role(
  p_target_user_id uuid,
  p_role public.app_role
)
RETURNS public.user_roles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_res public.user_roles;
BEGIN
  IF NOT public.is_hr_admin() THEN
    RAISE EXCEPTION 'Forbidden: HR Admin privileges required';
  END IF;

  IF p_target_user_id = v_uid AND p_role <> 'hr_admin' THEN
    RAISE EXCEPTION 'Cannot remove your own HR Admin role';
  END IF;

  INSERT INTO public.user_roles (user_id, role, assigned_by)
  VALUES (p_target_user_id, p_role, v_uid)
  ON CONFLICT (user_id) DO UPDATE
    SET role = EXCLUDED.role,
        assigned_by = EXCLUDED.assigned_by,
        updated_at = now()
  RETURNING * INTO v_res;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
  VALUES (v_uid, 'ASSIGN_ROLE', 'user_role', p_target_user_id::text, jsonb_build_object('role', p_role));

  RETURN v_res;
END;
$$;

-- 8.4 Attendance Check-In (Server timestamp in configured company timezone)
CREATE OR REPLACE FUNCTION public.attendance_check_in()
RETURNS public.attendance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid := public.current_employee_id();
  v_tz text;
  v_today date;
  v_existing public.attendance;
  v_row public.attendance;
BEGIN
  IF v_emp_id IS NULL THEN
    RAISE EXCEPTION 'No employee profile linked to your account';
  END IF;

  SELECT timezone INTO v_tz FROM public.company_settings WHERE id = 1;
  v_tz := COALESCE(v_tz, 'UTC');
  v_today := (now() AT TIME ZONE v_tz)::date;

  SELECT * INTO v_existing
  FROM public.attendance
  WHERE employee_id = v_emp_id AND attendance_date = v_today;

  IF FOUND THEN
    RAISE EXCEPTION 'Already checked in for %', v_today;
  END IF;

  INSERT INTO public.attendance (
    employee_id, attendance_date, check_in_at, status, total_hours
  ) VALUES (
    v_emp_id, v_today, now(), 'incomplete', 0
  )
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
  VALUES (v_uid, 'ATTENDANCE_CHECK_IN', 'attendance', v_row.id::text, jsonb_build_object('date', v_today));

  RETURN v_row;
END;
$$;

-- 8.5 Attendance Check-Out (Requires valid check-in, computes working hours & status)
CREATE OR REPLACE FUNCTION public.attendance_check_out()
RETURNS public.attendance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid := public.current_employee_id();
  v_settings public.company_settings;
  v_today date;
  v_att public.attendance;
  v_hours numeric(5,2);
  v_status public.attendance_status;
BEGIN
  IF v_emp_id IS NULL THEN
    RAISE EXCEPTION 'No employee profile linked to your account';
  END IF;

  SELECT * INTO v_settings FROM public.company_settings WHERE id = 1;
  v_today := (now() AT TIME ZONE COALESCE(v_settings.timezone, 'UTC'))::date;

  SELECT * INTO v_att
  FROM public.attendance
  WHERE employee_id = v_emp_id AND attendance_date = v_today
  FOR UPDATE;

  IF NOT FOUND THEN
    -- Also check for an open shift from the previous 18 hours
    SELECT * INTO v_att
    FROM public.attendance
    WHERE employee_id = v_emp_id
      AND check_out_at IS NULL
      AND check_in_at >= now() - interval '18 hours'
    ORDER BY check_in_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF NOT FOUND OR v_att.check_in_at IS NULL THEN
    RAISE EXCEPTION 'Cannot check out without an active check-in';
  END IF;

  IF v_att.check_out_at IS NOT NULL THEN
    RAISE EXCEPTION 'Already checked out for %', v_att.attendance_date;
  END IF;

  v_hours := ROUND((EXTRACT(EPOCH FROM (now() - v_att.check_in_at)) / 3600.0)::numeric, 2);
  IF v_hours >= COALESCE(v_settings.full_day_hours, 8.00) THEN
    v_status := 'present';
  ELSIF v_hours >= COALESCE(v_settings.half_day_hours, 4.00) THEN
    v_status := 'half_day';
  ELSE
    v_status := 'incomplete';
  END IF;

  UPDATE public.attendance
  SET
    check_out_at = now(),
    total_hours = v_hours,
    status = v_status
  WHERE id = v_att.id
  RETURNING * INTO v_att;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
  VALUES (v_uid, 'ATTENDANCE_CHECK_OUT', 'attendance', v_att.id::text, jsonb_build_object('hours', v_hours, 'status', v_status));

  RETURN v_att;
END;
$$;

-- 8.6 Submit Leave Application (Atomic server-side validation, balance check, HR notification)
CREATE OR REPLACE FUNCTION public.submit_leave_application(
  p_leave_type public.leave_type,
  p_start_date date,
  p_end_date date,
  p_is_half_day boolean DEFAULT false,
  p_half_day_session text DEFAULT NULL,
  p_reason text DEFAULT '',
  p_attachment_path text DEFAULT NULL
)
RETURNS public.leave_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_settings public.company_settings;
  v_policy public.leave_policies;
  v_today date;
  v_days numeric(5,1);
  v_bal public.leave_balances;
  v_avail numeric(5,1);
  v_year integer;
  v_app_code text;
  v_app public.leave_applications;
  v_hr record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee profile not found for your account';
  END IF;

  IF v_emp.employment_status IN ('inactive', 'terminated') THEN
    RAISE EXCEPTION 'Inactive or terminated employees cannot apply for leave';
  END IF;

  IF length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A valid reason (at least 3 characters) is required';
  END IF;

  IF p_start_date > p_end_date THEN
    RAISE EXCEPTION 'Start date cannot be after end date';
  END IF;

  SELECT * INTO v_settings FROM public.company_settings WHERE id = 1;
  SELECT * INTO v_policy FROM public.leave_policies WHERE leave_type = p_leave_type;
  v_today := (now() AT TIME ZONE COALESCE(v_settings.timezone, 'UTC'))::date;

  IF p_start_date < (v_today - COALESCE(v_settings.allow_past_leave_days, 7)) THEN
    RAISE EXCEPTION 'Start date violates company past-date policy (max % days in past)', COALESCE(v_settings.allow_past_leave_days, 7);
  END IF;

  IF p_is_half_day THEN
    IF NOT COALESCE(v_settings.allow_half_day_leave, true) OR NOT COALESCE(v_policy.allow_half_day, true) THEN
      RAISE EXCEPTION 'Half-day leave is not enabled for this leave type';
    END IF;
    IF p_start_date <> p_end_date THEN
      RAISE EXCEPTION 'Half-day leave must be for a single date';
    END IF;
  END IF;

  v_days := public.calculate_leave_working_days(p_start_date, p_end_date, COALESCE(p_is_half_day, false));
  IF v_days <= 0 THEN
    RAISE EXCEPTION 'Selected date range contains no working days (only configured weekends/holidays)';
  END IF;

  IF v_policy.max_consecutive_days IS NOT NULL AND v_days > v_policy.max_consecutive_days THEN
    RAISE EXCEPTION 'Requested days (%) exceed maximum consecutive limit (%) for %', v_days, v_policy.max_consecutive_days, v_policy.display_name;
  END IF;

  -- Check overlapping PENDING or APPROVED leave applications
  IF EXISTS (
    SELECT 1
    FROM public.leave_applications
    WHERE employee_id = v_emp.id
      AND status IN ('PENDING', 'APPROVED')
      AND daterange(start_date, end_date, '[]') && daterange(p_start_date, p_end_date, '[]')
  ) THEN
    RAISE EXCEPTION 'You already have a pending or approved leave overlapping % to %', p_start_date, p_end_date;
  END IF;

  -- Ensure and verify balance for paid leaves
  v_year := EXTRACT(YEAR FROM p_start_date)::integer;
  v_bal := public.ensure_leave_balance(v_emp.id, v_year);

  IF p_leave_type = 'casual' THEN
    v_avail := v_bal.casual_total - v_bal.casual_used;
  ELSIF p_leave_type = 'sick' THEN
    v_avail := v_bal.sick_total - v_bal.sick_used;
  ELSIF p_leave_type = 'earned' THEN
    v_avail := v_bal.earned_total - v_bal.earned_used;
  ELSE
    v_avail := 999; -- unpaid leave has no quota cap
  END IF;

  IF p_leave_type <> 'unpaid' AND v_days > v_avail THEN
    RAISE EXCEPTION 'Insufficient % leave balance. Available: % days, Requested: % days', p_leave_type, v_avail, v_days;
  END IF;

  v_app_code := 'LVA-' || v_year::text || '-' || lpad(nextval('public.leave_app_code_seq')::text, 4, '0');

  INSERT INTO public.leave_applications (
    application_code, employee_id, leave_type, start_date, end_date,
    is_half_day, half_day_session, total_days, reason, attachment_path, status
  ) VALUES (
    v_app_code, v_emp.id, p_leave_type, p_start_date, p_end_date,
    COALESCE(p_is_half_day, false), CASE WHEN COALESCE(p_is_half_day, false) THEN COALESCE(p_half_day_session, 'first_half') ELSE NULL END,
    v_days, trim(p_reason), p_attachment_path, 'PENDING'
  )
  RETURNING * INTO v_app;

  -- Notify all HR Admins in-app
  FOR v_hr IN
    SELECT user_id FROM public.user_roles WHERE role = 'hr_admin'
  LOOP
    INSERT INTO public.notifications (recipient_user_id, title, message, type, link_path, metadata)
    VALUES (
      v_hr.user_id,
      'New Leave Application: ' || v_app.application_code,
      v_emp.full_name || ' (' || v_emp.employee_code || ') requested ' || v_days || ' day(s) of ' || p_leave_type || ' leave.',
      'leave_submitted',
      '/hr/leaves',
      jsonb_build_object('application_id', v_app.id, 'application_code', v_app.application_code, 'employee_id', v_emp.id)
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
  VALUES (v_uid, 'SUBMIT_LEAVE', 'leave_application', v_app.id::text, jsonb_build_object('application_code', v_app.application_code, 'leave_type', p_leave_type, 'days', v_days));

  RETURN v_app;
END;
$$;

-- 8.7 Review Leave Application (Atomic HR Approval / Rejection with Row Locking & Single Deduction)
CREATE OR REPLACE FUNCTION public.review_leave_application(
  p_application_id uuid,
  p_decision public.leave_status,
  p_remarks text DEFAULT NULL
)
RETURNS public.leave_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller_emp_id uuid := public.current_employee_id();
  v_app public.leave_applications;
  v_emp public.employees;
  v_bal public.leave_balances;
  v_year integer;
  v_before numeric(5,1);
  v_after numeric(5,1);
  v_updated public.leave_applications;
BEGIN
  IF NOT public.is_hr_admin() THEN
    RAISE EXCEPTION 'Forbidden: Only authorized HR Admins can review leave applications';
  END IF;

  IF p_decision NOT IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'Decision must be APPROVED or REJECTED';
  END IF;

  -- Lock application row to prevent race conditions and duplicate approvals
  SELECT * INTO v_app
  FROM public.leave_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leave application not found';
  END IF;

  IF v_caller_emp_id IS NOT NULL AND v_app.employee_id = v_caller_emp_id THEN
    RAISE EXCEPTION 'Security policy: You cannot approve or reject your own leave application';
  END IF;

  IF v_app.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Leave application % has already been %', v_app.application_code, v_app.status;
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_app.employee_id;

  IF p_decision = 'REJECTED' THEN
    IF length(trim(COALESCE(p_remarks, ''))) < 3 THEN
      RAISE EXCEPTION 'Rejection remarks (at least 3 characters) are required';
    END IF;

    UPDATE public.leave_applications
    SET
      status = 'REJECTED',
      reviewer_id = v_uid,
      reviewed_at = now(),
      hr_remarks = trim(p_remarks)
    WHERE id = v_app.id
    RETURNING * INTO v_updated;

    IF v_emp.user_id IS NOT NULL THEN
      INSERT INTO public.notifications (recipient_user_id, title, message, type, link_path, metadata)
      VALUES (
        v_emp.user_id,
        'Leave Rejected: ' || v_app.application_code,
        'Your ' || v_app.leave_type || ' leave (' || v_app.start_date || ' to ' || v_app.end_date || ') was rejected. Remarks: ' || trim(p_remarks),
        'leave_rejected',
        '/employee/leaves',
        jsonb_build_object('application_id', v_app.id, 'application_code', v_app.application_code)
      );
    END IF;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
    VALUES (v_uid, 'REJECT_LEAVE', 'leave_application', v_app.id::text, jsonb_build_object('application_code', v_app.application_code, 'remarks', trim(p_remarks)));

    RETURN v_updated;
  END IF;

  -- Decision is APPROVED
  -- Re-verify no overlapping approved leave exists
  IF EXISTS (
    SELECT 1
    FROM public.leave_applications
    WHERE employee_id = v_app.employee_id
      AND id <> v_app.id
      AND status = 'APPROVED'
      AND daterange(start_date, end_date, '[]') && daterange(v_app.start_date, v_app.end_date, '[]')
  ) THEN
    RAISE EXCEPTION 'Cannot approve: overlaps with an existing approved leave';
  END IF;

  v_year := EXTRACT(YEAR FROM v_app.start_date)::integer;
  PERFORM public.ensure_leave_balance(v_app.employee_id, v_year);

  SELECT * INTO v_bal
  FROM public.leave_balances
  WHERE employee_id = v_app.employee_id AND year = v_year
  FOR UPDATE;

  IF v_app.leave_type = 'casual' THEN
    v_before := v_bal.casual_total - v_bal.casual_used;
    IF v_before < v_app.total_days THEN
      RAISE EXCEPTION 'Insufficient casual leave balance (% available, % required)', v_before, v_app.total_days;
    END IF;
    v_after := v_before - v_app.total_days;
    UPDATE public.leave_balances SET casual_used = casual_used + v_app.total_days WHERE id = v_bal.id;

    INSERT INTO public.leave_balance_transactions (
      employee_id, leave_application_id, leave_type, year, delta_days, balance_before, balance_after, transaction_type, created_by
    ) VALUES (
      v_app.employee_id, v_app.id, v_app.leave_type, v_year, -v_app.total_days, v_before, v_after, 'APPROVAL_DEDUCTION', v_uid
    );
  ELSIF v_app.leave_type = 'sick' THEN
    v_before := v_bal.sick_total - v_bal.sick_used;
    IF v_before < v_app.total_days THEN
      RAISE EXCEPTION 'Insufficient sick leave balance (% available, % required)', v_before, v_app.total_days;
    END IF;
    v_after := v_before - v_app.total_days;
    UPDATE public.leave_balances SET sick_used = sick_used + v_app.total_days WHERE id = v_bal.id;

    INSERT INTO public.leave_balance_transactions (
      employee_id, leave_application_id, leave_type, year, delta_days, balance_before, balance_after, transaction_type, created_by
    ) VALUES (
      v_app.employee_id, v_app.id, v_app.leave_type, v_year, -v_app.total_days, v_before, v_after, 'APPROVAL_DEDUCTION', v_uid
    );
  ELSIF v_app.leave_type = 'earned' THEN
    v_before := v_bal.earned_total - v_bal.earned_used;
    IF v_before < v_app.total_days THEN
      RAISE EXCEPTION 'Insufficient earned leave balance (% available, % required)', v_before, v_app.total_days;
    END IF;
    v_after := v_before - v_app.total_days;
    UPDATE public.leave_balances SET earned_used = earned_used + v_app.total_days WHERE id = v_bal.id;

    INSERT INTO public.leave_balance_transactions (
      employee_id, leave_application_id, leave_type, year, delta_days, balance_before, balance_after, transaction_type, created_by
    ) VALUES (
      v_app.employee_id, v_app.id, v_app.leave_type, v_year, -v_app.total_days, v_before, v_after, 'APPROVAL_DEDUCTION', v_uid
    );
  ELSE
    -- Unpaid leave: record unpaid days for payroll LOP without deducting paid leave balances
    v_before := v_bal.unpaid_used;
    v_after := v_bal.unpaid_used + v_app.total_days;
    UPDATE public.leave_balances SET unpaid_used = unpaid_used + v_app.total_days WHERE id = v_bal.id;

    INSERT INTO public.leave_balance_transactions (
      employee_id, leave_application_id, leave_type, year, delta_days, balance_before, balance_after, transaction_type, created_by
    ) VALUES (
      v_app.employee_id, v_app.id, v_app.leave_type, v_year, v_app.total_days, v_before, v_after, 'UNPAID_RECORD', v_uid
    );
  END IF;

  UPDATE public.leave_applications
  SET
    status = 'APPROVED',
    reviewer_id = v_uid,
    reviewed_at = now(),
    hr_remarks = NULLIF(trim(COALESCE(p_remarks, '')), '')
  WHERE id = v_app.id
  RETURNING * INTO v_updated;

  IF v_emp.user_id IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_user_id, title, message, type, link_path, metadata)
    VALUES (
      v_emp.user_id,
      'Leave Approved: ' || v_app.application_code,
      'Your ' || v_app.leave_type || ' leave (' || v_app.start_date || ' to ' || v_app.end_date || ', ' || v_app.total_days || ' day(s)) has been approved.',
      'leave_approved',
      '/employee/leaves',
      jsonb_build_object('application_id', v_app.id, 'application_code', v_app.application_code)
    );
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
  VALUES (v_uid, 'APPROVE_LEAVE', 'leave_application', v_app.id::text, jsonb_build_object('application_code', v_app.application_code, 'days', v_app.total_days, 'leave_type', v_app.leave_type));

  RETURN v_updated;
END;
$$;

-- 8.8 Generate Payroll & Payslip (HR Admin only)
CREATE OR REPLACE FUNCTION public.generate_employee_payroll(
  p_employee_id uuid,
  p_month integer,
  p_year integer,
  p_basic numeric DEFAULT NULL,
  p_hra numeric DEFAULT NULL,
  p_allowances numeric DEFAULT NULL,
  p_deductions numeric DEFAULT NULL,
  p_working_days integer DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.payroll
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_dept_name text;
  v_settings public.company_settings;
  v_month_start date;
  v_month_end date;
  v_unpaid_days numeric(5,1) := 0;
  v_app record;
  v_overlap_start date;
  v_overlap_end date;
  v_basic numeric(12,2);
  v_hra numeric(12,2);
  v_allowances numeric(12,2);
  v_deductions numeric(12,2);
  v_working_days integer;
  v_gross numeric(12,2);
  v_lop numeric(12,2);
  v_net numeric(12,2);
  v_payroll public.payroll;
  v_payslip_num text;
BEGIN
  IF NOT public.is_hr_admin() THEN
    RAISE EXCEPTION 'Forbidden: HR Admin privileges required';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found';
  END IF;

  SELECT name INTO v_dept_name FROM public.departments WHERE id = v_emp.department_id;
  SELECT * INTO v_settings FROM public.company_settings WHERE id = 1;

  v_month_start := make_date(p_year, p_month, 1);
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;

  -- Sum approved unpaid leave working days falling within this payroll month
  FOR v_app IN
    SELECT start_date, end_date, is_half_day
    FROM public.leave_applications
    WHERE employee_id = p_employee_id
      AND status = 'APPROVED'
      AND leave_type = 'unpaid'
      AND daterange(start_date, end_date, '[]') && daterange(v_month_start, v_month_end, '[]')
  LOOP
    v_overlap_start := GREATEST(v_app.start_date, v_month_start);
    v_overlap_end := LEAST(v_app.end_date, v_month_end);
    v_unpaid_days := v_unpaid_days + public.calculate_leave_working_days(v_overlap_start, v_overlap_end, v_app.is_half_day);
  END LOOP;

  v_basic := COALESCE(p_basic, v_emp.base_salary, 0);
  v_hra := COALESCE(p_hra, v_emp.hra, 0);
  v_allowances := COALESCE(p_allowances, v_emp.allowances, 0);
  v_deductions := COALESCE(p_deductions, v_emp.default_deductions, 0);
  v_working_days := GREATEST(COALESCE(p_working_days, v_settings.default_payroll_working_days, 22), 1);

  v_gross := ROUND(v_basic + v_hra + v_allowances, 2);
  v_lop := ROUND((v_gross / v_working_days) * v_unpaid_days, 2);
  v_net := GREATEST(ROUND(v_gross - v_deductions - v_lop, 2), 0);

  INSERT INTO public.payroll (
    employee_id, pay_month, pay_year, working_days, unpaid_leave_days,
    basic_salary, hra, allowances, gross_salary, deductions, lop_amount, net_salary,
    status, notes, generated_by, generated_at
  ) VALUES (
    p_employee_id, p_month, p_year, v_working_days, v_unpaid_days,
    v_basic, v_hra, v_allowances, v_gross, v_deductions, v_lop, v_net,
    'published', p_notes, v_uid, now()
  )
  ON CONFLICT (employee_id, pay_month, pay_year) DO UPDATE SET
    working_days = EXCLUDED.working_days,
    unpaid_leave_days = EXCLUDED.unpaid_leave_days,
    basic_salary = EXCLUDED.basic_salary,
    hra = EXCLUDED.hra,
    allowances = EXCLUDED.allowances,
    gross_salary = EXCLUDED.gross_salary,
    deductions = EXCLUDED.deductions,
    lop_amount = EXCLUDED.lop_amount,
    net_salary = EXCLUDED.net_salary,
    status = 'published',
    notes = EXCLUDED.notes,
    generated_by = EXCLUDED.generated_by,
    generated_at = now()
  RETURNING * INTO v_payroll;

  v_payslip_num := 'PSL-' || p_year::text || lpad(p_month::text, 2, '0') || '-' || lpad(nextval('public.payslip_num_seq')::text, 4, '0');

  INSERT INTO public.payslips (
    payroll_id, payslip_number, employee_id, pay_month, pay_year, snapshot_data, published_at
  ) VALUES (
    v_payroll.id,
    v_payslip_num,
    p_employee_id,
    p_month,
    p_year,
    jsonb_build_object(
      'company_name', v_settings.company_name,
      'company_logo_url', v_settings.company_logo_url,
      'currency_symbol', v_settings.currency_symbol,
      'currency_code', v_settings.currency_code,
      'employee_code', v_emp.employee_code,
      'employee_name', v_emp.full_name,
      'employee_email', v_emp.email,
      'department', COALESCE(v_dept_name, 'General'),
      'designation', v_emp.designation,
      'pay_month', p_month,
      'pay_year', p_year,
      'working_days', v_working_days,
      'unpaid_leave_days', v_unpaid_days,
      'basic_salary', v_basic,
      'hra', v_hra,
      'allowances', v_allowances,
      'gross_salary', v_gross,
      'deductions', v_deductions,
      'lop_amount', v_lop,
      'net_salary', v_net,
      'generated_at', now()
    ),
    now()
  )
  ON CONFLICT (payroll_id) DO UPDATE SET
    snapshot_data = EXCLUDED.snapshot_data,
    published_at = now();

  IF v_emp.user_id IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_user_id, title, message, type, link_path, metadata)
    VALUES (
      v_emp.user_id,
      'Payslip Published (' || to_char(v_month_start, 'Mon YYYY') || ')',
      'Your payslip for ' || to_char(v_month_start, 'Month YYYY') || ' is now available to view and download.',
      'payroll_published',
      '/employee/payslips',
      jsonb_build_object('payroll_id', v_payroll.id, 'month', p_month, 'year', p_year)
    );
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
  VALUES (v_uid, 'GENERATE_PAYROLL', 'payroll', v_payroll.id::text, jsonb_build_object('employee_id', p_employee_id, 'month', p_month, 'year', p_year, 'net_salary', v_net));

  RETURN v_payroll;
END;
$$;
