
-- ============================================================================
-- NexusHR - Migration 00003: Default Seed Configuration & Policies
-- Database: Supabase PostgreSQL
-- Purpose: Insert default company settings, departments and leave policies
-- ============================================================================

-- ============================================================================
-- 1. DEFAULT COMPANY SETTINGS
-- ============================================================================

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
)
VALUES (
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
        {"date": "2027-01-01", "name": "New Year Day"},
        {"date": "2027-01-26", "name": "Republic Day"},
        {"date": "2027-05-01", "name": "International Workers Day"},
        {"date": "2027-08-15", "name": "Independence Day"},
        {"date": "2027-10-02", "name": "Gandhi Jayanti"},
        {"date": "2027-12-25", "name": "Christmas Day"}
    ]'::jsonb,
    7,
    true,
    22,
    '₹',
    'INR'
)
ON CONFLICT (id) DO NOTHING;


-- ============================================================================
-- 2. DEFAULT DEPARTMENTS
-- ============================================================================

INSERT INTO public.departments (
    name,
    code,
    description
)
VALUES
(
    'Engineering',
    'ENG',
    'Software development, infrastructure, and quality assurance teams'
),
(
    'Human Resources',
    'HR',
    'People operations, recruitment, employee relations, and payroll'
),
(
    'Product & Design',
    'PROD',
    'Product management, UX research, and visual design'
),
(
    'Finance & Legal',
    'FIN',
    'Financial planning, accounting, and legal compliance'
),
(
    'Operations',
    'OPS',
    'Business operations, IT support, and workplace management'
),
(
    'Sales & Marketing',
    'SALES',
    'Business development, sales, and marketing operations'
)
ON CONFLICT (name) DO NOTHING;


-- ============================================================================
-- 3. DEFAULT LEAVE POLICIES
-- ============================================================================

INSERT INTO public.leave_policies (
    leave_type,
    display_name,
    annual_quota,
    allow_half_day,
    min_notice_days,
    max_consecutive_days,
    carry_forward_limit,
    is_paid,
    description
)
VALUES
(
    'casual',
    'Casual Leave',
    12.0,
    true,
    0,
    5,
    0.0,
    true,
    'For planned personal time off and short personal commitments.'
),
(
    'sick',
    'Sick Leave',
    12.0,
    true,
    0,
    14,
    0.0,
    true,
    'For illness, medical recovery, and health-related appointments.'
),
(
    'earned',
    'Earned Leave',
    15.0,
    true,
    3,
    21,
    10.0,
    true,
    'Annual earned vacation leave for extended rest and personal time.'
),
(
    'unpaid',
    'Unpaid Leave',
    0.0,
    true,
    0,
    60,
    0.0,
    false,
    'Leave without pay. Approved days may be considered for payroll Loss of Pay.'
)
ON CONFLICT (leave_type) DO NOTHING;


-- ============================================================================
-- 4. VERIFICATION QUERIES
-- ============================================================================

-- Verify company settings
SELECT
    id,
    company_name,
    company_email,
    timezone,
    currency_symbol,
    currency_code
FROM public.company_settings
WHERE id = 1;

-- Verify departments
SELECT
    id,
    name,
    code,
    description
FROM public.departments
ORDER BY name;

-- Verify leave policies
SELECT
    leave_type,
    display_name,
    annual_quota,
    is_paid,
    allow_half_day
FROM public.leave_policies
ORDER BY leave_type;


-- ============================================================================
-- END OF MIGRATION 00003
-- ============================================================================
