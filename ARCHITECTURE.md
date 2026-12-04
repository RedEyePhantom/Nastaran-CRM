# NASTARAN CRM — System Architecture & Technical Specification

**Version:** 1.0.0 (Phase 0)  
**Status:** Draft for Phase 0 Approval  
**Target Environment:** Self-Hosted Infrastructure (Ubuntu LTS, Docker Compose, Nginx, PostgreSQL) & AI Studio Development Preview  

---

## 1. Product Requirements Specification (PRS)

### 1.1 Product Vision & Scope
NASTARAN CRM is an enterprise-grade educational counseling and academic management platform built for an Iranian educational counseling organization. It manages the complete lifecycle of students, parents/guardians, educational counselors, supervisors, financial operators, and executive leadership.

- **Initial Capacity:** < 100 active students, 5–15 counselors, supporting staff & parents.
- **Target Scalability:** Architecture prepared to scale cleanly to 5,000+ students and 200+ staff without schema or service rewrites.
- **Language & Localization Boundary:**
  - **Source Code, Identifiers, APIs, Database, Logs, Docs:** 100% English (ASCII-safe identifiers; zero non-English literals inside `.ts`/`.tsx`/`.sql` source files).
  - **User Interface & User Experience:** 100% natural, professional Persian (`fa-IR`), full RTL layout (`dir="rtl"`), Jalali calendar presentation (`fa-IR-u-ca-persian` / Jalali conversion utilities at the presentation layer only), localized Persian numerals, and bidirectional (`dir="ltr"`) isolation for phone numbers, national IDs, tracking codes, and currency figures where needed.
  - **Translation Isolation Pattern:** All Persian UI copy resides exclusively in structured JSON locale files (`src/locales/fa/*.json`) loaded via a strictly typed i18n dictionary layer (`t('module.key')`). This guarantees zero Persian characters ever appear in TypeScript/TSX source code.

### 1.2 User Personas & Roles
| Role Code | Persona | Primary Responsibilities |
| :--- | :--- | :--- |
| `super_admin` | Organization Administrator | Full system configuration, backup/audit access, role/permission governance, organization settings, all operational modules |
| `executive_manager` | Executive Manager | High-level KPIs, financial & academic performance analytics, counselor workload oversight, exportable executive reports |
| `supervisor` | Educational Supervisor | Overseeing counselor quality, reviewing student study plans/logs, managing counselor-student assignments, call/session oversight |
| `counselor` | Educational Counselor | Managing assigned students, creating daily/weekly study plans, reviewing study logs, recording exam scores, logging calls & sessions |
| `student` | Student | Viewing personal daily/weekly study plans, submitting daily study reports, tracking streaks/goals/badges, viewing exam analytics & notifications |
| `parent` | Parent / Guardian | Monitoring linked child(ren) study progress, exam trends, counselor session summaries, attendance, and viewing/paying child tuition invoices |
| `finance_operator` | Financial Operator | Managing student contracts, tuition invoices, installment schedules, payment recording, due-date reminders, financial reporting (isolated from academic notes) |

