-- ============================================================================
-- NexusHR - Email Tracking Migration
-- Migration 00004: email_logs, email_delivery_events and change-queue triggers
-- ============================================================================
-- Adds NEW objects only. No existing table, column, policy or function is
-- altered. Run after migrations 00001-00003.
--
-- Design notes
--   * email_logs        One row per email to one recipient. The UNIQUE
--                       dedupe_key is what prevents duplicate delivery.
--   * email_delivery_events
--                       Raw provider webhook events (Resend), de-duplicated by
--                       the webhook delivery id.
--   * Triggers queue 'pending' rows ONLY. The send-email Edge Function sends
--     them. The database never calls the provider.
--   * 'accepted' means the provider API accepted the message. It does NOT mean
--     delivered. 'delivered' is set only by a verified provider webhook.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  recipient_email text NOT NULL,
  recipient_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  subject text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending', 'sending', 'accepted', 'delivered', 'delivery_delayed',
      'bounced', 'complained', 'suppressed', 'failed'
    )),
  dedupe_key text NOT NULL,
  provider text NOT NULL DEFAULT 'resend',
  provider_message_id text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  triggered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_email_logs_dedupe UNIQUE (dedupe_key)
);

CREATE TABLE IF NOT EXISTS public.email_delivery_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_log_id uuid REFERENCES public.email_logs(id) ON DELETE CASCADE,
  provider_message_id text NOT NULL,
  provider_event_id text NOT NULL,
  event_type text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_email_delivery_events_provider_event UNIQUE (provider_event_id)
);

CREATE INDEX IF NOT EXISTS idx_email_logs_entity
  ON public.email_logs(entity_type, entity_id, event_type);
