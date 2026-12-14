# CODEBASE_CONTEXT.md — SPSPCert Architectural Source of Truth

> Last synchronized after completing the architectural hardening & prospective-member onboarding overhaul (`c:/Users/stanl/SPSPCert`).
> All file paths, symbols, schemas, routes, and commands below reflect the current repository state.

---

## 1. Repository & Deployment Topology

`SPSPCert` is a `pnpm` workspace monorepo for the **Society for Peace Studies and Practice (SPSP)** Certificate Generation, Verification, Prospective Membership Onboarding, Induction, Hardcopy Dispatch, and Conference Participation system.

### Workspace Packages (`pnpm-workspace.yaml`)
- `artifacts/spsp-portal` (`@workspace/spsp-portal`): React 18 + Vite 6 + Tailwind CSS v4 + shadcn/ui + Wouter + TanStack React Query v5 SPA.
- `artifacts/api-server` (`@workspace/api-server`): Express 5 + TypeScript backend bundled to ESM via `esbuild` (`artifacts/api-server/build.mjs`).
- `lib/api-spec` (`@workspace/api-spec`): OpenAPI 3.1.0 spec (`openapi.yaml`) and Orval v8 codegen config (`orval.config.ts` with `zod.version: 3`).
- `lib/api-zod` (`@workspace/api-zod`): Generated Zod validation schemas consumed by `@workspace/api-server` (also re-exports `{ z } from "zod"`).
- `lib/api-client-react` (`@workspace/api-client-react`): Generated React Query hooks + `customFetch` mutator consumed by `@workspace/spsp-portal`.

### Entry Points, Local Dev & Production Build
- **Root scripts (`package.json`)**:
  - `pnpm dev` / `pnpm dev:portal` — runs Vite dev server (`artifacts/spsp-portal` on port `8081`, proxying `/api` to `http://127.0.0.1:8080`).
  - `pnpm dev:api` — builds and starts `@workspace/api-server` (`node --env-file=../../.env --enable-source-maps ./dist/index.mjs` on `PORT`, default `8080`).
  - `pnpm build` — builds `@workspace/spsp-portal` (`dist/public`) and `@workspace/api-server` (`dist/app.mjs`, `dist/index.mjs`, plus copies `artifacts/api-server/assets` into `dist/assets` and `api/assets`).
  - `pnpm test` — runs automated Node `tsx --test` suites across `@workspace/api-server` and `@workspace/spsp-portal`.
  - `pnpm run typecheck:libs` — compiles/typechecks `@workspace/api-zod` and `@workspace/api-client-react` (`tsc -b`).
  - `pnpm deploy` — runs `scripts/deploy.cjs` (`vercel deploy --prod --yes`).
- **Vercel Deployment (`vercel.json`)**:
  - `outputDirectory`: `artifacts/spsp-portal/dist/public`
  - Serverless function: `api/index.mjs` re-exports `../artifacts/api-server/dist/app.mjs` with `maxDuration: 60` and `includeFiles` for template/font assets (`artifacts/api-server/assets/**`, `api/assets/**`, `artifacts/api-server/dist/assets/**`).
  - Rewrites: `/api` and `/api/(.*)` route to `/api/index.mjs`; all other paths fall back to `/index.html` (SPA routing).

---

## 2. Environment Variables (`.env.example`)

| Variable | Scope | Purpose |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` | Backend | Supabase client (`service_role` preferred to bypass RLS; falls back to `anon`) |
| `ADMIN_EMAILS` | Backend | Comma-separated Secretariat admin email allowlist enforced by `requireAdmin` & `/api/auth/me` (defaults to `rextofiz@gmail.com,secgenspsp@gmail.com`) |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Frontend | Browser Supabase Auth client (`artifacts/spsp-portal/src/lib/supabaseClient.ts`) |
| `VITE_API_URL` | Frontend (optional) | Overrides base URL via `setBaseUrl()` in `main.tsx` |
| `APP_URL`, `VERCEL_URL`, `REPLIT_DOMAINS` | Backend | Canonical base URL for QR verification links (`generateVerificationUrl` / `getBaseUrl`) and CORS allowlist |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_TLS_REJECT_UNAUTHORIZED` | Backend (optional) | Nodemailer SMTP delivery; if unset, emails run in safe mock-log mode |
| `NODE_ENV`, `PORT`, `LOG_LEVEL` | Backend | Express server runtime (`PORT` is required by `src/index.ts`) |