### 1.3 Core Functional Modules (12 Modules)
1. **Management Dashboard (`dashboard`):** KPIs (total/active students, active counselors, new registrations, pending follow-ups), financial summaries (role-gated), student & counselor performance overviews, activity feed, alerts, date range filtering (Jalali-aware), export actions.
2. **Student Management (`students`):** Profile CRUD, search & multi-criteria filtering, academic history, guardian linking, counselor assignment history, lifecycle status (`active`, `paused`, `graduated`, `archived`), activity timeline, secure document attachments, dedicated 360° student dashboard.
3. **Counselor Management (`counselors`):** Counselor profiles, capacity & workload metrics, student assignment management, performance indicators, counseling history, daily task queue, follow-up reminders.
4. **Educational Planning (`study_plans`):** Daily/weekly schedule builder, subject catalog mapping, planned duration targets, actual vs. planned tracking, missed-task flagging, revision history, completion rate tracking.
5. **Study Reports (`study_reports`):** Student-submitted daily logs per subject, duration, completion percentage, self/counselor quality rating, counselor feedback notes, weekly & monthly aggregated charts.
6. **Exams (`exams`):** Exam definition (title, date, type, max scores), bulk/individual score entry, subject percentages, raw scores, national/cohort ranks, T-score (`taraz`) metrics, historical trend comparison, automated weak-subject detection.
7. **Calls & Counseling (`counseling`):** Inbound/outbound phone call logs, 1:1 counseling sessions, parent meetings, structured session notes, follow-up scheduling, automated reminders, unified communication timeline.
8. **Financial Management (`finance`):** Student tuition contracts, invoice generation, installment plans, payment recording with tracking codes, outstanding balance calculation, due-date alerts, revenue reports. Strictly isolated from non-financial educational roles (`counselor`, `supervisor`, `student`).
9. **Staff Management (`staff`):** Staff user provisioning, RBAC role & granular permission overrides, account activation/suspension, session revocation, activity & workload monitoring.
10. **Reporting & Analytics (`reports`):** Student progress reports, counselor efficacy reports, financial statements, study/exam analytics, Jalali date range filters, PDF (printable RTL) and Excel (`.xlsx`) exports.
11. **Notifications (`notifications`):** In-app notification center, due follow-up triggers, missed study-plan alerts, installment due-date reminders, organization-wide announcements, read/unread state.
12. **System Settings (`settings`):** Organization profile & branding, role theme configuration, active academic year, subject & grade-level catalogs, permission matrix editor, backup policy configuration, read-only audit log viewer.

---

## 2. Architectural Audit: Contradictions, Missing Requirements, Ownership & Risks

Before finalizing Phase 0, the master specification was audited against the execution environment, Iranian educational counseling workflows, and security boundaries:

### 2.1 Architectural Contradictions & Resolutions
| Area | Master Specification | Workspace Reality / Constraint | Architectural Resolution |
| :--- | :--- | :--- | :--- |
| **Web Framework** | Recommends Next.js + React + TypeScript + Tailwind CSS. | The initialized workspace is **Vite 8 + React 19 + Tailwind CSS v4 + Express (`tsx server.ts`)** running on port 3000 inside an iframe. | **Adopt a Modular Monolith (React SPA + Express TypeScript API Server)** in the active workspace so preview, build, and tests run natively on port 3000 without breaking the Vite runner. Keep domain services, validation schemas, and API routes cleanly decoupled (`server/modules/*`) so every service boundary can run identically behind Nginx in Docker. |
| **Database & Auth Provider** | Recommends PostgreSQL + self-hosted Supabase when compatible. | Self-hosted Iran deployment requires zero external cloud dependencies; <100 initial students makes a full multi-container Supabase stack heavy and operationally brittle. | **Use PostgreSQL 16 directly via Drizzle ORM** with SQL-first migrations, UUID primary keys, and server-enforced object-level authorization. Implement **self-hosted Auth** using `argon2id` password hashing + opaque database-backed `HttpOnly` session cookies + CSRF verification. |
| **Source Code Language vs. Persian UI** | "Never write Persian, Arabic, or other non-English characters inside source code" AND "UI must be entirely Persian". | Hardcoding Persian JSX strings violates the English-only source code rule. | **Strict i18n Separation:** All `.ts`, `.tsx`, `.sql`, and `.md` files remain 100% English. All Persian text is stored exclusively in `src/locales/fa/*.json` and rendered via a type-safe `useTranslation()` hook. |
| **Dates & Currency** | Jalali UI dates + Gregorian DB storage; integer financial amounts. | JavaScript `Date` and SQL `timestamptz` are Gregorian; mixing Jalali strings into DB breaks sorting and range indexing. | **Store all dates as UTC `timestamptz` / `date` (ISO-8601) in PostgreSQL** and convert to Jalali solely in `src/lib/jalali.ts`. Store all money as `bigint` integer values in `IRR` with explicit `currency_code`. |
| **PWA Offline Mode vs. Financial/PII Security** | Requests PWA-ready interface alongside strict PII and financial data isolation. | Naive PWA service workers caching API JSON responses risk leaking student/financial data on shared family devices. | **App-Shell-Only Service Worker:** Cache static UI assets (fonts, CSS, JS, locales) only; strictly exclude `/api/*` and authenticated documents from offline browser caches, and clear client state on logout/session expiry. |

