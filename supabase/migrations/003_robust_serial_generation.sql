-- ─────────────────────────────────────────────────────────────────────────────
-- SPSP Migration 003: Robust Serial Generation & Deduplication
-- Ensures serial generation checks BOTH verification_code AND membership_number
-- Run this SQL in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Atomic Single Certificate Serial Function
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

-- 2. Atomic Batch Certificate Serial Reservation Function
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
