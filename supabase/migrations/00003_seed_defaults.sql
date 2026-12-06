-- ============================================================================
-- NexusHR - Migration 00003: Default Seed Configuration & Policies
-- ============================================================================

-- 1. Default Company Settings
INSERT INTO public.company_settings (
  id,
  company_name,
  company_email,
  timezone,
  work_start_time,
  work_end_time,
  half_day_hours,
  full_day_hours,
  weekend_days,
  holidays,
  allow_past_leave_days,
  allow_half_day_leave,
  default_payroll_working_days,
  currency_symbol,
  currency_code
) VALUES (
  1,
  'NexusHR Technologies',
  'hr@nexushr.example.com',
  'Asia/Kolkata',
  '09:30:00',
  '18:30:00',
  4.00,
  8.00,
  ARRAY[0, 6],
  '[
    {"date": "2026-01-01", "name": "New Year Day"},
    {"date": "2026-01-26", "name": "Republic Day"},
    {"date": "2026-05-01", "name": "International Workers Day"},
    {"date": "2026-08-15", "name": "Independence Day"},
    {"date": "2026-10-02", "name": "Gandhi Jayanti"},
    {"date": "2026-12-25", "name": "Christmas Day"}
  ]'::jsonb,
  7,
  true,
  22,
  '$',
  'USD'
)
ON CONFLICT (id) DO NOTHING;

-- 2. Default Departments
INSERT INTO public.departments (name, code, description) VALUES
  ('Engineering', 'ENG', 'Software development, infrastructure, and QA teams'),
  ('Human Resources', 'HR', 'People operations, talent acquisition, and payroll'),
  ('Product & Design', 'PROD', 'Product management, UX research, and visual design'),
  ('Finance & Legal', 'FIN', 'Financial planning, accounting, and compliance'),
  ('Operations', 'OPS', 'Business operations, IT support, and workplace management'),
  ('Sales & Marketing', 'SALES', 'Revenue growth, enterprise sales, and brand marketing')
ON CONFLICT (name) DO NOTHING;

-- 3. Default Leave Policies (Configurable by HR Admin)
INSERT INTO public.leave_policies (
  leave_type, display_name, annual_quota, allow_half_day, min_notice_days, max_consecutive_days, carry_forward_limit, is_paid, description
) VALUES
  ('casual', 'Casual Leave', 12.0, true, 0, 5, 0.0, true, 'For planned short personal time off or errands.'),
  ('sick', 'Sick Leave', 12.0, true, 0, 14, 0.0, true, 'For illness, medical recovery, or health appointments.'),
  ('earned', 'Earned Leave', 15.0, true, 3, 21, 10.0, true, 'Annual accrued vacation leave for extended rest.'),
  ('unpaid', 'Unpaid Leave', 0.0, true, 0, 60, 0.0, false, 'Leave without pay; tracked for payroll Loss of Pay (LOP).')
ON CONFLICT (leave_type) DO NOTHING;

-- ============================================================================
-- TRUSTED HR ADMIN PROVISIONING GUIDE (Run manually in Supabase SQL Editor)
-- ============================================================================
-- Never allow self-assignment of hr_admin from the client.
-- After creating your HR Admin user in Supabase Auth (Dashboard -> Authentication -> Users),
-- run the following snippet in the Supabase SQL Editor replacing the email:
--
--   INSERT INTO public.user_roles (user_id, role)
--   SELECT id, 'hr_admin'::public.app_role
--   FROM auth.users
--   WHERE email = 'hr.admin@yourcompany.com'
--   ON CONFLICT (user_id) DO UPDATE SET role = 'hr_admin';
--
-- And ensure they have an employee profile if needed:
--   INSERT INTO public.employees (user_id, full_name, email, department_id, designation, employment_status)
--   SELECT u.id, 'HR Administrator', u.email, d.id, 'HR Director', 'active'
--   FROM auth.users u
--   CROSS JOIN (SELECT id FROM public.departments WHERE code = 'HR' LIMIT 1) d
--   WHERE u.email = 'hr.admin@yourcompany.com'
--   ON CONFLICT (email) DO UPDATE SET user_id = EXCLUDED.user_id;
