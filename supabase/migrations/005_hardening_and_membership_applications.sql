-- ─────────────────────────────────────────────────────────────────────────────
-- SPSP Migration 005: Schema Hardening, Atomic Conference Serial & Membership Applications
-- Run this SQL in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Idempotent Baseline DDL for `certificates` (for fresh environments)
CREATE TABLE IF NOT EXISTS certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  membership_number TEXT UNIQUE NOT NULL,
  membership_category TEXT NOT NULL,
  admission_date DATE,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expiry_date DATE,
  verification_code TEXT UNIQUE NOT NULL,
  verification_url TEXT NOT NULL,
  pdf_url TEXT,
  photo_url TEXT,
  email TEXT,
  email_sent BOOLEAN DEFAULT FALSE,
  email_sent_at TIMESTAMPTZ,
  cohort TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_certificates_status ON certificates (status);
CREATE INDEX IF NOT EXISTS idx_certificates_category ON certificates (membership_category);
CREATE INDEX IF NOT EXISTS idx_certificates_verification_code ON certificates (verification_code);

-- 2. Upgrade `hardcopy_orders` with dedicated `receipt_url` and `fulfilled_at` archive timestamp
ALTER TABLE hardcopy_orders ADD COLUMN IF NOT EXISTS receipt_url TEXT;
ALTER TABLE hardcopy_orders ADD COLUMN IF NOT EXISTS fulfilled_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_hardcopy_orders_dispatch_created
  ON hardcopy_orders (dispatch_status, created_at DESC);

-- Backfill legacy `[RECEIPT_URL: ...]` tags embedded inside `delivery_notes`
UPDATE hardcopy_orders
SET
  receipt_url = COALESCE(
    receipt_url,
    NULLIF(trim((regexp_match(delivery_notes, '\[RECEIPT_URL:\s*([^\]]+)\]'))[1]), '')
  ),
  delivery_notes = NULLIF(
    trim(regexp_replace(delivery_notes, '\s*\|\s*\[RECEIPT_URL:[^\]]+\]|\[RECEIPT_URL:[^\]]+\]', '', 'g')),
    ''
  )
WHERE delivery_notes ~ '\[RECEIPT_URL:';

-- 3. Atomic Conference Participant Serial Function
CREATE OR REPLACE FUNCTION next_conference_serial(
  p_prefix TEXT DEFAULT 'SPSP-CONF-'
) RETURNS INTEGER AS $$
DECLARE
  v_pattern TEXT;
  v_max_serial INTEGER := 0;
BEGIN
  v_pattern := p_prefix || '%';

  -- Advisory transaction lock prevents concurrent serial collisions on public/bulk registrations
  PERFORM pg_advisory_xact_lock(hashtext('conference_serial:' || p_prefix));

  SELECT COALESCE(MAX(
    CASE
      WHEN verification_code ~ '\d+$'
      THEN CAST((regexp_match(verification_code, '(\d+)$'))[1] AS INTEGER)
      ELSE 0
    END
  ), 0) INTO v_max_serial
  FROM conference_participants
  WHERE verification_code LIKE v_pattern;

  RETURN v_max_serial + 1;
END;
$$ LANGUAGE plpgsql;

-- 4. Prospective Member Applications Table (`/join` public intake + training/induction pipeline)
CREATE TABLE IF NOT EXISTS membership_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  membership_category TEXT NOT NULL
    CHECK (membership_category IN ('Student Member', 'Associate Member', 'Full Member')),
  organization TEXT,
  qualification_summary TEXT,
  city TEXT,
  state TEXT,
  payment_reference TEXT,
  payment_date TEXT,
  amount_paid INTEGER,
  payment_evidence_path TEXT NOT NULL,
  confirmation_email_sent BOOLEAN NOT NULL DEFAULT FALSE,
  confirmation_email_sent_at TIMESTAMPTZ,
  training_notified BOOLEAN NOT NULL DEFAULT FALSE,
  training_notified_at TIMESTAMPTZ,
  training_batch TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'payment_verified', 'training_scheduled', 'inducted', 'declined')),
  admin_notes TEXT,
  inductee_submission_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_membership_apps_status ON membership_applications (status);
CREATE INDEX IF NOT EXISTS idx_membership_apps_email ON membership_applications (email);
CREATE INDEX IF NOT EXISTS idx_membership_apps_batch ON membership_applications (training_batch);
CREATE INDEX IF NOT EXISTS idx_membership_apps_created_at ON membership_applications (created_at DESC);

ALTER TABLE membership_applications ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'membership_applications'
      AND policyname = 'Service role full access on membership_applications'
  ) THEN
    CREATE POLICY "Service role full access on membership_applications"
      ON membership_applications
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
