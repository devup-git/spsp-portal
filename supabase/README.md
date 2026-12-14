# Supabase Database Migrations — SPSP Production

This directory contains the database schema definitions and SQL migrations for the Society for Peace Studies and Practice (SPSP) National Registry & Certification Engine.

---

## Applying Migrations

### Option 1: Supabase Dashboard (Recommended)
1. Log into your [Supabase Dashboard](https://app.supabase.com).
2. Select your SPSP project.
3. In the left navigation, click on **SQL Editor**.
4. Click **New Query**.
5. Copy the entire contents of [`migrations/001_production_schema.sql`](./migrations/001_production_schema.sql).
6. Paste into the SQL editor and click **Run**.

### Option 2: Supabase CLI
```bash
supabase db push
# or
supabase migration up
```

---

## Schema Overview

### 1. `inductee_submissions`
Replaces the old file-based and storage-based JSON stores for induction registration.
- **Columns**:
  - `id`: UUID primary key (auto-generated)
  - `full_name`: Inductee legal full name
  - `email`: Contact email address
  - `phone`: Contact phone / WhatsApp number
  - `membership_category`: SPSP Category (e.g. `Fellow`, `Full Member`, `Associate Member`, `Student Member`)
  - `photo_url`: Direct URL to inductee passport photograph
  - `cohort`: Induction cohort (default: `2026 National Induction`)
  - `status`: `pending` | `approved` | `declined`
  - `admin_notes`: Secretariat comments or decline rationale
  - `certificate_id`: Foreign key link to issued certificate in `certificates` table
  - `membership_number`: Official SPSP ID assigned upon approval
  - `wants_hard_copy`: Whether applicant requested a physical framed certificate
  - `delivery_address`, `city`, `state`, `delivery_notes`: Dispatch destination details
  - `submitted_at`, `updated_at`: Timestamps

### 2. `hardcopy_orders`
Tracks all physical certificate courier orders across the 36 States and FCT Abuja.
- **Columns**:
  - `id`: UUID primary key
  - `certificate_id`: Certificate reference
  - `verification_code`: Verification code on the certificate
  - `membership_number`: Official SPSP membership number
  - `recipient_name`: Deliveree name
  - `category`: Membership category
  - `delivery_address`, `city`, `state`, `phone`, `delivery_notes`: Destination and contact
  - `fee`: Order fee in NGN (default: `50000`)
  - `payment_status`: `pending_verification` | `paid` (public orders default to `pending_verification` to ensure payment confirmation before dispatch)
  - `dispatch_status`: `pending` | `processing` | `dispatched` | `delivered`
  - `receipt_url`: Payment receipt path (Migration 005)
  - `courier_name`, `tracking_number`: Courier tracking details
  - `fulfilled_at`: Fulfillment archive timestamp set when `delivered` (Migration 005)
  - `created_at`, `updated_at`: Timestamps

### 3. `member_photos`
Stores headshot photo mappings for established members and inductees.
- **Columns**:
  - `id`: UUID primary key
  - `lookup_key`: Verification code or membership ID (unique)
  - `photo_url`: Direct image URL or CDN link
  - `created_at`: Timestamp

### 4. `membership_applications` (Migration 005)
Stores prospective member applications submitted via `/join` with mandatory payment evidence before pre-induction training and next-batch induction.
- **Columns**:
  - `id`: UUID primary key
  - `full_name`, `email`, `phone`: Applicant contact details
  - `membership_category`: `Student Member` | `Associate Member` | `Full Member`
  - `organization`, `qualification_summary`, `city`, `state`: Applicant background
  - `payment_reference`, `payment_date`, `amount_paid`: Payment metadata (tier fee in NGN)
  - `payment_evidence_path`: Private Supabase Storage path under `certificates/application-receipts/`
  - `confirmation_email_sent`, `confirmation_email_sent_at`: Automated interest acknowledgment tracking
  - `training_notified`, `training_notified_at`, `training_batch`: Training & induction batch dispatch tracking
  - `status`: `pending` | `approved` | `payment_verified` | `date_confirmed` | `training_scheduled` | `inducted` | `declined`
  - `edit_token`, `date_confirmation_token`, `available_date_options` (JSONB), `confirmed_date`, `date_confirmed_at`, `approved_at` (Migration 006)
  - `admin_notes`, `inductee_submission_id`, `created_at`, `updated_at`
  - Public forms (`membership_applications`, `inductee_submissions`, `hardcopy_orders`, `certificate_requests`, `conference_participants`) each carry an `edit_token` (Migration 006) to prevent duplicate submissions and support token-scoped edits.

### 5. Atomic Serial Number Functions (`next_certificate_serial`, `next_conference_serial`)
```sql
SELECT next_certificate_serial('FM', 2026);
SELECT next_conference_serial('SPSP-CONF-');
```
Uses PostgreSQL transaction advisory locks (`pg_advisory_xact_lock`) scoped to the category/year or conference prefix to eliminate concurrent serial collisions.

### 6. Security & RLS
All tables have Row Level Security enabled. Public writes to `membership_applications` go through the Express API (`POST /api/membership-applications`) so payment evidence validation and storage upload occur before row creation; direct table access is restricted to `service_role`.

---

## Production Environment Checklist (Vercel)

Ensure these variables are set in your Vercel Project Settings (`Settings -> Environment Variables`):

| Variable | Description |
|---|---|
| `SUPABASE_URL` | Your Supabase project URL (`https://xyz.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase backend service role key |
| `SUPABASE_ANON_KEY` | Supabase client anon key |
| `APP_URL` | Canonical public URL (e.g. `https://spsp.org.ng` or Vercel URL) |
| `SMTP_HOST` | Outgoing SMTP mail server |
| `SMTP_PORT` | SMTP port (`465` for SSL, `587` for TLS) |
| `SMTP_USER` | SMTP username |
| `SMTP_PASS` | SMTP password |
| `SMTP_FROM` | Sender address (e.g. `"SPSP Secretariat" <certificates@spsp.org.ng>`) |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | TLS strict check (defaults to `true` in production) |
