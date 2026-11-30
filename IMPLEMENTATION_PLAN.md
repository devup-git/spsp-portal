# IMPLEMENTATION_PLAN.md — Platform Hardening (P0–P2) & Prospective Member Application Portal

> **Mode:** Stage A (Plan Only) — Strict architectural alignment with [CODEBASE_CONTEXT.md](./CODEBASE_CONTEXT.md).  
> **Code Changes Made in Stage A:** None. Implementation begins only after explicit `"APPROVED"` confirmation.

---

## 1. Objective & Scope Guardrails

### In Scope
1. **P0 Security & Access Control Hardening:**
   - Enforce admin authorization server-side via an environment-driven allowlist (`ADMIN_EMAILS`) and `requireAdmin` middleware, replacing hardcoded frontend-only `rextofiz@gmail.com` checks via an authenticated `/api/auth/me` capability endpoint.
   - Lock down private payment receipts and storage catch-all routes (`GET /api/orders/receipt/:filename`, `GET /api/storage/certificates/*path`) behind `requireAdmin`, serving receipts to admins via authenticated blob fetch or short-lived signed URLs.
   - Fix the unauthenticated `fetch` call in `Certificates.tsx` (`handleRegenerateSingle`).
2. **P1 Serverless Reliability & Data Integrity Fixes:**
   - Replace unawaited fire-and-forget email promises/IIFEs with awaited bounded execution across `certificates.ts`, `inductees.ts`, and `conference.ts` so Vercel serverless functions do not freeze before SMTP delivery and DB status updates finish.
   - Eliminate Supabase PostgREST's silent 1,000-row cap via shared cursor-paginated row fetching (`fetchAllRows`), wire `invalidateStatsCache()` on all certificate mutations, and fix React Query key invalidation in `Inductees.tsx`.
   - Add an atomic PostgreSQL serial RPC (`next_conference_serial`) using `pg_advisory_xact_lock`, propagate `cohort` and `email_sent` updates during inductee approval, sanitize `.or()` PostgREST filter strings, and remove the read-only/ephemeral disk fallback in `requests.ts`.
3. **P2 Contracts, Schema Hygiene, Modularization & Automated Tests:**
   - Reconcile `lib/api-spec/openapi.yaml` with `lib/api-zod` and regenerate `@workspace/api-client-react` cleanly without losing existing fields.
   - Add idempotent `certificates` baseline DDL, move `hardcopy_orders.receipt_url` out of `delivery_notes` into a real column, and archive `delivered` orders with `fulfilled_at` instead of permanent deletion.
   - Decompose `BulkGenerate.tsx` and `Certificates.tsx` into focused modules/modals, replace `window.confirm`/`prompt` with shadcn `Dialog`/`AlertDialog`, align `CertificateRequests.tsx` and `TablePagination.tsx` to the light `AdminLayout` palette, and add a `node:test` + `tsx` automated test suite.
4. **New Public Prospective Member Application & Payment Evidence Portal (`/join` & `/apply`):**
   - Create a public registration page where prospective members select a membership tier, fill personal/professional details, **must upload payment evidence (image or PDF)** before submitting, and automatically receive an acknowledgment confirmation email stating their interest is received and they will be notified of pre-induction training and subsequent induction in the next batch.
   - Add an admin review queue (`/admin/applications`) where the Secretariat verifies payment evidence, dispatches training & induction batch notifications (single and bulk), and optionally converts verified applicants into `inductee_submissions` for the next cohort.

### Out of Scope
- Integrating an online payment gateway (Paystack/Flutterwave); bank transfer + uploaded payment evidence slip remains the workflow, matching existing `hardcopy_orders`.
- Migrating hosting away from Vercel/Supabase or upgrading React, Vite, Express, or Tailwind major versions.
- Changing PDF certificate artwork, coordinate layouts, or fonts in `certGen.ts` / `confCertGen.ts`.
- Implementing multi-role RBAC beyond `admin` vs `public/conference-registrant` (`ADMIN_EMAILS`).

### Open Questions
1. **Fee Display on `/join`:** Should the prospective member application page display a single application/induction fee, tier-specific fees (Student / Associate / Full / Fellow / Institutional), or display only the First Bank transfer details (`2009241840`, *Society for Peace Studies and Practice*) with instructions to upload the payment slip?
2. **Admin Email Allowlist (`ADMIN_EMAILS`):** Should `ADMIN_EMAILS` default to `rextofiz@gmail.com` when unset, and are there additional Secretariat email addresses to include?
3. **Hardcopy Delivered Orders Policy:** Confirm replacing permanent deletion on `dispatchStatus === "delivered"` with retaining archived rows (`dispatch_status = 'delivered'`, `fulfilled_at` timestamp, filterable out of the active queue by default while keeping `DELETE` for stale/cancelled orders).
4. **Prospective Member Category Options:** Should `Honorary Fellow` be omitted from self-application on `/join` (since Honorary Fellowships are typically conferred by Council), leaving `Student Member`, `Associate Member`, `Full Member`, `Fellow`, and `Institutional Member`?