### 2.2 Identified Missing or Underspecified Requirements
1. **Password Recovery & Notification Delivery Channel (Iran Context):** Many high school students and parents do not actively check email; phone-based OTP/SMS (e.g., Kavenegar / Ghasedak / SMS.ir adapter) vs. admin-assisted reset vs. email reset is not specified. *Resolution needed before Phase 2/6.*
2. **Payment Gateway vs. Manual Ledger Entry:** It is unspecified whether tuition payments are recorded purely manually by `finance_operator` (card-to-card/POS tracking codes) or require an Iranian PSP online gateway callback (e.g., Zarinpal / Shaparak). *Default Phase 6 scope: Manual verified recording + optional webhook-ready adapter interface.*
3. **Counselor Reassignment Historical Visibility:** When Student X moves from Counselor A to Counselor B, should Counselor A lose all read access immediately, and should Counselor B see Counselor A's `private_notes`? *Proposed default: Counselor A loses active access immediately; Counselor B sees `summary` and academic history, while `private_notes` remain restricted to author + `supervisor`/`super_admin` unless explicitly shared.*
4. **Student Financial Ledger on Withdrawal/Archival:** Soft-deleting or withdrawing a student must **never** delete or mutate historical `tuition_contracts`, `invoices`, or `payments`.
5. **Exam T-Score (`taraz`) & Percentage Formula:** Clarify whether negative marking (`(3 * correct - wrong) / (3 * total) * 100`) is computed server-side from question counts or entered directly from external mock exam providers (Ghalamchi, Gaj, Maz, etc.). *Schema supports both raw counts and entered percentages/T-scores.*
6. **Data Retention & Legal Archival Policy:** Retention period for `audit_logs`, `student_documents`, and inactive accounts is unspecified. *Proposed default: `audit_logs` immutable 5-year retention; `student_documents` archived with student lifecycle.*

### 2.3 Data Ownership & Lifecycle Rules
| Entity / Domain | Primary Business Owner | Read Scope | Mutation / Transfer Rules | Deletion / Retention Rule |
| :--- | :--- | :--- | :--- | :--- |
| **User Accounts & Roles** | `super_admin` | `super_admin`, `executive_manager`, `supervisor` (counselors only) | Only `super_admin` assigns privileged roles (`super_admin`, `executive_manager`, `finance_operator`). Self-service limited to own password & contact preferences. | Soft delete (`deleted_at`) + immediate session revocation; hard delete prohibited if linked to audit/financial records. |
| **Student Profile & Documents** | Organization (`super_admin` / `supervisor`) | Active assigned `counselor`, linked `parent`, self (`student`), `finance_operator` (identity only) | `super_admin`/`supervisor` create & manage lifecycle; `counselor` updates academic fields for assigned students only. | Soft delete only (`deleted_at`). Documents stored outside webroot with UUID keys. |
| **Counselor Assignments** | `supervisor` / `super_admin` | `executive_manager`, assigned `counselor`, `student`, `parent` (counselor name only) | Atomic reassignment sets prior row `is_active = false, unassigned_at = now()` and inserts new active row inside one DB transaction. | Never deleted; preserved as historical assignment trail. |
| **Study Plans** | Assigned `counselor` | Student, linked `parent`, `supervisor`, `executive_manager` | Created/revised by assigned `counselor` (or `supervisor` override). Revisions increment `revision_number`. | Archived (`status = 'archived'`), never hard-deleted once published. |
| **Study Logs (Daily Reports)** | `student` (record creator) & Assigned `counselor` (reviewer) | Student, linked `parent`, assigned `counselor`, `supervisor` | `student` submits/edits own logs within configurable edit window (e.g., 48h); `counselor` adds `counselor_feedback` (cannot falsify student-logged minutes without audit trail). | Immutable after counselor review (`reviewed_at IS NOT NULL`). |
| **Exams & Subject Scores** | Academic Team (`counselor` / `supervisor`) | Student, linked `parent`, assigned `counselor`, `supervisor`, `executive_manager` | Entered/updated by `counselor` (scoped) or `supervisor`/`super_admin`. Every post-creation edit emits an `audit_logs` diff. | Soft archival only via exam lifecycle. |
| **Counseling & Call Records** | Authoring `counselor` | `summary`: student/parent/assigned counselor/supervisor; `private_notes`: authoring counselor, `supervisor`, `super_admin` | `counselor` logs calls/sessions for assigned students; `private_notes` strictly excluded from `student`, `parent`, and `finance_operator` projections. | Append-only after 24h lock (edits require audit log). |
| **Contracts, Invoices & Payments** | `finance_operator` & `super_admin` | `finance_operator`, `super_admin`, `executive_manager`, linked `parent` (read-only child invoices/payments) | Strictly blocked (`403`) for `counselor`, `supervisor`, `student`. Payments cannot be edited/deleted; corrections use explicit reversal (`status = 'reversed'`) + new entry. | **Hard delete strictly forbidden** across all financial tables. |
| **Audit Logs** | System (Automated) | `super_admin`, `executive_manager` (read-only) | Append-only (`INSERT` only). `UPDATE` and `DELETE` revoked from application DB role. | Minimum 5-year retention; included in encrypted backups. |