---

## 3. Database Schema, RPCs & Storage (Supabase)

Migrations live in `supabase/migrations/` (`001` through `006`; run in Supabase Dashboard SQL Editor or CLI — see `supabase/README.md`).

### Tables
1. **`certificates`** (core membership registry; idempotent DDL in `005`, extended in `001` & `002`):
   - Columns: `id` (UUID PK), `full_name` (TEXT), `membership_number` (TEXT UNIQUE), `membership_category` (TEXT), `admission_date` (DATE nullable), `issue_date` (DATE), `expiry_date` (DATE nullable), `verification_code` (TEXT UNIQUE), `verification_url` (TEXT), `pdf_url` (TEXT nullable), `photo_url` (TEXT nullable), `email` (TEXT nullable), `email_sent` (BOOLEAN default `false`), `email_sent_at` (TIMESTAMPTZ nullable), `cohort` (TEXT nullable), `status` (`active` | `revoked` | `expired`), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
2. **`inductee_submissions`** (`001_production_schema.sql` + `006_single_submission_edit_and_date_options.sql`):
   - `id`, `edit_token` (UUID UNIQUE added in `006`), `full_name`, `email`, `phone`, `membership_category`, `photo_url`, `cohort` (default `'2026 National Induction'`), `status` (`pending` | `approved` | `declined`), `admin_notes`, `certificate_id`, `membership_number`, `wants_hard_copy` (bool), `delivery_address`, `city`, `state`, `delivery_notes`, `submitted_at`, `updated_at`.
3. **`hardcopy_orders`** (`001_production_schema.sql` + `005` + `006`):
   - `id`, `edit_token` (UUID UNIQUE added in `006`), `certificate_id`, `verification_code`, `membership_number`, `recipient_name`, `category` (default `'Member'`), `delivery_address`, `city`, `state`, `phone`, `delivery_notes`, `receipt_url` (dedicated column added in `005` with backfill from legacy `[RECEIPT_URL: ...]` tags; `rowToOrder` preserves read compatibility), `fee` (INTEGER default `50000`), `payment_status` (`paid` | `pending_verification`), `dispatch_status` (`pending` | `processing` | `dispatched` | `delivered`), `courier_name`, `tracking_number`, `fulfilled_at` (TIMESTAMPTZ archive timestamp added in `005`), `created_at`, `updated_at`.
4. **`membership_applications`** (`005` + `006_single_submission_edit_and_date_options.sql`):
   - Public prospective member intake (`/join`): `id`, `edit_token` (UUID UNIQUE added in `006`), `date_confirmation_token` (UUID UNIQUE added in `006`), `available_date_options` (JSONB array), `confirmed_date` (TEXT nullable), `date_confirmed_at` (TIMESTAMPTZ nullable), `approved_at` (TIMESTAMPTZ nullable), `full_name`, `email` (active email uniqueness enforced in `006`), `phone`, `membership_category` (`CHECK` `'Student Member'`, `'Associate Member'`, `'Full Member'`), `organization`, `qualification_summary`, `city`, `state`, `payment_reference`, `payment_date`, `amount_paid`, `payment_evidence_path`, `confirmation_email_sent`, `confirmation_email_sent_at`, `training_notified`, `training_notified_at`, `training_batch`, `status` (`pending` | `payment_verified` | `approved` | `date_confirmed` | `training_scheduled` | `inducted` | `declined`), `admin_notes`, `inductee_submission_id`, `created_at`, `updated_at`.
   - RLS enabled with `service_role` full-access policy.
