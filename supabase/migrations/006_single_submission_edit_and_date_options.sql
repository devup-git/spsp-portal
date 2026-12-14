-- ─────────────────────────────────────────────────────────────────────────────
-- SPSP Migration 006: Single-Submission Edit Tokens & Applicant Date Confirmation
-- Run this SQL in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Upgrade `membership_applications` with edit_token & admin-approved date options flow
ALTER TABLE membership_applications
  ADD COLUMN IF NOT EXISTS edit_token UUID NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS idx_membership_apps_edit_token
  ON membership_applications (edit_token);

ALTER TABLE membership_applications
  ADD COLUMN IF NOT EXISTS date_confirmation_token UUID;

CREATE UNIQUE INDEX IF NOT EXISTS idx_membership_apps_date_token
  ON membership_applications (date_confirmation_token)
  WHERE date_confirmation_token IS NOT NULL;

ALTER TABLE membership_applications
  ADD COLUMN IF NOT EXISTS available_date_options JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE membership_applications
  ADD COLUMN IF NOT EXISTS confirmed_date TEXT;

ALTER TABLE membership_applications
  ADD COLUMN IF NOT EXISTS date_confirmed_at TIMESTAMPTZ;

ALTER TABLE membership_applications
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

-- Replace status CHECK constraint to include 'approved' and 'date_confirmed'
DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'membership_applications'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%payment_verified%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE membership_applications DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE membership_applications
  DROP CONSTRAINT IF EXISTS membership_applications_status_check;

ALTER TABLE membership_applications
  ADD CONSTRAINT membership_applications_status_check
  CHECK (status IN ('pending', 'approved', 'payment_verified', 'date_confirmed', 'training_scheduled', 'inducted', 'declined'));

-- Prevent duplicate active applications per email when clean
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS idx_membership_apps_unique_active_email
    ON membership_applications (lower(trim(email)))
    WHERE status <> 'declined';
EXCEPTION
  WHEN unique_violation THEN
    NULL;
END $$;

-- 2. Add `edit_token` to `inductee_submissions`, `hardcopy_orders`, `certificate_requests`, `conference_participants`
ALTER TABLE inductee_submissions
  ADD COLUMN IF NOT EXISTS edit_token UUID NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS idx_inductees_edit_token
  ON inductee_submissions (edit_token);

ALTER TABLE hardcopy_orders
  ADD COLUMN IF NOT EXISTS edit_token UUID NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS idx_hardcopy_orders_edit_token
  ON hardcopy_orders (edit_token);

ALTER TABLE certificate_requests
  ADD COLUMN IF NOT EXISTS edit_token UUID NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS idx_cert_requests_edit_token
  ON certificate_requests (edit_token);

ALTER TABLE conference_participants
  ADD COLUMN IF NOT EXISTS edit_token UUID NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS idx_conference_participants_edit_token
  ON conference_participants (edit_token);