---

## 3. System Architecture

### 3.1 High-Level Modular Monolith Architecture
```text
+-----------------------------------------------------------------------+
|                        Client Browser (RTL / Persian)                 |
|  React 19 + TypeScript + Tailwind v4 + Role Theme Engine + i18n (fa)  |
+-----------------------------------+-----------------------------------+
                                    | HTTPS / JSON (HttpOnly Cookie + CSRF)
                                    v
+-----------------------------------------------------------------------+
|                     Nginx Reverse Proxy (Production)                  |
|            TLS Termination | Security Headers | Rate Limit            |
+-----------------------------------+-----------------------------------+
                                    | HTTP :3000
                                    v
+-----------------------------------------------------------------------+
|                  Express Application Server (server.ts)               |
|  +-----------------------+  +-------------------+  +---------------+  |
|  | Security Middleware   |  | Auth & RBAC Guard |  | Audit Logger  |  |
|  | (Helmet, CORS, Limit) |  | (Session + Scope) |  | (Immutable)   |  |
|  +-----------+-----------+  +---------+---------+  +-------+-------+  |
|              |                        |                    |          |
|  +-----------v------------------------v--------------------v-------+  |
|  |                    Modular Domain Services                      |  |
|  |  auth | users | students | counselors | planning | study_logs   |  |
|  |  exams | counseling | finance | reports | notifications | audit |  |
|  +--------------------------------+--------------------------------+  |
|                                   | Drizzle ORM (Parameterized SQL)   |
+-----------------------------------+-----------------------------------+
                                    | TCP :5432 (TLS in prod)
                                    v
+-----------------------------------------------------------------------+
|                    PostgreSQL 16 Relational Database                  |
|      Normalized Tables | UUID PKs | Constraints | Indexes | RLS       |
+-----------------------------------------------------------------------+
```

### 3.2 Request Lifecycle & Enforcement Pipeline
1. **Transport & Proxy (Prod):** Nginx terminates TLS 1.3, enforces HSTS, forwards `X-Request-ID` & `X-Forwarded-For`.
2. **Request Context Middleware:** Attaches a UUID `correlationId` to every request (`AsyncLocalStorage`) for structured logging and audit correlation.
3. **Security & Rate-Limiting Middleware:** Sets strict security headers (`CSP`, `X-Content-Type-Options`, `Referrer-Policy`), applies tiered rate limits (strict on `/api/auth/login`, `/api/auth/forgot-password`).
4. **Authentication Middleware:** Validates opaque session token from `HttpOnly`, `SameSite=Lax`, `Secure` cookie against `user_sessions` table (checking expiry, revocation, and user `status === 'active'`).
5. **Input Validation (Zod):** Validates params, query strings, and JSON bodies strictly before invoking any domain service.
6. **Authorization Guard (RBAC + Object-Level Scope):**
   - Verifies role permission (`module:action`).
   - Verifies object ownership/relationship (e.g., Counselor only accesses assigned students; Student only accesses own records; Parent only accesses linked children; Finance never accesses confidential counseling clinical notes; Educational roles never access financial tables).
