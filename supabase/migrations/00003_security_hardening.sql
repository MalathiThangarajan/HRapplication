
-- ============================================================================
-- NexusHR - Security Hardening Migration
-- Migration 00003: Function Search Paths and Execution Permissions
-- ============================================================================
-- IMPORTANT:
-- Run this only AFTER migration 00002 has been reviewed and executed.
-- This migration does not recreate or delete existing tables or data.
-- ============================================================================

-- ============================================================================
-- 1. HARDEN FUNCTION SEARCH PATHS
-- ============================================================================
-- SECURITY DEFINER functions should not trust schemas supplied through
-- the caller's search_path. All application objects in these functions
-- are explicitly schema-qualified.

ALTER FUNCTION public.is_hr_admin()
SET search_path = '';

ALTER FUNCTION public.current_employee_id()
SET search_path = '';

ALTER FUNCTION public.get_my_manager_info()
SET search_path = '';

ALTER FUNCTION public.ensure_leave_balance(uuid, integer)
SET search_path = '';

ALTER FUNCTION public.calculate_leave_working_days(date, date, boolean)
SET search_path = '';

ALTER FUNCTION public.handle_new_user()
SET search_path = '';

ALTER FUNCTION public.update_employee_self_profile(text, text, text, text, text)
SET search_path = '';

ALTER FUNCTION public.provision_employee_record(
  text, text, text, uuid, text, date, uuid,
  public.employment_status, numeric, numeric, numeric, numeric, text
)
SET search_path = '';

ALTER FUNCTION public.assign_user_role(uuid, public.app_role)
SET search_path = '';

ALTER FUNCTION public.attendance_check_in()
SET search_path = '';

ALTER FUNCTION public.attendance_check_out()
SET search_path = '';

ALTER FUNCTION public.submit_leave_application(
  public.leave_type, date, date, boolean, text, text, text
)
SET search_path = '';

ALTER FUNCTION public.review_leave_application(
  uuid, public.leave_status, text
)
SET search_path = '';

ALTER FUNCTION public.generate_employee_payroll(
  uuid, integer, integer, numeric, numeric, numeric,
  numeric, integer, text
)
SET search_path = '';

ALTER FUNCTION public.set_updated_at()
SET search_path = '';

-- ============================================================================
-- 2. REMOVE DEFAULT PUBLIC EXECUTION PERMISSIONS
-- ============================================================================
-- PostgreSQL functions can otherwise be executable by PUBLIC by default.
-- Remove those permissions and grant only the permissions required below.

REVOKE ALL ON FUNCTION public.is_hr_admin()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.current_employee_id()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.get_my_manager_info()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.ensure_leave_balance(uuid, integer)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.calculate_leave_working_days(date, date, boolean)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.handle_new_user()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.update_employee_self_profile(text, text, text, text, text)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.provision_employee_record(
  text, text, text, uuid, text, date, uuid,
  public.employment_status, numeric, numeric, numeric, numeric, text
)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.assign_user_role(uuid, public.app_role)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.attendance_check_in()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.attendance_check_out()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_leave_application(
  public.leave_type, date, date, boolean, text, text, text
)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.review_leave_application(
  uuid, public.leave_status, text
)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.generate_employee_payroll(
  uuid, integer, integer, numeric, numeric, numeric,
  numeric, integer, text
)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.set_updated_at()
FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. GRANT AUTHENTICATED USERS ACCESS TO REQUIRED SECURITY HELPERS
-- ============================================================================
-- These functions are used by authenticated RLS policies and application
-- features. They do not grant users direct access to protected tables.

GRANT EXECUTE ON FUNCTION public.is_hr_admin()
TO authenticated;

GRANT EXECUTE ON FUNCTION public.current_employee_id()
TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_my_manager_info()
TO authenticated;

-- ============================================================================
-- 4. GRANT AUTHENTICATED USERS ACCESS TO APPLICATION RPCs
-- ============================================================================
-- Each RPC must still perform its own authentication and authorization checks.

GRANT EXECUTE ON FUNCTION public.update_employee_self_profile(
  text, text, text, text, text
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.provision_employee_record(
  text, text, text, uuid, text, date, uuid,
  public.employment_status, numeric, numeric, numeric, numeric, text
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.assign_user_role(
  uuid, public.app_role
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.attendance_check_in()
TO authenticated;

GRANT EXECUTE ON FUNCTION public.attendance_check_out()
TO authenticated;

GRANT EXECUTE ON FUNCTION public.submit_leave_application(
  public.leave_type, date, date, boolean, text, text, text
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.review_leave_application(
  uuid, public.leave_status, text
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.generate_employee_payroll(
  uuid, integer, integer, numeric, numeric, numeric,
  numeric, integer, text
)
TO authenticated;

-- ============================================================================
-- 5. INTERNAL FUNCTIONS
-- ============================================================================
-- ensure_leave_balance(), calculate_leave_working_days(),
-- handle_new_user(), and set_updated_at() are intentionally not granted
-- directly to authenticated or anonymous users.
--
-- Their owning database role can still invoke them from the appropriate
-- SECURITY DEFINER functions and triggers.

-- ============================================================================
-- 6. VERIFY FUNCTION SECURITY SETTINGS
-- ============================================================================
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  p.prosecdef AS security_definer,
  p.proconfig AS function_settings
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_hr_admin',
    'current_employee_id',
    'get_my_manager_info',
    'ensure_leave_balance',
    'calculate_leave_working_days',
    'handle_new_user',
    'update_employee_self_profile',
    'provision_employee_record',
    'assign_user_role',
    'attendance_check_in',
    'attendance_check_out',
    'submit_leave_application',
    'review_leave_application',
    'generate_employee_payroll'
  )
ORDER BY p.proname;

-- ============================================================================
-- END OF MIGRATION 00003
-- ============================================================================
