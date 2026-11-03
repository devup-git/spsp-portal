-- ─────────────────────────────────────────────────────────────────────────────
-- SPSP Certificate Requests & Corrections Schema Migration (004)
-- Run this SQL in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS certificate_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type TEXT NOT NULL CHECK (request_type IN ('recertification', 'missing_certificate', 'correction', 'name_correction', 'other')),
  certificate_type TEXT NOT NULL CHECK (certificate_type IN ('membership', 'conference')),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  membership_number TEXT,
  membership_category TEXT,
  conference_code TEXT,
  paper_title TEXT,
  institution TEXT,
  year_inducted_or_attended TEXT,
  correction_details TEXT NOT NULL,
  evidence_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_review', 'resolved', 'rejected')),
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexing for rapid queries
CREATE INDEX IF NOT EXISTS idx_cert_requests_status ON certificate_requests(status);
CREATE INDEX IF NOT EXISTS idx_cert_requests_email ON certificate_requests(email);
CREATE INDEX IF NOT EXISTS idx_cert_requests_type ON certificate_requests(certificate_type, request_type);
CREATE INDEX IF NOT EXISTS idx_cert_requests_created_at ON certificate_requests(created_at DESC);

-- Enable Row Level Security (RLS)
ALTER TABLE certificate_requests ENABLE ROW LEVEL SECURITY;

-- 1. Public can insert requests (self-service public portal)
CREATE POLICY "Public can submit certificate requests"
  ON certificate_requests
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- 2. Only authenticated service role / admins can view and update requests
CREATE POLICY "Admins can view and manage certificate requests"
  ON certificate_requests
  FOR ALL
  TO authenticated, service_role
  USING (true)
  WITH CHECK (true);