7. **Transactional Domain Service:** Executes PostgreSQL transactions (`db.transaction`) for multi-table mutations and emits immutable `audit_logs` within the same transaction or guaranteed post-commit hook.
8. **Centralized Error Handler:** Maps typed domain errors (`AppError`) to safe, localized error codes without leaking stack traces or SQL details.

---

## 4. User Roles & Permission Matrix

Legend: `C` = Create, `R` = Read, `U` = Update, `D` = Soft Delete/Archive, `S` = Scoped (own / assigned / linked child only), `-` = Denied.

| Module / Resource | `super_admin` | `executive_manager` | `supervisor` | `counselor` | `student` | `parent` | `finance_operator` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Management Dashboard** | R (Full) | R (Full) | R (Academic) | R (Own Queue) | - | - | R (Finance KPI) |
| **Students** | C, R, U, D | R | R, U (Assign) | R (S), U (S) | R (Self) | R (Child) | R (Identity/Billing) |
| **Counselors** | C, R, U, D | R | R, U (Workload) | R (Self) | - | R (Assigned Name) | - |
| **Study Plans** | C, R, U, D | R | R, U | C (S), R (S), U (S) | R (Self) | R (Child) | - |
| **Study Reports** | R, U, D | R | R, U (Review) | R (S), U (Feedback) | C (Self), R (Self) | R (Child) | - |
| **Exams & Scores** | C, R, U, D | R | C, R, U | C (S), R (S), U (S) | R (Self) | R (Child) | - |
| **Calls & Counseling** | C, R, U, D | R (Summary) | R, U | C (S), R (S), U (S) | R (S-Public) | R (Child-Public) | - |
| **Financial Contracts/Invoices** | C, R, U, D | R | - | - | - | R (Child) | C, R, U, D |
| **Payments** | C, R, U, D | R | - | - | - | R (Child) | C, R, U |
| **Staff & Roles** | C, R, U, D | R | R (Counselors) | - | - | - | - |
| **Reports & Exports** | R, Export | R, Export | R, Export (Acad) | R, Export (S) | R (Self) | R (Child) | R, Export (Fin) |
| **Notifications** | C, R, U | C, R, U | C, R, U | R (Self), U (Read) | R (Self), U (Read) | R (Self), U (Read) | C (Fin), R, U |
| **System Settings & Audit Logs** | R, U | R (Audit) | - | - | - | - | - |

> **Isolation Rule:** Financial records (`contracts`, `invoices`, `installments`, `payments`) return `403 Forbidden` to `counselor`, `supervisor`, and `student`. Confidential counseling notes (`is_private_to_counselor = true`) are hidden from `finance_operator`, `student`, and `parent`.

---

## 5. Design System Specification

### 5.1 Unified Architecture via Semantic CSS Tokens
All five role themes share identical layout geometry, spacing scale (`4px` base grid), border radii (`8px`, `12px`, `16px`), elevation shadows, and motion curves (`cubic-bezier(0.22, 1, 0.36, 1)`). Only semantic CSS custom properties (`--bg-canvas`, `--bg-surface`, `--text-primary`, `--accent-primary`, `--accent-secondary`, `--border-subtle`) swap via `[data-theme="admin" | "counselor" | "student" | "parent" | "finance"]` on the root shell.

### 5.2 Typography & RTL Rules
- **Primary Persian Sans-Serif:** `Vazirmatn` (variable weight 300–800, bundled locally in `public/fonts/` for Iran self-hosted reliability without Google Fonts dependency).
- **Display / Editorial Accent:** `Vazirmatn` Display weights with tuned letter-spacing (`0`) and generous Persian line-height (`1.75` body, `1.35` headings).
- **Tabular Numerals:** `font-variant-numeric: tabular-nums` enforced on all KPIs, exam percentages, T-scores, timers, and financial tables.
- **Bidirectional Discipline:** Phone numbers, tracking IDs, email addresses, and negative/positive numeric deltas wrapped in `<bdi dir="ltr">`.