5. **`member_photos`** (`001_production_schema.sql`):
   - `id`, `lookup_key` (TEXT UNIQUE), `photo_url` (TEXT), `created_at`.
6. **`conference_participants`** (`001_production_schema.sql` + `006`):
   - `id`, `edit_token` (UUID UNIQUE added in `006`), `full_name`, `email`, `paper_title`, `institution`, `verification_code` (UNIQUE), `verification_url`, `pdf_url`, `download_token` (UNIQUE), `email_sent` (BOOLEAN default `false`), `status` (default `'active'`), `created_at`, `updated_at`.
7. **`certificate_requests`** (`004_certificate_requests.sql` + `006`):
   - `id`, `edit_token` (UUID UNIQUE added in `006`), `request_type` (`recertification` | `missing_certificate` | `correction` | `name_correction` | `other`), `certificate_type` (`membership` | `conference`), `full_name`, `email`, `phone`, `membership_number`, `membership_category`, `conference_code`, `paper_title`, `institution`, `year_inducted_or_attended`, `correction_details`, `evidence_url`, `status` (`pending` | `in_review` | `resolved` | `rejected`), `admin_notes`, `created_at`, `updated_at`.

### PostgreSQL RPCs (`001`, `002`, `003`, `005`)
- `next_certificate_serial(p_category_code TEXT, p_year INTEGER) RETURNS INTEGER` — advisory transaction lock across both `verification_code` and `membership_number`.
- `next_certificate_serial_batch(p_category_code TEXT, p_year INTEGER, p_count INTEGER DEFAULT 1) RETURNS INTEGER` — reserves starting serial under advisory lock.
- `next_conference_serial(p_prefix TEXT DEFAULT 'SPSP-CONF-') RETURNS INTEGER` (`005`) — advisory transaction lock (`conference_serial:<prefix>`) preventing concurrent conference verification code collisions.

### Supabase Storage Buckets (`src/lib/supabase.ts`)
- `certificates` (`public: false`): stores `templates/*`, `receipts/*`, `application-receipts/*`, and optional cached PDFs (`<verificationCode>.pdf`, `conf-<verificationCode>.pdf`). All admin receipt/file streaming endpoints enforce `requireAdmin`.
- `member-photos` (`public: true`): stores compressed JPEG passport photos (`<identifier>_<ts>.jpg`).

---

## 4. Backend Architecture (`artifacts/api-server/src`)

### Core Infrastructure
- **`app.ts`**: Configures `helmet` (CSP disabled, `crossOriginResourcePolicy: "cross-origin"`), `pino-http`, `cors` (allows `APP_URL`, `VERCEL_URL`, `*.vercel.app`, `localhost`/`127.0.0.1`, `spsp.org.ng`), `express.json({ limit: "25mb" })`, `/api/health`, `/api` router mount, static SPA fallback (when `artifacts/spsp-portal/dist/public` exists), and global error handler.
- **`middlewares/auth.ts`**:
  - `getAdminEmails()`, `isAdminEmail()`, `isAdminUser()` — checks `app_metadata.role === "admin"` or `ADMIN_EMAILS` allowlist (default `rextofiz@gmail.com,secgenspsp@gmail.com`).
  - `requireAuth` — validates Supabase `Authorization: Bearer <jwt>`.
  - `requireAdmin` — validates JWT AND enforces `isAdminUser(user)` (returning `403` for non-admin tokens).
  - `hasValidAdminSession` — non-throwing helper distinguishing authenticated admin requests on shared endpoints (`POST /conference/participants`).
- **`middlewares/rateLimit.ts`**: In-memory IP sliding-window rate limiters (`createRateLimiter`).
- **`lib/logger.ts`**: `pino` logger redacting auth headers & cookies.

