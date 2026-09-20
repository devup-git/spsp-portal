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
  - `dispatchStatus`: `pending` | `processing` | `dispatched` | `delivered`
  - `courier_name`, `tracking_number`: Courier tracking details
  - `created_at`, `updated_at`: Timestamps

### 3. `member_photos`
Stores headshot photo mappings for established members and inductees.
- **Columns**:
  - `id`: UUID primary key
  - `lookup_key`: Verification code or membership ID (unique)
  - `photo_url`: Direct image URL or CDN link
  - `created_at`: Timestamp

### 4. Atomic Serial Number Function (`next_certificate_serial`)
```sql
SELECT next_certificate_serial('FM', 2026);
```
Uses a PostgreSQL transaction advisory lock (`pg_advisory_xact_lock`) scoped to the specific category code and year. This completely eliminates race conditions where concurrent requests could issue duplicate serial numbers.

### 5. Security & RLS
All tables have Row Level Security enabled. Policies allow full access to the backend `service_role` key while preventing public direct manipulation.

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
