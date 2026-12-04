# NASTARAN CRM — Changelog

All notable changes to this project will be documented in this file.

## [0.11.0] - 2026-12-03 (Phase 10 & Master Engineering Audit)
### Added & Fixed
- Fixed production publish blockers: updated `"start": "node server.ts"` (removing runtime dependency on dev-only `tsx`), replaced deprecated `__dirname` in `vite.config.ts`, excluded `data/` and `backups/` in `.gitignore`, added `.dockerignore`, and added `DATABASE_URL` + `PGSSLMODE`/`PGSSLROOTCERT` SSL support in `server/db/pgClient.ts`.
- Enforced production hardening (`ENG-01`–`ENG-04`): rejected weak/placeholder `SESSION_HMAC_KEY` whenever set in `production`, enforced external PostgreSQL and mandatory secret checks when `ENFORCE_PROD_SECRETS=true`, allowed single-container Cloud Run startup with non-blocking HTTP listen prior to background PG/PGlite warmup plus `os.tmpdir()` FS fallback, enforced verified TLS (`rejectUnauthorized: true`) for remote production PostgreSQL hosts, cleared failed DB startup promises for readiness recovery, and added `X-Frame-Options: DENY` + production SPA CSP headers.
- Added deliberate Dark/Light/System color mode tokens across all 5 role palettes (`src/index.css`) with an accessible `AppShell` header selector (`src/App.tsx`, `AppShell.tsx`, `src/locales/fa/navigation.json`).
- Added production runtime environment validator (`server/config/env.ts`), structured JSON logger with automatic secret/URL-credential redaction (`server/utils/logger.ts`), Prometheus metrics (`server/utils/metrics.ts`, `GET /api/metrics`), `/api/health/ready`, graceful shutdown, Node 22 CLI migrate/backup/restore tools (`server/cli/*`, `server/db/backupFiles.ts`), Docker/Compose/Nginx/monitoring configs, `DEPLOYMENT.md`, `PRODUCTION_READINESS.md`, and `ENGINEERING_REPORT.md`.

## [0.10.0] - 2026-12-02 (Phase 9)
### Fixed & Added
- Implemented consistent multi-store snapshot backup, SHA-256 tamper detection, clean-target restoration across `AuthStore` (`node:sqlite`) and all 26 PostgreSQL tables, and 7 automated database consistency checks (`server/db/backupService.ts`, `server/db/authStore.ts`).
- Fixed `Dialog` focus-stealing regression (`src/components/ui/Dialog.tsx`) by holding `onClose` in a ref (`[open]` dependency only) while preserving accessible initial focus, `Escape` dismissal, and trigger focus restoration.
- Hardened input validation & error handling (`server/modules/core/validationSchemas.ts`, `server/utils/httpErrors.ts`, `server.ts`, `usersRouter.ts`, `educationService.ts`, `counselingService.ts`, `financeService.ts`): added calendar-accurate `strictIsoDateSchema`, replaced 17 raw `.parse()` calls with `parseOrThrow`, normalized `ZodError` to `400 VALIDATION_ERROR`, and added structured JSON error middleware for `400 INVALID_JSON` and `413 PAYLOAD_TOO_LARGE`.
- Hardened HTTP security & accessibility (`server/middleware/security.ts`, `AppShell.tsx`, `src/index.css`, `ProgressCharts.tsx`, `common.json`): bounded rate-limiter buckets, added API `Content-Security-Policy` / `COOP` / `X-Permitted-Cross-Domain-Policies` headers, darkened parent-theme muted text tokens, added skip-to-content link, `aria-current="page"`, and `Escape` notification popover dismissal.
- Added comprehensive Phase 9 suites (`tests/phase9.qa-security.test.ts`, `tests/phase9.rtl-a11y.test.tsx`) and published `SECURITY_REVIEW.md` containing full Phase 9 evidence and the Unresolved Risk Register (system remains undeployed pending Phase 10 infrastructure controls).