### Reusable Backend Library Modules (`src/lib/`)
- **`supabaseQuery.ts`**: `fetchAllRows` (paginates past PostgREST's 1,000-row limit), `quotePostgrestValue` (safe `.or(...)` quoting), `buildSafeIlikePattern` (escapes LIKE wildcards + PostgREST quotes).
- **`asyncBatch.ts`**: `runWithConcurrency(items, limit, worker)` bounded concurrent runner for serverless-safe batch email dispatch.
- **`certGen.ts`**: Membership PDF engine (A4 Portrait via `pdf-lib` + `@pdf-lib/fontkit`). Also exports `CATEGORY_CODES`, `CATEGORY_TEMPLATES`, `generateVerificationCode`, `generateMembershipNumber`, `stripTitle`, `generateVerificationUrl`, `computeCohort`, `transformGoogleDriveUrl`, `generateQrCodeDataUrl`, `generateCertificatePdf`.
- **`confCertGen.ts`**: Conference participation A4 Portrait PDF engine.
- **`assetLoader.ts`**: Loads local or Supabase-stored templates/fonts with in-memory cache.
- **`serial.ts`**: `getNextSerial`, `getNextSerialBatch`, `getCurrentMaxSerial` using RPCs + paginated `getMaxSerialByCode` fallback + `ensureSerialNotTaken`.
- **`photoStorage.ts` & `imageOptimizer.ts`**: Headshot URL normalization, compression, and upload to `member-photos`.
- **`dataStore.ts`**: Supabase CRUD + mappers for `inductee_submissions` (`editToken`, `getInducteeByEditToken`, `findActiveInducteeByEmail`), `hardcopy_orders` (`fulfilledAt` archive timestamp, `receipt_url`, `editToken`, `getHardcopyOrderByEditToken`, `findActiveHardcopyOrder`), and `member_photos`.
- **`membershipApplications.ts`**: `MEMBERSHIP_APPLICATION_CATEGORIES`, `MEMBERSHIP_APPLICATION_FEES` (`15000`, `50000`, `70000`), `MEMBERSHIP_APPLICATION_STATUSES` (including `approved` & `date_confirmed`), Zod validation schemas (`Create*`, `Edit*ByToken`, `ApproveAndInviteDatesSchema`, `ConfirmDateSelectionSchema`), `findActiveMembershipApplicationByEmail`, `getMembershipApplicationByEditToken`, `getMembershipApplicationByDateToken`, magic-byte check `parseAndValidatePaymentEvidence`, `uploadPaymentEvidence`, and `membership_applications` CRUD helpers.
- **`email.ts` & `confEmail.ts`**: Certificate, hardcopy notification, conference download, membership application confirmation (`sendMembershipApplicationConfirmationEmail` with private `?edit=` URL), admin approval date-options invitation (`sendApplicationApprovedDateOptionsEmail`), applicant date-confirmation receipt (`sendDateSelectionConfirmedEmail`), edit-link recovery (`sendSubmissionEditLinkEmail`), and pre-induction training/next-batch induction notice (`sendTrainingAndInductionNotificationEmail`) emails.

### API Route Inventory (`artifacts/api-server/src/routes/`, mounted under `/api`)

> **Express 5 Routing Rule:** Express 5 does NOT allow optional `:param?` syntax; wildcard routes use `*param`.

- **`health.ts`**: `GET /api/health` (public), `GET /api/healthz` (public).
- **`auth.ts`**: `GET /api/auth/me` (`requireAuth`) — returns `{ authenticated, email, userId, isAdmin }` from server-verified JWT + allowlist.
- **`certificates.ts`**: Admin endpoints use `requireAdmin` (`GET/POST /certificates`, `/bulk`, `/stats` [15s cache invalidated on all mutations & inductee approvals], `/max-serial`, `/check-duplicates`, `/find-duplicates`, `/resolve-duplicates`, `/cohorts`, `GET/PATCH/DELETE /:id`, `/regenerate`, `/bulk-regenerate`, `/revoke`, `/bulk-revoke`, `/bulk-delete`, `/email`, `/send-email`, `/bulk-email`, `/bulk-send-emails`, `/notify-hardcopy`). Public download/asset routes: `GET /certificates/:id/download`, `GET /certificates/pdf/:filename`, `GET /certificates/photo/:code`. All emails execute synchronously/bounded before returning so serverless instances never drop tasks.
- **`verification.ts`**: `GET /api/verify/*codeOrSlug` & `GET /api/verify` (public, cached, PostgREST-sanitized).
- **`conference.ts`**: Single-submission-enforced public registration (`POST /conference/participants` returns `409 DUPLICATE_SUBMISSION` for non-admin duplicates; admins retain multi-record registration), public edit-only submission endpoints (`GET/PATCH /conference/participants/submission/:token`, `POST /conference/participants/resend-edit-link`), public download/verify (`GET /conference/download/:token`, `/download-info/:token`, `/verify/*code`, `/pdf/:filename`), and `requireAdmin` management routes (`/participants/bulk`, list, stats, get/delete, regenerate, send-email, bulk-send-emails, duplicates, resolve-duplicates).
- **`inductees.ts`**: Single-submission public registration (`POST /api/inductees/register` returns `409 DUPLICATE_SUBMISSION` on existing active email), public edit-only routes (`GET/PATCH /api/inductees/submission/:token`, `POST /api/inductees/resend-edit-link`), `requireAdmin` review/approval/decline/delete/notify-hardcopy routes (`/:id/approve` propagates `cohort`, awaits confirmation email, and invalidates dashboard `stats` cache).
- **`membershipApplications.ts`**:
  - `POST /api/membership-applications` (public, `publicFormRateLimiter`) — blocks duplicate active email (`409 DUPLICATE_SUBMISSION`), validates 3 self-application tiers, checks JPG/PNG/WebP/PDF magic bytes, stores receipt in `certificates/application-receipts/*`, sends confirmation email with private `?edit=<token>` URL.
  - Public edit & date-confirmation routes: `GET/PATCH /membership-applications/by-token/:token`, `POST /membership-applications/resend-edit-link`, `GET/POST/PATCH /membership-applications/confirm-date/:token` (`POST` records initial admin-approved date selection and blocks duplicates; `PATCH` updates chosen date).
  - Admin routes (`requireAdmin`): `GET /membership-applications` (filters + stats including `approved` & `dateConfirmed`), `GET /membership-applications/:id/evidence`, `PATCH /membership-applications/:id`, `POST /membership-applications/approve-and-invite-dates` (approves applicants, stores `available_date_options` & `date_confirmation_token`, emails selectable date link `/join/confirm/:token`), `POST /membership-applications/notify-training`, `POST /membership-applications/:id/promote-to-inductee`, `DELETE /membership-applications/:id`.
- **`orders.ts`**:
  - `POST /api/orders/hardcopy` (public) — blocks duplicate active orders (`409 DUPLICATE_SUBMISSION`), stores receipt under `certificates/receipts/*`, returns `editToken`; `GET/PATCH /orders/hardcopy/by-token/:token` lets applicants edit active orders.
  - Admin routes (`requireAdmin`): `GET /orders/hardcopy` (excludes `delivered` orders by default unless `includeDelivered=true` or `status=delivered`, returns `deliveredCount`), `PATCH /orders/hardcopy/:id` (archives `delivered` orders by setting `fulfilledAt` timestamp instead of deleting), `DELETE /orders/hardcopy/:id`, `GET /orders/receipt/:filename`, `GET /storage/certificates/*path` (allowlisted prefixes only).
- **`storage.ts`**: `GET /api/storage/stats`, `POST /api/storage/clean-redundant-pdfs` (`requireAdmin`).
- **`requests.ts`**: Single-submission public portal (`POST /api/requests` returns `409 DUPLICATE_SUBMISSION` on duplicate open request type per email), `GET/PATCH /api/requests/submission/:token`, `POST /api/requests/resend-edit-link`, and `GET/PATCH/DELETE /api/requests*` (`requireAdmin`), backed purely by Supabase `certificate_requests`.

---

## 5. Shared Contracts & Codegen (`lib/`)

- **`lib/api-spec/openapi.yaml` & `orval.config.ts`**: Defines `/healthz`, `/verify/*`, and `/certificates/*` schemas including `category`, `sortBy`, `sortOrder`, `cohort`, `photoUrl`, `emailSent`, and `stats.byCohort`. Orval is pinned to `zod.version: 3`.
- **`lib/api-client-react`**: Typed React Query hooks + `customFetch` mutator (`_authTokenGetter` wired in `App.tsx`).
- **`lib/api-zod`**: Zod schemas used by `api-server` (also exports `z` directly so workspace packages do not need direct `zod` dependencies).

---

## 6. Frontend Architecture (`artifacts/spsp-portal/src`)

### Auth, Layout & Routing
- **`components/SupabaseAuthProvider.tsx`**: Exposes `useAuth` (with backend-verified `isAdmin`, `isAdminLoaded` from `GET /api/auth/me`), `useUser`, `useClerk`, `useSupabase`.
- **`components/AdminLayout.tsx`**: Enforces authentication (`userId`) AND server-verified `isAdmin` before rendering admin routes.
- **`components/Sidebar.tsx`**: `NAV_ITEMS` includes Dashboard, Certificates, Generate New, Bulk Generate, Applications (`/admin/applications`), Inductee Approvals, Hardcopy Orders, Conference Roster, Conference Registration, Requests & Corrections.
- **`lib/authFetch.ts`**: Attaches Supabase Bearer JWT for non-Orval admin API requests.

### Reusable Frontend Assets & Extracted Components
- **Utilities & Parsers**:
  - `lib/imageUtils.ts` (`extractGoogleDriveId`, `normalizeImageUrl`, `getAlternateImageUrl`)
  - `lib/bulkCertParser.ts` (`ALLOWED_CATEGORIES`, `CATEGORY_CODES`, `cleanNameString`, `findHeaderRowIndex`, `extractGridRows`, `parseDateValue`, `normalizeCategory`, `normalizeRow`, `validateRecord`, `applyDuplicateFlags`)
  - `lib/utils.ts` (`cn`)
- **Hooks**: `hooks/use-toast.ts`, `hooks/usePersistedTableState.ts`.
- **Shared Components**:
  - `components/PublicHeader.tsx` (`variant?: "dark" | "navy"`, `mode?: "home" | "standalone"`, enforces standalone public pages with zero public cross-page links, restricts `/` non-admin nav links to Join `/join` & Corrections `/support`, and keeps the `Admin Login` / `Admin Portal` button accessible in header/drawer so admins can sign in anytime)
  - `components/DuplicateSubmissionNotice.tsx` (`EditModeBanner` & `DuplicateConflictBanner` with private edit-link email recovery) & `lib/editTokenStorage.ts` (`localStorage` + `?edit=<token>` URL helpers)
  - `components/PassportPhoto.tsx`, `components/SlidingTopBanner.tsx`, `components/Sidebar.tsx`
  - `components/TablePagination.tsx` (`variant?: "light" | "dark"`, defaults to `"light"` for crisp contrast on `AdminLayout` tables)
  - `components/bulk/BulkResultsSection.tsx` (post-generation banner, table, email/WhatsApp dispatch & preview dialog)
  - `components/certificates/BulkRegenerateDialog.tsx` & `components/certificates/DuplicateAuditDialog.tsx`
- **Mobile Display Baseline (`index.html`, `src/index.css`)**:
  - Viewport meta `<meta name="viewport" content="width=device-width, initial-scale=1" />`, fluid `clamp()` root sizing (`html`), `overflow-x: clip` overflow protection, and `>= 16px` mobile input typography to prevent unintended browser zoom.

### Route & Page Map (`App.tsx`)
- **Public Routes (Standalone Isolation & Single-Submission Edit Mode)**:
  - `/` (`Home.tsx`) — portal landing displaying Join (`/join`), Corrections (`/support`), and `Admin Login` (`/admin/dashboard`) to non-admins; hides example lookup links and Inductee Portal link unless `isAdmin`; edit-capable hardcopy order dialog.
  - `/join`, `/apply`, `/membership/apply` (`MembershipApply.tsx`) — standalone prospective member registration form restricted to `Student Member` (`₦15,000`), `Associate Member` (`₦50,000`), `Full Member` (`₦70,000`), First Bank (`2009241840`, *Society for Peace Studies and Practice*) transfer instructions, mandatory receipt upload, and single-submission Edit Mode (`?edit=<token>` / `localStorage` + `409` resend-edit-link).
  - `/join/confirm/:token`, `/applications/confirm/:token` (`MembershipApplicationConfirmDate.tsx`) — standalone applicant date-confirmation page displaying Admin-approved date options with initial confirm (`POST`) and subsequent edit-only (`PATCH`).
  - `/sign-in/*?` (`SignIn.tsx`), `/inductees/register` (`InducteeRegister.tsx`, standalone + edit mode), `/verify/*?` (`VerifyCertificate.tsx`, standalone + edit-mode hardcopy order), `/conference/register` (`ConferenceNewCertificate.tsx`, standalone + edit mode for non-admins), `/conference/download/:token` (`ConferenceCertDownload.tsx`), `/conference/verify/*?` (`ConferenceVerify.tsx`, standalone), `/support`, `/corrections`, `/claim` (`CertificateSupport.tsx`, standalone + edit mode).
- **Admin Routes (`AdminLayout`)**:
  - `/admin/dashboard` (`Dashboard.tsx`), `/admin/certificates` (`Certificates.tsx`), `/admin/certificates/new` (`NewCertificate.tsx`), `/admin/certificates/bulk` (`BulkGenerate.tsx`), `/admin/certificates/:id` (`CertificateDetail.tsx`), `/admin/certificates/:id/edit` (`EditCertificate.tsx`).
  - `/admin/applications` (`MembershipApplications.tsx`) — stats cards (including `Date Confirmed`), shareable `/join` banner, search/filters, authenticated payment evidence viewer (`authFetch` + Blob modal), payment verification, **"Approve & Send Dates"** dialog (`approve-and-invite-dates`) for dispatching selectable date options to applicants, batch training & next-batch induction email dispatch, promotion to Inductee Approvals, delete `AlertDialog`.
  - `/admin/inductees` (`Inductees.tsx`), `/admin/orders` (`HardcopyOrders.tsx` — authenticated receipt modal, courier dialog, archive on delivery with `Show Archived` toggle), `/admin/conference/*`, `/admin/requests` (`CertificateRequests.tsx` — light-themed admin review table/cards).

---

## 7. Automated Tests, Build & Verification Commands

- **Unit Tests:** `pnpm test` (`tsx --test` across `artifacts/api-server/src/__tests__/*.test.ts` and `artifacts/spsp-portal/src/__tests__/bulkCertParser.test.ts`).
- **OpenAPI Codegen & Library Typecheck:** `pnpm --filter @workspace/api-spec codegen` and `pnpm run typecheck:libs`.
- **Typechecks:**
  - `pnpm --filter @workspace/api-server typecheck`
  - `pnpm --filter @workspace/spsp-portal typecheck`
- **Production Build:** `pnpm run build`
- **Production Redeploy:** `npx vercel deploy --prod --yes --cwd "c:\Users\stanl\SPSPCert"`