### 5.3 Role Visual Identities
| Theme Key | Assigned Roles | Aesthetic Character | Palette Tokens |
| :--- | :--- | :--- | :--- |
| `admin` | `super_admin`, `executive_manager`, `supervisor` | Corporate Luxury & Authority | Deep Navy `#0F172A`, Charcoal `#1E293B`, Warm Ivory `#FAF8F5`, Champagne Gold `#B4925A`, Soft Slate `#64748B` |
| `counselor` | `counselor` | Organized, Calm, Focused | Deep Teal `#0F766E`, Muted Steel Blue `#3B6E8C`, Soft Cream `#FBF9F5`, Sage `#6B9080`, Warm Sand `#E7E2D8` |
| `student` | `student` | Motivating, Youthful, Energetic (non-childish) | Sky Blue `#0284C7`, Soft Lavender `#7C3AED`, Warm Coral `#F97316`, Mint `#10B981`, Sunlight `#F59E0B`, Crisp Off-White `#F8FAFC` |
| `parent` | `parent` | Calm, Trustworthy, Reassuring | Soft Teal `#115E59`, Warm White `#FDFCF9`, Muted Blue `#475569`, Light Sage `#D1FAE5` |
| `finance` | `finance_operator` | Precise, Minimal, Institutional | Forest Green `#14532D`, Ink Navy `#0F172A`, Cool Neutral `#F1F5F9`, Crisp White `#FFFFFF` |

### 5.4 Luxury Login Experience Blueprint
- Split editorial full-viewport layout on desktop (single focused focal column on mobile).
- Atmospheric architectural surface with subtle warm radial illumination, institution emblem, and refined Persian typography.
- Accessible form controls: clear labels, inline validation, password visibility toggle, secure "keep session active" toggle, modal/sub-flow for password recovery request, non-blocking loading spinner, and polite `aria-live` error feedback.

---

## 6. Project Directory Structure

```text
nastaran-crm/
├── ARCHITECTURE.md
├── DATABASE_SCHEMA.md
├── SECURITY.md
├── PROJECT_STATUS.md
├── TEST_PLAN.md
├── CHANGELOG.md
├── TODO.md
├── package.json
├── tsconfig.json
├── vite.config.ts
├── index.html
├── server.ts                          # Express + Vite middleware / static prod entry
├── docker/
│   ├── Dockerfile
│   ├── docker-compose.yml
│   └── nginx/default.conf
├── db/
│   ├── migrations/                    # Versioned SQL migrations
│   └── seeds/                         # Development seed scripts (English code only)
├── server/
│   ├── config/                        # Env validation, security constants
│   ├── db/                            # PostgreSQL pool, Drizzle schema & client
│   ├── middleware/                    # Auth, RBAC, rateLimit, correlationId, errorHandler
│   ├── modules/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── students/
│   │   ├── counselors/
│   │   ├── study-plans/
│   │   ├── study-reports/
│   │   ├── exams/
│   │   ├── counseling/
│   │   ├── finance/
│   │   ├── reports/
│   │   ├── notifications/
│   │   ├── settings/
│   │   └── audit/
│   └── utils/                         # Logger, pagination, crypto, validation helpers
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── index.css                      # Tailwind v4 + semantic theme tokens
│   ├── locales/
│   │   └── fa/                        # All Persian UI dictionaries (JSON only)
│   ├── lib/
│   │   ├── i18n.ts                    # Typed translation helper
│   │   ├── jalali.ts                  # Gregorian <-> Jalali presentation formatters
│   │   ├── formatters.ts              # Persian numerals, IRR/IRT currency, phone BDI
│   │   └── apiClient.ts               # Typed fetch wrapper with CSRF & auth handling
│   ├── theme/                         # Role-to-theme mapping & token definitions
│   ├── components/
│   │   ├── ui/                        # Accessible RTL primitives (Button, Input, Modal, Table...)
│   │   ├── layout/                    # AppShell, Sidebar, Topbar, Breadcrumbs
│   │   └── charts/                    # Meaningful academic & financial data visualizations
│   ├── features/                      # Domain-isolated React feature views
│   │   ├── auth/
│   │   ├── dashboard/
│   │   ├── students/
│   │   ├── counselors/
│   │   ├── planning/
│   │   ├── study-reports/
│   │   ├── exams/
│   │   ├── counseling/
│   │   ├── finance/
│   │   ├── staff/
│   │   ├── reports/
│   │   ├── notifications/
│   │   ├── portals/                   # Student & Parent dedicated experiences
│   │   └── settings/
│   └── types/                         # Shared TypeScript DTOs & domain contracts
└── tests/
    ├── unit/
    ├── integration/
    ├── security/
    └── e2e/
```