CREATE INDEX IF NOT EXISTS idx_email_logs_provider_message
  ON public.email_logs(provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_logs_status_created
  ON public.email_logs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_logs_created
  ON public.email_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_delivery_events_message
  ON public.email_delivery_events(provider_message_id);

DROP TRIGGER IF EXISTS trg_email_logs_updated_at ON public.email_logs;
CREATE TRIGGER trg_email_logs_updated_at
  BEFORE UPDATE ON public.email_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. ROW LEVEL SECURITY
-- ----------------------------------------------------------------------------
-- Only HR Admins can read. Nobody can write through the API: inserts and
-- updates are performed by Edge Functions with the service role (which bypasses
-- RLS) and by the SECURITY DEFINER trigger functions below.
ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_delivery_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR Admin reads email logs" ON public.email_logs;
CREATE POLICY "HR Admin reads email logs"
ON public.email_logs
FOR SELECT
TO authenticated
USING (public.is_hr_admin());

DROP POLICY IF EXISTS "HR Admin reads email delivery events" ON public.email_delivery_events;
CREATE POLICY "HR Admin reads email delivery events"
ON public.email_delivery_events
FOR SELECT
TO authenticated
USING (public.is_hr_admin());

REVOKE ALL ON public.email_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.email_delivery_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.email_logs TO authenticated;
GRANT SELECT ON public.email_delivery_events TO authenticated;
GRANT ALL ON public.email_logs TO service_role;
GRANT ALL ON public.email_delivery_events TO service_role;

-- ----------------------------------------------------------------------------
-- 3. QUEUE TRIGGER: HR-driven employee profile changes
-- ----------------------------------------------------------------------------
-- Fires only when designation, department, reporting manager or name change.
-- Employee self-service edits (phone / address / photo) and the Auth-linking
-- UPDATE of user_id do not match the WHEN clause, so they never send mail.
-- Salary, status and notes changes are intentionally NOT emailed.
CREATE OR REPLACE FUNCTION public.queue_employee_profile_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_changes jsonb := '{}'::jsonb;
  v_old text;
  v_new text;
BEGIN
  -- Only employees who already have a login account, and are still working.
  IF NEW.user_id IS NULL OR NEW.employment_status IN ('inactive', 'terminated') THEN
    RETURN NEW;
  END IF;

  IF NEW.designation IS DISTINCT FROM OLD.designation THEN
    v_changes := v_changes || jsonb_build_object(
      'designation', jsonb_build_object('from', OLD.designation, 'to', NEW.designation)
    );
  END IF;

  IF NEW.department_id IS DISTINCT FROM OLD.department_id THEN
    SELECT name INTO v_old FROM public.departments WHERE id = OLD.department_id;
    SELECT name INTO v_new FROM public.departments WHERE id = NEW.department_id;
    v_changes := v_changes || jsonb_build_object(
      'department', jsonb_build_object('from', v_old, 'to', v_new)
    );
  END IF;

  IF NEW.reporting_manager_id IS DISTINCT FROM OLD.reporting_manager_id THEN
    SELECT full_name INTO v_old FROM public.employees WHERE id = OLD.reporting_manager_id;
    SELECT full_name INTO v_new FROM public.employees WHERE id = NEW.reporting_manager_id;
    v_changes := v_changes || jsonb_build_object(
      'reporting_manager', jsonb_build_object('from', v_old, 'to', v_new)
    );
  END IF;

  IF NEW.full_name IS DISTINCT FROM OLD.full_name THEN
    v_changes := v_changes || jsonb_build_object(
      'full_name', jsonb_build_object('from', OLD.full_name, 'to', NEW.full_name)
    );
  END IF;

  IF v_changes = '{}'::jsonb THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.email_logs (
    event_type, entity_type, entity_id, recipient_email, recipient_user_id,
    status, dedupe_key, metadata, triggered_by
  ) VALUES (
    'employee_profile_updated',
    'employee',
    NEW.id::text,
    lower(NEW.email),
    NEW.user_id,
    'pending',
    'employee_profile_updated:' || NEW.id::text || ':' || md5(NEW.updated_at::text),
    jsonb_build_object('changes', v_changes),
    auth.uid()
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employees_queue_profile_email ON public.employees;
CREATE TRIGGER trg_employees_queue_profile_email
  AFTER UPDATE ON public.employees
  FOR EACH ROW
  WHEN (
    OLD.designation IS DISTINCT FROM NEW.designation
    OR OLD.department_id IS DISTINCT FROM NEW.department_id
    OR OLD.reporting_manager_id IS DISTINCT FROM NEW.reporting_manager_id
    OR OLD.full_name IS DISTINCT FROM NEW.full_name
  )
  EXECUTE FUNCTION public.queue_employee_profile_email();

-- ----------------------------------------------------------------------------
-- 4. QUEUE TRIGGER: HR attendance corrections
-- ----------------------------------------------------------------------------
-- Queues an email only when an HR Admin manually overrides a record
-- (is_manual_override = true, updated_by is an HR Admin) AND a meaningful
-- value actually changed. Re-saving identical values sends nothing. HR notes
-- are never copied into the email.
CREATE OR REPLACE FUNCTION public.queue_attendance_correction_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_emp public.employees;
BEGIN
  IF NOT NEW.is_manual_override OR NEW.updated_by IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.status IS NOT DISTINCT FROM OLD.status
     AND NEW.total_hours IS NOT DISTINCT FROM OLD.total_hours
     AND NEW.check_in_at IS NOT DISTINCT FROM OLD.check_in_at
     AND NEW.check_out_at IS NOT DISTINCT FROM OLD.check_out_at THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = NEW.updated_by AND role = 'hr_admin'
  ) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = NEW.employee_id;

  -- No account yet, or HR edited their own attendance: nothing to notify.
  IF NOT FOUND OR v_emp.user_id IS NULL OR v_emp.user_id = NEW.updated_by THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.email_logs (
    event_type, entity_type, entity_id, recipient_email, recipient_user_id,
    status, dedupe_key, metadata, triggered_by
  ) VALUES (
    'attendance_corrected',
    'attendance',
    NEW.id::text,
    lower(v_emp.email),
    v_emp.user_id,
    'pending',
    'attendance_corrected:' || NEW.id::text || ':' || md5(NEW.updated_at::text),
    jsonb_build_object(
      'employee_id', NEW.employee_id,
      'attendance_date', NEW.attendance_date,
      'status', NEW.status,
      'total_hours', NEW.total_hours
    ),
    NEW.updated_by
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_queue_correction_email ON public.attendance;
CREATE TRIGGER trg_attendance_queue_correction_email
  AFTER INSERT OR UPDATE ON public.attendance
  FOR EACH ROW
  WHEN (NEW.is_manual_override)
  EXECUTE FUNCTION public.queue_attendance_correction_email();

-- ----------------------------------------------------------------------------
-- 5. FUNCTION PERMISSIONS (same hardening pattern as migration 00003)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.queue_employee_profile_email()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.queue_attendance_correction_email()
FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- END OF MIGRATION 00004
-- ============================================================================