---

## 2. Data, Schema & Contract Changes

### 2.1 New Database Migration: `supabase/migrations/005_hardening_and_membership_applications.sql`
1. **Idempotent `certificates` baseline DDL:** `CREATE TABLE IF NOT EXISTS certificates (...)` matching production columns (`id`, `full_name`, `membership_number`, `membership_category`, `admission_date`, `issue_date`, `expiry_date`, `verification_code`, `verification_url`, `pdf_url`, `photo_url`, `email`, `email_sent`, `email_sent_at`, `cohort`, `status`, `created_at`, `updated_at`).
2. **`hardcopy_orders` schema upgrade:**
   - `ALTER TABLE hardcopy_orders ADD COLUMN IF NOT EXISTS receipt_url TEXT;`
   - `ALTER TABLE hardcopy_orders ADD COLUMN IF NOT EXISTS fulfilled_at TIMESTAMPTZ;`
   - Idempotent backfill migrating legacy `[RECEIPT_URL: ...]` tags out of `delivery_notes` into `receipt_url`.
3. **Atomic Conference Serial RPC:**
   - `CREATE OR REPLACE FUNCTION next_conference_serial(p_prefix TEXT DEFAULT 'SPSP-CONF-20-2026-') RETURNS INTEGER` using `pg_advisory_xact_lock(hashtext(p_prefix))` over `conference_participants.verification_code`.