## [0.9.0] - 2026-12-02 (Phase 8)
### Added
- Implemented deterministic bidirectional Jalali-Gregorian conversion, leap-year validation, and preset range engine in `src/lib/jalali.ts` and `server/utils/jalali.ts` (matching Iranian official astronomical calendar across leap years `1403` and `1408`).
- Built `/api/reports/*` backend reporting service (`server/modules/reports/reportsService.ts`) and Express router (`server/modules/reports/reportsRouter.ts`) powering real PostgreSQL reports for Management Dashboards, Students, Counselors, Study Analytics, Exam Analytics, and Finance with Jalali date filtering and pre-query + RLS role isolation (`admin`, `supervisor`, `counselor`, `finance`).
- Implemented server-side Persian RTL binary export builders (`server/modules/reports/exportService.ts`) using `ExcelJS` (RTL sheets, numeric formatting, formula-injection sanitization) and `PDFKit` (embedded `Vazirmatn-Regular.ttf` / `Vazirmatn-Bold.ttf`, mixed BiDi text shaping, KPI grid, and paginated tables) with immutable `report.exported` audit events.
- Built Persian Reporting & Export Center UI (`src/features/reports/ReportsCenterView.tsx`) with role-scoped report tabs, Jalali date presets & custom range validation, breakdown charts, sortable/searchable tables, and authenticated Blob downloads (`apiDownloadBlob`), plus automated Phase 8 backend (`tests/phase8.reports.test.ts`) and UI (`tests/phase8.ui.test.tsx`) test suites.

## [0.8.0] - 2026-12-02 (Phase 7)
### Added
- Built `/api/portals/student` and `/api/portals/parent` backend services (`server/modules/portals/portalsService.ts`) and Express router (`server/modules/portals/portalsRouter.ts`) enforced by role guards, PostgreSQL RLS, and explicit parent-child `student_guardians` relationship verification.
- Built Student Portal (`src/features/portals/StudentPortalView.tsx`) under `[data-theme="student"]` with personalized greeting, daily study goal progress bar, today/upcoming study schedule with quick study report submission, study/exam/subject progress charts, recent study logs & counselor feedback, exam results, notifications inbox, and deterministic metric-backed motivational achievements (`firstStudyLog`, `dailyGoalMaster`, `threeDayStreak`, `planAdherenceStar`, `sevenDayStreak`, `examAchiever`).
- Built Parent Portal (`src/features/portals/ParentPortalView.tsx`) under `[data-theme="parent"]` with multi-child selector, linked child profile & active counselor info, authorized study summaries, exam trend & subject mastery charts, chronological counseling updates (strictly omitting `privateNotes`), conditional read-only financial summary gated by `canViewFinance`, and notifications inbox.
- Added Persian portal translations (`src/locales/fa/portals.json`), portal TypeScript interfaces (`src/types/foundation.ts`), and automated Phase 7 backend (`tests/phase7.portals.test.ts`) and UI (`tests/phase7.ui.test.tsx`) test suites.

## [0.7.0] - 2026-12-01 (Phase 6)
### Added
- Built `/api/operations/*` backend operational services (`server/modules/operations/counselingService.ts`, `server/modules/operations/financeService.ts`) and Express router (`server/modules/operations/operationsRouter.ts`).
- Implemented calls (`phone_call`), counseling sessions (`in_person`, `online_video`), parent meetings (`parent_meeting`), counselor `privateNotes` redaction from parents/guardians, and follow-up task management with overdue detection (`GET /api/operations/counseling`, `POST /api/operations/interactions`, `PATCH /api/operations/interactions/:interactionId/follow-up`).
- Implemented recipient-scoped notification inbox and category-scoped notification dispatch (`GET/POST /api/operations/notifications`, `PATCH /api/operations/notifications/:id/read`, `POST /api/operations/notifications/read-all`) with live Notification Bell and popover in `AppShell`.
- Implemented strictly isolated financial ledger (`admin`, `finance`, and finance-authorized read-only `parent` with `can_view_finance = TRUE`): tuition contracts, transactional installment generator (`FOR UPDATE` locking and exact Rial integer division), standalone/contract invoices, safe voiding, duplicate-payment protection (`DUPLICATE_TRACKING_CODE`), overpayment rejection (`PAYMENT_EXCEEDS_BALANCE`), non-destructive payment reversals, student outstanding balances, financial KPIs, and immutable financial audit history (`GET /api/operations/finance/audit-history`).
- Built Persian RTL UI modules (`CounselingView`, `FinanceView`) and Persian operations dictionary (`src/locales/fa/operations.json`).
- Added automated Phase 6 backend (`tests/phase6.operations.test.ts`) and React UI (`tests/phase6.ui.test.tsx`) test suites.

