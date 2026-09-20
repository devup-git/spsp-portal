-- ─────────────────────────────────────────────────────────────────────────────
-- SPSP Migration 002: Add email_sent tracking, cohort, and duplicate support
-- Run this SQL in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Add email_sent tracking to certificates table
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS email_sent BOOLEAN DEFAULT FALSE;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS email_sent_at TIMESTAMPTZ;

-- 2. Add cohort column to certificates table
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS cohort TEXT;

-- 3. Create indexes for new columns
CREATE INDEX IF NOT EXISTS idx_certificates_email_sent ON certificates (email_sent);
CREATE INDEX IF NOT EXISTS idx_certificates_cohort ON certificates (cohort);
CREATE INDEX IF NOT EXISTS idx_certificates_full_name_lower ON certificates (lower(full_name));

-- 4. Backfill cohort from existing issue_date data
-- Format: "September 2026 National Induction"
UPDATE certificates
SET cohort = 
  CASE 
    WHEN issue_date IS NOT NULL THEN
      to_char(issue_date::date, 'FMMonth YYYY') || ' National Induction'
    ELSE
      to_char(COALESCE(created_at, now())::date, 'FMMonth YYYY') || ' National Induction'
  END
WHERE cohort IS NULL;

-- 5. Batch serial allocation function
-- Returns the next N serials atomically for a category+year
CREATE OR REPLACE FUNCTION next_certificate_serial_batch(
  p_category_code TEXT,
  p_year INTEGER,
  p_count INTEGER DEFAULT 1
) RETURNS INTEGER AS $$
DECLARE
  v_max_vc INTEGER := 0;
  v_max_mn INTEGER := 0;
  v_vc_pattern TEXT;
  v_mn_pattern TEXT;
  v_max INTEGER;
BEGIN
  v_vc_pattern := 'SPSP-' || p_category_code || '-' || p_year || '-%';
  v_mn_pattern := 'SPSP/' || p_category_code || '/' || p_year || '/%';
  
  -- Advisory transaction lock prevents concurrent serial generation
  PERFORM pg_advisory_xact_lock(hashtext(v_vc_pattern));
  
  SELECT COALESCE(MAX(
    CASE 
      WHEN split_part(verification_code, '-', 4) ~ '^\d+$' 
      THEN CAST(split_part(verification_code, '-', 4) AS INTEGER)
      ELSE 0 
    END
  ), 0) INTO v_max_vc
  FROM certificates
  WHERE verification_code LIKE v_vc_pattern;
  
  SELECT COALESCE(MAX(
    CASE 
      WHEN split_part(membership_number, '/', 4) ~ '^\d+$' 
      THEN CAST(split_part(membership_number, '/', 4) AS INTEGER)
      ELSE 0 
    END
  ), 0) INTO v_max_mn
  FROM certificates
  WHERE membership_number LIKE v_mn_pattern;
  
  v_max := GREATEST(v_max_vc, v_max_mn);
  
  -- Return the FIRST serial in the reserved range
  -- Caller gets serials: v_max+1 through v_max+p_count
  RETURN v_max + 1;
END;
$$ LANGUAGE plpgsql;