---

## 7. Phased Development Roadmap

| Phase | Name | Primary Deliverables | Exit Gate |
| :---: | :--- | :--- | :--- |
| **0** | Requirements & Architecture | `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `SECURITY.md`, `PROJECT_STATUS.md`, governance files | Architecture approved by stakeholder |
| **1** | Foundation | Tailwind v4 RTL setup, `Vazirmatn` font, 5-role theme tokens, i18n JSON engine, Jalali/currency utilities, UI primitives, Luxury Login UI, App Shell | Typecheck + Lint + Responsive RTL UI verified |
| **2** | Authentication & Authorization | Argon2id auth, opaque DB sessions, CSRF, rate limiting, RBAC + scope guards, password recovery flow, auth security tests | All auth & isolation tests pass |
| **3** | Database & Core Backend | Drizzle PostgreSQL schema, SQL migrations, indexes, Zod validation, transactional services, immutable audit log service, DB integration tests | Migrations verified + integration tests pass |
| **4** | Management Modules | Student 360° CRM, Counselor management, Staff/Role management, Assignment workflows, Management Dashboard | CRUD + RBAC verified end-to-end |
| **5** | Educational Modules | Study Planning, Daily Study Reports, Exam & T-Score Analytics, Weak-subject detection | Planning/scoring workflows verified |
| **6** | Operational Modules | Calls & Counseling timeline, Financial contracts/invoices/installments/payments, Notification engine | Financial isolation & workflow tests pass |
| **7** | Student & Parent Portals | Motivating Student Portal (streaks, badges, daily log) & calm Parent Portal (progress, meetings, invoices) | Parent-child isolation tests pass |
| **8** | Reporting & Exports | Printable RTL PDF views, Excel `.xlsx` exports, Management/Academic/Financial reports | Export accuracy & auth checks verified |
| **9** | Security & QA | Full Vitest + Playwright regression, OWASP security audit, backup/restore drill, WCAG 2.2 AA audit | Zero critical/high findings |
| **10** | Deployment | Docker production configuration, Reverse proxy, HTTPS, automated encrypted `pg_dump` backups, `/api/health` | Production runbook verified |

---

## 8. Phase 0 Acceptance Criteria

Phase 0 is accepted only when all of the following verifiable criteria are satisfied:
1. **Requirements Completeness:** All 12 core functional modules and 7 user personas are mapped with explicit boundaries and zero unaddressed contradictions.
2. **Schema Normalization & Integrity:** Every domain entity has a UUID PK, explicit foreign keys, check constraints, indexes, integer currency (`bigint`), and UTC temporal columns documented in `DATABASE_SCHEMA.md` with a Mermaid ERD.
3. **Security & Ownership Traceability:** Every role has an explicit permission rule, every sensitive record (`private_notes`, financial ledgers, student PII) has an explicit ownership and isolation rule, and all STRIDE threats map to concrete server-side mitigations in `SECURITY.md`.
4. **Strict Language Separation:** 100% of Phase 0 documentation and planned source structure uses English-only identifiers and prose, while defining the JSON i18n architecture (`src/locales/fa/*.json`) for 100% Persian RTL UI delivery.
5. **Honest Deployment State:** Documentation accurately reflects that no database, server, or container infrastructure has been deployed yet; Phase 1 remains blocked until explicit stakeholder approval.
