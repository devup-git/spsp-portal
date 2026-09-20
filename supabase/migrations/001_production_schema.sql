-- ─────────────────────────────────────────────────────────────────────────────
-- SPSP Production Database Schema Migration
-- Run this SQL in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Inductee Submissions Table
CREATE TABLE IF NOT EXISTS inductee_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  membership_category TEXT NOT NULL,
  photo_url TEXT,
  cohort TEXT DEFAULT '2026 National Induction',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  admin_notes TEXT,
  certificate_id UUID,
  membership_number TEXT,
  wants_hard_copy BOOLEAN DEFAULT false,
  delivery_address TEXT,
  city TEXT,
  state TEXT,
  delivery_notes TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Hardcopy Certificate Orders Table
CREATE TABLE IF NOT EXISTS hardcopy_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id UUID,
  verification_code TEXT,
  membership_number TEXT,
  recipient_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Member',
  delivery_address TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  phone TEXT NOT NULL,
  delivery_notes TEXT,
  fee INTEGER NOT NULL DEFAULT 50000,
  payment_status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK (payment_status IN ('paid', 'pending_verification')),
  dispatch_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (dispatch_status IN ('pending', 'processing', 'dispatched', 'delivered')),
  courier_name TEXT,
  tracking_number TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Member Photos Lookup Table
CREATE TABLE IF NOT EXISTS member_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lookup_key TEXT NOT NULL UNIQUE,
  photo_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Ensure photo_url column on certificates
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS photo_url TEXT;

-- 5. Indexes for fast queries
CREATE INDEX IF NOT EXISTS idx_inductees_status ON inductee_submissions (status);
CREATE INDEX IF NOT EXISTS idx_inductees_email ON inductee_submissions (email);
CREATE INDEX IF NOT EXISTS idx_hardcopy_orders_status ON hardcopy_orders (payment_status, dispatch_status);
CREATE INDEX IF NOT EXISTS idx_member_photos_key ON member_photos (lookup_key);

-- 6. Atomic Certificate Serial Function
CREATE OR REPLACE FUNCTION next_certificate_serial(
  p_category_code TEXT,
  p_year INTEGER
) RETURNS INTEGER AS $$
DECLARE
  v_max_vc INTEGER := 0;
  v_max_mn INTEGER := 0;
  v_vc_pattern TEXT;
  v_mn_pattern TEXT;
BEGIN
  v_vc_pattern := 'SPSP-' || p_category_code || '-' || p_year || '-%';
  v_mn_pattern := 'SPSP/' || p_category_code || '/' || p_year || '/%';
  
  -- Advisory transaction lock prevents concurrent serial generation for the same category+year
  PERFORM pg_advisory_xact_lock(hashtext(v_vc_pattern));
  
  -- Max from verification_code
  SELECT COALESCE(MAX(
    CASE 
      WHEN split_part(verification_code, '-', 4) ~ '^\d+$' 
      THEN CAST(split_part(verification_code, '-', 4) AS INTEGER)
      ELSE 0 
    END
  ), 0) INTO v_max_vc
  FROM certificates
  WHERE verification_code LIKE v_vc_pattern;
  
  -- Max from membership_number
  SELECT COALESCE(MAX(
    CASE 
      WHEN split_part(membership_number, '/', 4) ~ '^\d+$' 
      THEN CAST(split_part(membership_number, '/', 4) AS INTEGER)
      ELSE 0 
    END
  ), 0) INTO v_max_mn
  FROM certificates
  WHERE membership_number LIKE v_mn_pattern;
  
  RETURN GREATEST(v_max_vc, v_max_mn) + 1;
END;
$$ LANGUAGE plpgsql;

-- 7. Enable Row Level Security & Service Role Policies
ALTER TABLE inductee_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hardcopy_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_photos ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'inductee_submissions' AND policyname = 'Service role access on inductee_submissions'
  ) THEN
    CREATE POLICY "Service role access on inductee_submissions" ON inductee_submissions FOR ALL USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'hardcopy_orders' AND policyname = 'Service role access on hardcopy_orders'
  ) THEN
    CREATE POLICY "Service role access on hardcopy_orders" ON hardcopy_orders FOR ALL USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'member_photos' AND policyname = 'Service role access on member_photos'
  ) THEN
    CREATE POLICY "Service role access on member_photos" ON member_photos FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 8. Conference Participants Table (Participation Certificates)
CREATE TABLE IF NOT EXISTS conference_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT,
  paper_title TEXT NOT NULL,
  institution TEXT,
  verification_code TEXT UNIQUE NOT NULL,
  verification_url TEXT NOT NULL,
  pdf_url TEXT,
  download_token TEXT UNIQUE NOT NULL,
  email_sent BOOLEAN DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conf_participants_download_token 
  ON conference_participants (download_token);

CREATE INDEX IF NOT EXISTS idx_conf_participants_verification_code 
  ON conference_participants (verification_code);

ALTER TABLE conference_participants ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'conference_participants' AND policyname = 'Service role access on conference_participants'
  ) THEN
    CREATE POLICY "Service role access on conference_participants" ON conference_participants FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;