## [0.6.0] - 2026-12-01 (Phase 5)
### Added
- Built `/api/education/*` backend services (`server/modules/education/educationService.ts`) and Express router (`server/modules/education/educationRouter.ts`) integrated with PostgreSQL (`PGlite` or `DATABASE_URL`), RLS actor enforcement, audit logs, and student notifications.
- Implemented weekly & daily study plan management (`GET/POST /api/education/study-plans`, `PATCH /api/education/study-plans/:planId`) with dynamic item scheduling, planned vs logged duration tracking, and completion percentage rollups.
- Implemented daily study report submission (`GET/POST /api/education/study-logs`) with duration/adherence summaries, historical daily series, and dedicated counselor feedback review (`POST /api/education/study-logs/:logId/feedback`).
- Implemented institutional exam management (`GET/POST /api/education/exams`, `PATCH /api/education/exams/:examId` restricted to `admin`/`supervisor`), subject and overall score upserts (`POST /api/education/exam-scores`), and historical exam trend + subject mastery analytics (`GET /api/education/analytics`).
- Built Persian RTL UI modules (`StudyPlanningView`, `StudyReportsView`, `ExamsAndAnalysisView`, `ProgressCharts`) and Persian education dictionary (`src/locales/fa/education.json`).
- Added automated Phase 5 backend (`tests/phase5.education.test.ts`) and React UI (`tests/phase5.ui.test.tsx`) test suites.

## [0.5.0] - 2026-12-01 (Phase 4)
### Added
- Built `/api/admin/*` backend administrative services (`server/modules/admin/adminService.ts`) and Express router (`server/modules/admin/adminRouter.ts`) integrated with PostgreSQL (`PGlite` local persistence or `DATABASE_URL`) and RLS actor transactions.
- Built Executive Management Dashboard (`ManagementDashboardView`) with real student, counselor capacity utilization, staff summary, recent assignments, and recent admin activity widgets.
- Built Student Management (`StudentsManagementView`) with assignment/grade/status filters, search, atomic student + optional guardian + initial counselor enrollment modal, edit modal, quick assign modal, and Student Profile History dialog (`StudentProfileHistoryDialog`).
- Built Counselor Management & Assignments (`CounselorsAndAssignmentsView`) with counselor caseload/capacity bars, add/edit counselor dialogs, capacity floor enforcement, student-counselor assignment matrix, unassignment confirmation, and full historical assignment ledger.
- Upgraded Staff Management (`AccountLifecycleView`) with role/status filters, client validation, and staff identity editing (`PATCH /api/admin/staff/:userId`).
- Upgraded Administrative Activity Monitoring (`AuditLogsView`) connected to `/api/admin/activity` with category filters, Persian action mapping, actor & source columns, and event metadata inspection dialog.
- Added automated Phase 4 backend (`tests/phase4.admin.test.ts`) and React UI (`tests/phase4.ui.test.tsx`) tests.