4. **New Table `membership_applications`:**
   - Columns:
     - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
     - `full_name TEXT NOT NULL`
     - `email TEXT NOT NULL`
     - `phone TEXT NOT NULL`
     - `membership_category TEXT NOT NULL CHECK (membership_category IN ('Student Member', 'Associate Member', 'Full Member', 'Fellow', 'Honorary Fellow', 'Institutional Member'))`
     - `organization TEXT`
     - `qualification_summary TEXT`
     - `city TEXT`
     - `state TEXT`
     - `payment_reference TEXT`
     - `payment_date TEXT`
     - `amount_paid INTEGER`
     - `payment_evidence_path TEXT NOT NULL` (path in private `certificates` bucket under `application-receipts/`)
     - `confirmation_email_sent BOOLEAN NOT NULL DEFAULT false`
     - `confirmation_email_sent_at TIMESTAMPTZ`
     - `training_notified BOOLEAN NOT NULL DEFAULT false`
     - `training_notified_at TIMESTAMPTZ`
     - `training_batch TEXT`
     - `status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'payment_verified', 'training_scheduled', 'inducted', 'declined'))`
     - `admin_notes TEXT`
     - `inductee_submission_id UUID`
     - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
     - `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - Indexes on `status`, `email`, `created_at DESC`, `training_batch`.
   - RLS enabled: `service_role` full access policy (public writes go exclusively through Express `POST /api/membership-applications`, which validates and stores payment evidence before insert).

### 2.2 TypeScript Interfaces, Zod Schemas & OpenAPI Contracts
- **`lib/api-spec/openapi.yaml` + Orval regeneration (`lib/api-zod`, `lib/api-client-react`):**
  - Update `Certificate`, `CertificateInput`, `CertificateUpdate`, `CertificateStats`, and `listCertificates` parameters to include `category`, `cohort`, `sortBy`, `sortOrder`, `photoUrl`, `emailSent`, `emailSentAt`, `allowDuplicateName`, and `byCohort`.
- **New Backend & Frontend Types (`artifacts/api-server/src/lib/membershipApplications.ts` & Zod validation in route):**
  - `MembershipApplication`, `CreateMembershipApplicationInput` (requires `fullName`, `email`, `phone`, `membershipCategory`, `paymentEvidence` data URL with MIME `image/jpeg|image/png|image/webp|application/pdf`, max 10 MB), `UpdateMembershipApplicationInput`, `NotifyTrainingInput` (`ids[]`, `trainingBatch`, `trainingDate`, `trainingVenueOrLink`, `inductionDate`, `customMessage`).
- **New Auth Endpoint Contract:**
  - `GET /api/auth/me` (authenticated): returns `{ authenticated: true, email: string, isAdmin: boolean }`.
- **Signed/Authenticated Receipt Access Contract:**
  - `GET /api/orders/hardcopy` and `GET /api/membership-applications` return authenticated endpoints' metadata plus `/api/orders/receipt/:filename` or `/api/membership-applications/:id/evidence` URLs consumed via `authFetch` (or short-lived signed Supabase Storage URLs).

### 2.3 Security & Environment Updates
- Add `ADMIN_EMAILS=rextofiz@gmail.com` to `.env.example` (comma-separated allowlist, normalized lowercase).
- Restrict `GET /api/orders/receipt/:filename`, `GET /api/storage/certificates/*path`, and all admin routes across `certificates.ts`, `inductees.ts`, `orders.ts`, `requests.ts`, `storage.ts`, `conference.ts` (admin endpoints), and `membershipApplications.ts` with `requireAdmin`.

---

## 3. File-by-File Execution Blueprint

### Step 1 — Database Schema & Migration (`005`)
- **Files to Create / Modify:**
  - Create: `supabase/migrations/005_hardening_and_membership_applications.sql`
  - Modify: `supabase/README.md`
- **Concrete Changes:**
  - Add idempotent `certificates` table DDL, `hardcopy_orders.receipt_url` + `fulfilled_at` + backfill, `next_conference_serial` advisory-lock RPC, and `membership_applications` table + indexes + RLS policy.
  - Document migration `005` in `supabase/README.md`.
- **Reused Assets:** Existing migration patterns from `supabase/migrations/001_production_schema.sql` and `003_robust_serial_generation.sql`.
- **Step Verification:** Validate SQL syntax/structure review and verify migration idempotency clauses (`IF NOT EXISTS`, `CREATE OR REPLACE`). *(If Supabase CLI/DB connection is configured locally, verify `supabase db lint` / query check; otherwise verify via dry-run script check.)*

### Step 2 — Server-Side `requireAdmin`, `/api/auth/me`, & Private Storage Protection
- **Files to Create / Modify:**
  - Modify: `.env.example`
  - Modify: `artifacts/api-server/src/middlewares/auth.ts`
  - Create: `artifacts/api-server/src/routes/auth.ts`
  - Modify: `artifacts/api-server/src/routes/index.ts`
  - Modify: `artifacts/api-server/src/routes/certificates.ts`, `inductees.ts`, `orders.ts`, `requests.ts`, `storage.ts`, `conference.ts`
  - Modify: `artifacts/spsp-portal/src/components/SupabaseAuthProvider.tsx`, `AdminLayout.tsx`, `App.tsx`, `SignIn.tsx`, `ConferenceNewCertificate.tsx`, `ConferenceVerify.tsx`, `Certificates.tsx`
- **Concrete Changes:**
  - Add `isAdminEmail(email)` helper (reads `process.env.ADMIN_EMAILS`, defaults to `["rextofiz@gmail.com"]`) and `requireAdmin` middleware in `auth.ts`.
  - Add `GET /api/auth/me` (protected by `requireAuth`) returning `{ email, isAdmin }`.
  - Replace `requireAuth` with `requireAdmin` on all admin-only routes, AND gate `GET /api/orders/receipt/:filename` and `GET /api/storage/certificates/*path` with `requireAdmin` (restricting `*path` against path traversal and unauthorized prefixes).
  - Expose `isAdmin` / `isAdminLoading` via `SupabaseAuthProvider` (fetching `/api/auth/me` via `authFetch`), removing hardcoded `"rextofiz@gmail.com"` checks from `AdminLayout.tsx`, `App.tsx`, `ConferenceNewCertificate.tsx`, and `ConferenceVerify.tsx`.
  - Fix `SignIn.tsx` default email state (`""` instead of `"admin@spsp.org.ng"`) and fix `Certificates.tsx:566` to use `authFetch`.
- **Reused Assets:** `supabase.auth.getUser`, `logger` (`artifacts/api-server/src/lib/logger.ts`), `authFetch` (`artifacts/spsp-portal/src/lib/authFetch.ts`), `SupabaseAuthProvider`.
- **Step Verification:**
  - `pnpm --filter @workspace/api-server typecheck`
  - `pnpm --filter @workspace/spsp-portal typecheck`

### Step 3 — PostgREST Query Safety, Unbounded Pagination Helper, & Atomic Conference Serial
- **Files to Create / Modify:**
  - Create: `artifacts/api-server/src/lib/supabaseQuery.ts`
  - Modify: `artifacts/api-server/src/lib/serial.ts`
  - Modify: `artifacts/api-server/src/lib/dataStore.ts`
  - Modify: `artifacts/api-server/src/routes/certificates.ts`, `verification.ts`, `conference.ts`, `inductees.ts`, `requests.ts`
- **Concrete Changes:**
  - Create `fetchAllRows(buildQuery)` in `supabaseQuery.ts` using `.range(from, from + 999)` pagination loops and `quotePostgrestValue(val)` / `sanitizeSearchTerm(term)` to prevent PostgREST `.or()` filter injection/breakage on commas or parentheses.
  - Replace unbounded `.select()` calls in `certificates.ts` (`stats`, `find-duplicates`, `cohorts`), `conference.ts` (`stats`, `duplicates`), `serial.ts` (`getCurrentMaxSerial`, `getNextSerialFallback`), and `dataStore.ts` (`getInducteeSubmissions`, `getHardcopyOrders`, `getPhotoStore`) with `fetchAllRows`.
  - Update `conference.ts:getNextConferenceSerial` to call `supabase.rpc("next_conference_serial", ...)` with paginated fallback and uniqueness loop (mirroring `serial.ts`).
  - Sanitize all `.or(...)` interpolations in `certificates.ts`, `verification.ts`, `conference.ts`, and `inductees.ts`.
  - Remove `FALLBACK_STORE_PATH` disk writes in `requests.ts`, returning clean `503` / `500` JSON errors if Supabase fails.
- **Reused Assets:** `serial.ts` (`ensureSerialNotTaken` pattern), `supabase.ts`, `logger.ts`.
- **Step Verification:**
  - `pnpm --filter @workspace/api-server typecheck`

### Step 4 — Serverless Email Reliability, Stats Cache Invalidation, & Inductee Sync
- **Files to Create / Modify:**
  - Create: `artifacts/api-server/src/lib/asyncBatch.ts`
  - Modify: `artifacts/api-server/src/routes/certificates.ts`
  - Modify: `artifacts/api-server/src/routes/inductees.ts`
  - Modify: `artifacts/api-server/src/routes/conference.ts`
  - Modify: `artifacts/spsp-portal/src/pages/Inductees.tsx`
- **Concrete Changes:**
  - Add `runWithConcurrency(items, limit, fn)` in `asyncBatch.ts` (e.g., concurrency 5) to execute emails reliably *before* ending serverless HTTP responses.
  - Await email delivery + `email_sent` / `email_sent_at` updates in `POST /certificates`, `POST /certificates/bulk`, `POST /certificates/bulk-email`, `POST /inductees/:id/approve`, `POST /conference/participants`, `POST /conference/participants/bulk`, and `POST /conference/participants/bulk-send-emails` (returning clear counts of sent/failed/skipped).
  - Propagate `cohort: inductee.cohort || computeCohort(issueDate)` when `inductees.ts` inserts approved inductees into `certificates`.
  - Call `invalidateStatsCache()` on all certificate mutations (`POST`, `PATCH`, `revoke`, `delete`, `bulk*`, `resolve-duplicates`) and export/invoke it from `inductees.ts:approve`.
  - Update `Inductees.tsx` to invalidate `getListCertificatesQueryKey()` and `getGetCertificateStatsQueryKey()` from `@workspace/api-client-react`.
- **Reused Assets:** `sendCertificateEmail`, `sendConferenceCertificateEmail`, `invalidateStatsCache`, `getListCertificatesQueryKey`, `getGetCertificateStatsQueryKey`.
- **Step Verification:**
  - `pnpm --filter @workspace/api-server typecheck`
  - `pnpm --filter @workspace/spsp-portal typecheck`

### Step 5 — OpenAPI Spec Reconciliation & Orval Codegen Sync
- **Files to Create / Modify:**
  - Modify: `lib/api-spec/openapi.yaml`
  - Regenerate: `lib/api-zod/src/generated/**`, `lib/api-client-react/src/generated/**`
  - Modify: `artifacts/spsp-portal/src/pages/Certificates.tsx`, `Dashboard.tsx`, `NewCertificate.tsx`, `EditCertificate.tsx`
- **Concrete Changes:**
  - Add missing fields/query params (`category`, `cohort`, `sortBy`, `sortOrder`, `photoUrl`, `emailSent`, `emailSentAt`, `allowDuplicateName`, `byCohort`, `CohortCount`) to `openapi.yaml`.
  - Run `pnpm --filter @workspace/api-spec codegen` and verify generated Zod + React Query hooks match backend routes.
  - Remove `as any` workarounds in `Certificates.tsx`, `Dashboard.tsx`, `NewCertificate.tsx`, and `EditCertificate.tsx`.
- **Reused Assets:** `lib/api-spec/orval.config.ts`, `custom-fetch.ts`.
- **Step Verification:**
  - `pnpm --filter @workspace/api-spec codegen`
  - `pnpm --filter @workspace/api-server typecheck`
  - `pnpm --filter @workspace/spsp-portal typecheck`

### Step 6 — Prospective Member Application Backend & Email Flows
- **Files to Create / Modify:**
  - Modify: `artifacts/api-server/src/lib/email.ts`
  - Create: `artifacts/api-server/src/lib/membershipApplications.ts`
  - Create: `artifacts/api-server/src/routes/membershipApplications.ts`
  - Modify: `artifacts/api-server/src/routes/index.ts`
- **Concrete Changes:**
  - In `membershipApplications.ts`: CRUD & upload helpers (`validateAndStorePaymentEvidence` uploading JPEG/PNG/WebP/PDF base64 data URLs <= 10 MB to `certificates/application-receipts/...`, `createMembershipApplication`, `listMembershipApplications` via `fetchAllRows`, `getMembershipApplicationById`, `updateMembershipApplication`, `deleteMembershipApplication`).
  - In `email.ts`: add `sendMembershipApplicationConfirmationEmail(...)` (acknowledges prospective member's interest & payment slip receipt, states Secretariat verification & notification timeline for pre-induction training and subsequent induction in the next batch) and `sendTrainingAndInductionNotificationEmail(...)` (sends verified training schedule/link/venue, batch label, and induction details).
  - In `routes/membershipApplications.ts`:
    - `POST /membership-applications` (`publicFormRateLimiter`): validates inputs + mandatory payment evidence, uploads slip, saves DB record, **awaits** confirmation email + updates `confirmation_email_sent`/`confirmation_email_sent_at`, returns `201`.
    - `GET /membership-applications` (`requireAdmin`): filters by `status`, `category`, `search`, `batch`.
    - `GET /membership-applications/:id/evidence` (`requireAdmin`): streams uploaded payment slip from `certificates` bucket.
    - `PATCH /membership-applications/:id` (`requireAdmin`): updates `status`, `adminNotes`, `trainingBatch`.
    - `POST /membership-applications/notify-training` (`requireAdmin`, `bulkEmailRateLimiter`): sends awaited training & induction batch emails to selected applicant IDs and updates `training_notified` / `training_notified_at` / `status = 'training_scheduled'`.
    - `POST /membership-applications/:id/promote-to-inductee` (`requireAdmin`): creates an `inductee_submissions` record for the next induction cohort and links `inductee_submission_id` + sets `status = 'inducted'`.
    - `DELETE /membership-applications/:id` (`requireAdmin`).
  - Mount `membershipApplicationsRouter` in `routes/index.ts`.
- **Reused Assets:** `publicFormRateLimiter`, `bulkEmailRateLimiter`, `requireAdmin`, `getTransporter` pattern in `email.ts`, `supabase.storage`, `fetchAllRows`.
- **Step Verification:**
  - `pnpm --filter @workspace/api-server typecheck`

### Step 7 — Public Prospective Member Registration Page (`/join`, `/apply`) & Home CTA
- **Files to Create / Modify:**
  - Create: `artifacts/spsp-portal/src/pages/MembershipApply.tsx`
  - Modify: `artifacts/spsp-portal/src/App.tsx`
  - Modify: `artifacts/spsp-portal/src/pages/Home.tsx`
- **Concrete Changes:**
  - Build `MembershipApply.tsx` matching `InducteeRegister.tsx` branding (`SlidingTopBanner`, SPSP Royal Blue `#071e50` & Gold `#d97706`/`amber` palette):
    - Displays Official SPSP First Bank payment instructions (`First Bank of Nigeria`, `2009241840`, `Society for Peace Studies and Practice`) and clear 3-step journey (*1. Payment & Application -> 2. Training Notification -> 3. Next Batch Induction*).
    - Form fields: Full Name, Email Address, Phone / WhatsApp, Desired Membership Category (`Student Member`, `Associate Member`, `Full Member`, `Fellow`, `Institutional Member`), Organization/Institution, Qualification/Experience summary, City, State, Payment Reference / Date / Amount (optional metadata), and **required Payment Evidence Upload** (JPG/PNG/WebP/PDF <= 8 MB with client image preview or PDF filename badge, blocking submission until attached).
    - Shows clear confirmation screen after `201` stating confirmation email was dispatched (or warning if email delivery queued/failed) and explaining training & next-batch induction follow-up.
  - Register lazy-loaded routes `/join`, `/apply`, and `/membership/apply` in `App.tsx`.
  - Add **"Join SPSP / Apply"** links in `Home.tsx` navbar, hero banner, and Membership Categories section.
- **Reused Assets:** `SlidingTopBanner`, `useToast`, shadcn `Button`, `Input`, `Label`, `Textarea`, `Select`, `Badge`.
- **Step Verification:**
  - `pnpm --filter @workspace/spsp-portal typecheck`

### Step 8 — Admin Prospective Member Applications Management Page (`/admin/applications`)
- **Files to Create / Modify:**
  - Create: `artifacts/spsp-portal/src/pages/MembershipApplications.tsx`
  - Modify: `artifacts/spsp-portal/src/components/Sidebar.tsx`
  - Modify: `artifacts/spsp-portal/src/App.tsx`
- **Concrete Changes:**
  - Build `MembershipApplications.tsx` wrapped in `AdminLayout`:
    - Summary cards (Total, Pending Payment Verification, Payment Verified, Training Scheduled).
    - Search & status/category filters, multi-select checkboxes, authenticated payment evidence modal/viewer (fetches `/api/membership-applications/:id/evidence` via `authFetch` -> `Blob` URL).
    - Actions: Verify Payment / Decline (with shadcn `Dialog` for notes), **Notify Training & Induction Batch** modal (batch name, training date/time, venue/Zoom link, expected induction date, custom message) calling `POST /api/membership-applications/notify-training`, and **Promote to Inductee Queue** calling `POST /api/membership-applications/:id/promote-to-inductee`.
    - Shareable `/join` link copy banner matching `Inductees.tsx`.
  - Add `"Membership Applications"` to `NAV_ITEMS` in `Sidebar.tsx` and route `/admin/applications` in `App.tsx`.
- **Reused Assets:** `AdminLayout`, `authFetch`, `useToast`, `TablePagination`, shadcn `Dialog`, `AlertDialog`, `Table`, `Badge`, `Checkbox`, `Select`.
- **Step Verification:**
  - `pnpm --filter @workspace/spsp-portal typecheck`

### Step 9 — Hardcopy Orders Lifecycle, Real `receipt_url` Column, & Authenticated Receipt Viewing
- **Files to Create / Modify:**
  - Modify: `artifacts/api-server/src/lib/dataStore.ts`
  - Modify: `artifacts/api-server/src/routes/orders.ts`
  - Modify: `artifacts/spsp-portal/src/pages/HardcopyOrders.tsx`
- **Concrete Changes:**
  - Update `rowToOrder`/`orderToRow` in `dataStore.ts` to read/write the dedicated `receipt_url` column (with backward-compatible read fallback for any unmigrated `[RECEIPT_URL: ...]` notes) and map `fulfilledAt`.
  - In `orders.ts`:
    - `GET /orders/hardcopy`: support `includeDelivered=true` (default excludes `delivered` so active queue view stays clean while preserving historical records).
    - `PATCH /orders/hardcopy/:id`: when `dispatchStatus === "delivered"`, update `dispatch_status = "delivered"` and `fulfilled_at = now` instead of permanently deleting the row; keep `DELETE /orders/hardcopy/:id` for manual deletion of stale/duplicate orders.
  - In `HardcopyOrders.tsx`:
    - Fetch receipt previews via `authFetch` -> `URL.createObjectURL(blob)` (inside a preview `Dialog` or new tab) so protected `GET /api/orders/receipt/:filename` works cleanly.
    - Replace `prompt()` and `window.confirm()` with shadcn `Dialog` (courier + tracking entry) and `AlertDialog` (delivery/delete confirmation), and add a status tab/toggle for viewing fulfilled (`delivered`) archive orders.
- **Reused Assets:** `authFetch`, `useToast`, shadcn `Dialog`, `AlertDialog`, `Table`, `Badge`, `Select`.
- **Step Verification:**
  - `pnpm --filter @workspace/api-server typecheck`
  - `pnpm --filter @workspace/spsp-portal typecheck`

### Step 10 — Frontend Modularization & Light-Theme Consistency
- **Files to Create / Modify:**
  - Create: `artifacts/spsp-portal/src/lib/bulkCertParser.ts`
  - Create: `artifacts/spsp-portal/src/components/bulk/BulkResultsSection.tsx`
  - Create: `artifacts/spsp-portal/src/components/certificates/DuplicateAuditDialog.tsx`
  - Create: `artifacts/spsp-portal/src/components/certificates/BulkRegenerateDialog.tsx`
  - Modify: `artifacts/spsp-portal/src/pages/BulkGenerate.tsx`
  - Modify: `artifacts/spsp-portal/src/pages/Certificates.tsx`
  - Modify: `artifacts/spsp-portal/src/pages/Inductees.tsx`
  - Modify: `artifacts/spsp-portal/src/pages/CertificateRequests.tsx`
  - Modify: `artifacts/spsp-portal/src/components/TablePagination.tsx`
- **Concrete Changes:**
  - Extract pure CSV/XLSX/DOCX/ZIP parsing, normalization, and validation functions from `BulkGenerate.tsx` into `bulkCertParser.ts`, and results preview/email dispatch card into `BulkResultsSection.tsx`.
  - Extract Duplicate Audit and Bulk Regenerate modals out of `Certificates.tsx` into `components/certificates/`.
  - Replace `window.confirm`/`prompt` in `Certificates.tsx` and `Inductees.tsx` with `AlertDialog`/`Dialog`.
  - Update `CertificateRequests.tsx` and `TablePagination.tsx` (adding an optional `variant?: "light" | "dark"` prop defaulting or themed cleanly for `AdminLayout` pages so existing dark pages like `ConferenceParticipants.tsx` stay legible or align cleanly).
- **Reused Assets:** `PassportPhoto`, `TablePagination`, shadcn `Dialog`, `AlertDialog`, `Progress`, `Badge`.
- **Step Verification:**
  - `pnpm --filter @workspace/spsp-portal typecheck`
  - `pnpm --filter @workspace/spsp-portal build`

### Step 11 — Automated Unit & Integration Test Suite
- **Files to Create / Modify:**
  - Create: `artifacts/api-server/src/__tests__/auth.test.ts`
  - Create: `artifacts/api-server/src/__tests__/postgrestFilter.test.ts`
  - Create: `artifacts/api-server/src/__tests__/certGen.test.ts`
  - Create: `artifacts/api-server/src/__tests__/serial.test.ts`
  - Create: `artifacts/api-server/src/__tests__/membershipApplications.test.ts`
  - Create: `artifacts/spsp-portal/src/__tests__/bulkCertParser.test.ts`
  - Modify: `artifacts/api-server/package.json`, `artifacts/spsp-portal/package.json`, root `package.json`
- **Concrete Changes:**
  - Add `"test"` scripts using Node 24 + `tsx --test` (already in workspace `catalog:`, zero new dependencies required) testing:
    - `requireAdmin` / `isAdminEmail` allowlist enforcement and 401/403 responses.
    - PostgREST `.or()` sanitization on commas, parens, quotes, and wildcards.
    - `certGen.ts` (`stripTitle`, `generateVerificationCode`, `generateMembershipNumber`, `transformGoogleDriveUrl`).
    - `serial.ts` collision loop & batch serial reservation with mocked Supabase client.
    - `membershipApplications` payload & mandatory payment evidence validation (rejecting missing/oversized/unsupported MIME evidence).
    - `bulkCertParser.ts` category normalization, date parsing, and duplicate flagging.
- **Reused Assets:** Workspace `tsx` binary (`catalog:`), Node built-in `node:test` and `node:assert/strict`.
- **Step Verification:**
  - `pnpm test` (running both `@workspace/api-server` and `@workspace/spsp-portal` tests)
  - `pnpm run build`

### Step 12 — Context Sync (Final Step)
- **Files to Create / Modify:**
  - Modify: `CODEBASE_CONTEXT.md`
- **Concrete Changes:**
  - Update `CODEBASE_CONTEXT.md` to reflect migration `005`, `membership_applications` table & routes, `requireAdmin` + `/api/auth/me`, `supabaseQuery.ts`, `asyncBatch.ts`, reconciled OpenAPI spec, new `/join` (`/apply`) & `/admin/applications` pages, extracted frontend modules, updated technical debt status, and verified `pnpm test` + `pnpm run build` commands.
- **Step Verification:**
  - `pnpm --filter @workspace/api-server typecheck`
  - `pnpm --filter @workspace/spsp-portal typecheck`
  - `pnpm test`
  - `pnpm run build`

---

## 4. Edge Cases & Error Handling

- **Missing / Invalid Payment Evidence on `/join`:** Client disables submit or shows field error if no slip is attached, file exceeds 8 MB, or MIME is not JPG/PNG/WebP/PDF. Backend re-validates magic header / base64 MIME and rejects missing or malformed evidence with `400 Bad Request` before inserting into `membership_applications`.
- **Storage Upload Failure on Application Submit:** If Supabase Storage upload fails for `application-receipts/`, `POST /api/membership-applications` fails cleanly with `503` (never creates an orphaned DB row without payment evidence).
- **SMTP Failure or Unconfigured SMTP:** Confirmation emails still run in safe mock-log mode when `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` are absent (`email.ts` convention). If live SMTP fails, the application remains persisted (`confirmation_email_sent: false`), the API response returns `emailSent: false` with a clear UI notice, and the admin can re-trigger or verify from `/admin/applications`.
- **Permission Denials (`401` vs `403`):** Unauthenticated requests return `401 Unauthorized`; authenticated non-admin users calling `requireAdmin` endpoints receive `403 Forbidden`, and `AdminLayout` redirects them to `/conference/register` cleanly after `/api/auth/me` resolves.
- **Empty & Loading States:** `/join` shows upload progress, disabled submit spinner while uploading/sending confirmation email, and explicit error alerts with retry (preserving entered form data). `/admin/applications` renders skeleton loaders, empty filter states with reset action, and clear fallback message if a payment slip cannot be loaded.
- **Large Tables (>1,000 rows) & Rate Limits:** `fetchAllRows` paginates cleanly in 1,000-row windows with safety cap; `publicFormRateLimiter` (`429`) surfaces user-friendly retry messages on `/join`.

---

## 5. Regression & Rollback Plan

### Regression Risks & Verification
1. **Existing Admin Portal Flows (`Dashboard`, `Certificates`, `Inductees`, `HardcopyOrders`, `ConferenceParticipants`, `CertificateRequests`):**
   - Risk: Switching `AdminLayout` from synchronous email check to `/api/auth/me` + `requireAdmin` could briefly flash redirects or block `rextofiz@gmail.com` if `/api/auth/me` fails.
   - Verification: Ensure `SupabaseAuthProvider` tracks `isAdminLoading` so `AdminLayout` waits before redirecting, verify `ADMIN_EMAILS` defaults to `rextofiz@gmail.com`, and verify all admin routes with valid admin JWT vs non-admin JWT.
2. **Hardcopy Receipt Links (`HardcopyOrders.tsx`) & Public Verification (`VerifyCertificate.tsx`):**
   - Risk: Protecting `/api/orders/receipt/:filename` breaks direct `<a href>` links; changing `delivered` behavior changes table counts if UI isn't updated.
   - Verification: Test `HardcopyOrders.tsx` receipt viewer via `authFetch` blob URL, test `delivered` archival filter, and confirm `VerifyCertificate.tsx` (`/verify/:code`, `?hardcopy=true`) remains 100% public.
3. **Orval Codegen (`@workspace/api-spec`):**
   - Risk: Regenerating `api-zod` / `api-client-react` could alter date coercion or nullable fields used by `certificates.ts` or `NewCertificate.tsx` / `EditCertificate.tsx`.
   - Verification: Run `typecheck` across all workspace packages and inspect git diff on `lib/api-zod` and `lib/api-client-react`.
4. **Certificate & Conference Serial Generation:**
   - Risk: Changing `getNextConferenceSerial` to RPC + `fetchAllRows` in `serial.ts`.
   - Verification: Unit test `serial.ts` fallback + collision handling and verify `next_conference_serial` RPC matches existing `SPSP-CONF-20-2026-XXXX` format.

### Rollback Plan
- **Application Code:** Each blueprint step is self-contained and committed incrementally (or revertible via `git revert <commit>`). Frontend routes `/join` and `/admin/applications` are additive; removing their route/nav entries leaves existing pages unaffected.
- **Database Migration (`005`):** Additive-only (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`). Existing columns (`delivery_notes`) remain intact during transition, so rolling back server code does not break existing schema queries; `membership_applications` can be left idle or dropped cleanly if unused.
- **Auth Middleware:** `ADMIN_EMAILS` defaults to `rextofiz@gmail.com`; if an emergency bypass is needed for a different admin account, updating the Vercel `ADMIN_EMAILS` env var takes effect immediately without code rollback.

---

## 6. Context Sync (Final Step)

Step 12 (the final step of Stage B) updates [CODEBASE_CONTEXT.md](./CODEBASE_CONTEXT.md) with:
- Migration `005` (`certificates` baseline DDL, `hardcopy_orders.receipt_url` & `fulfilled_at`, `next_conference_serial` RPC, `membership_applications` table & RLS).
- New backend modules (`supabaseQuery.ts`, `asyncBatch.ts`, `membershipApplications.ts`, `routes/auth.ts`, `routes/membershipApplications.ts`, `requireAdmin`).
- Updated OpenAPI spec & generated hooks.
- New frontend pages/routes (`/join`, `/apply`, `/admin/applications`), extracted modules (`bulkCertParser.ts`, `components/bulk/`, `components/certificates/`), and `pnpm test` suite commands.