## [0.4.0] - 2026-12-01 (Phase 3)
### Added
- Authored version-controlled PostgreSQL migrations `0001`–`0008` in `db/migrations/` covering `profiles`, `students`, `guardians`, `student_guardians`, `counselor_assignments`, `study_plans`, `study_plan_items`, `study_logs`, `exams`, `exam_scores`, `interactions`, `tuition_contracts`, `invoices`, `payments`, `notifications`, and `audit_logs`.
- Implemented PostgreSQL Row-Level Security policies with recursion-safe `SECURITY DEFINER` helpers (`rls_is_student_owner`, `rls_is_counselor_assigned`, `rls_is_guardian_linked`, `rls_is_guardian_owner`) and immutable ledger/audit `BEFORE DELETE` triggers.
- Implemented Drizzle ORM schema (`server/db/schema.ts`), unified `pg.Pool` / `PGlite` client with `withActorTransaction` (`server/db/pgClient.ts`), and SHA-256 checksum-verified migration runner (`server/db/migrator.ts`).
- Implemented strict Zod schemas (`server/modules/core/validationSchemas.ts`) and transactional server data services (`server/modules/core/coreDataService.ts`) enforcing data ownership, counselor assignment scoping, `private_notes` redaction, financial isolation, and overpayment prevention.
- Verified clean-database migrations, idempotency, checksum tampering detection, rollbacks, and non-superuser RLS isolation via `tests/phase3.database.test.ts`.

## [0.3.0] - 2026-12-01 (Phase 2)
### Added
- Implemented `server.ts`, `server/db/authStore.ts` (`node:sqlite`), `server/middleware/security.ts`, `server/modules/auth/authRouter.ts`, and `server/modules/users/usersRouter.ts`.
- Authored PostgreSQL RLS & immutable audit log migration in `db/migrations/0001_identity_rbac_rls.sql`.
- Implemented `scrypt` password hashing, HMAC-SHA256 opaque Bearer sessions, session expiration/revocation, login rate limiting, brute-force account lockouts, first-run admin bootstrap, and single-use password recovery.
- Implemented server-side and database-layer RBAC + scope enforcement for `admin`, `supervisor`, `counselor`, `student`, `parent`, and `finance`.
- Built Account Lifecycle Management (`AccountLifecycleView`) and read-only Audit Log Viewer (`AuditLogsView`) connected to real protected APIs.
- Added automated authentication and privilege escalation security test suite (`tests/auth.security.test.ts`).

## [0.2.0] - 2026-12-01 (Phase 1)
### Added
- Configured Persian RTL global layout (`lang="fa"`, `dir="rtl"`) and bundled local `@fontsource/vazirmatn` weights (`300`–`700`).
- Implemented centralized semantic CSS design tokens in `src/index.css` for all 5 role themes (`admin`, `counselor`, `student`, `parent`, `finance`).
- Implemented English-only TypeScript i18n dictionary loader (`src/lib/i18n.ts`) with Persian JSON dictionaries (`src/locales/fa/*.json`), Jalali calendar formatter (`src/lib/jalali.ts`), and Persian numeral/currency formatters (`src/lib/formatters.ts`).
- Built reusable accessible UI primitives (`Button`, `Card`, `Input`, `Select`, `Textarea`, `Checkbox`, `Dialog`, `ConfirmDialog`, `DataTable`, `InlineAlert`, `LoadingSkeleton`, `EmptyState`, `ErrorState`, `ToastProvider`).
- Built Luxury Login Page with bespoke architectural editorial image (`login_sanctuary_hero`), validation, password toggle, forgot-password dialog, and role demo quick-entry.
- Built responsive role-aware `AppShell`, `RoleWorkspaceView` (with clearly labeled Phase 1 demo data), and `UiShowcaseView`.
- Added Vitest + React Testing Library UI tests in `tests/foundation.test.tsx`.

## [0.1.0] - 2026-12-01 (Phase 0)
### Added
- Created `ARCHITECTURE.md` with PRS, contradiction/alignment review, missing requirements audit, data ownership rules, modular monolith architecture, 7-role RBAC matrix, 5-theme design system tokens, directory layout, 10-phase roadmap, and acceptance criteria.
- Created `DATABASE_SCHEMA.md` with Mermaid ERD and 8-migration normalized PostgreSQL schema specification (including session CSRF digest, counseling reminders, and immutable payment ledger statuses).
- Created `SECURITY.md` with STRIDE threat model, zero-trust boundary architecture, session/CSRF/upload policies, PWA cache isolation rules, prioritized risk register, and verification gates.
- Created `PROJECT_STATUS.md`, `TEST_PLAN.md`, and `TODO.md` governance documents.
- Updated `metadata.json` and `index.html` metadata for NASTARAN CRM.
