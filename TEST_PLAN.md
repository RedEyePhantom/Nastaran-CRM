# NASTARAN CRM — Test Plan & Verification Strategy

**Testing Stack:** Vitest (Unit, Integration, API E2E, Security, RTL/Accessibility React Testing Library, Backup Recovery), TypeScript (`tsc --noEmit`), Vite Build (`vite build`), Dependency Audit (`bun audit`), and Staging Playwright (pre-deploy Phase 10)  
**Policy:** No test suite is ever marked as passed unless actually executed in the active environment.

---

## 1. Executed Test Suites (Verified in Phase 9: 15 Files, 54 Tests Passing)

| Suite File | Domain Coverage | Test Count |
| :--- | :--- | :---: |
| `tests/auth.security.test.ts` | `scrypt` authentication, lockout after 5 attempts, RBAC & DB privilege-escalation blocks, session revocation. | 7 |
| `tests/phase3.database.test.ts` | Clean PG migrations (`0001`–`0008`), SHA-256 tamper detection, single active counselor constraint, RLS policies, immutable triggers. | 7 |
| `tests/phase4.admin.test.ts` | Admin/supervisor scope boundaries, counselor creation, capacity limits, assignment/unassignment transactions. | 2 |
| `tests/phase5.education.test.ts` | Weekly study plans, daily study logs, counselor feedback, exams, subject/overall scores, parent/counselor boundaries. | 2 |
| `tests/phase6.operations.test.ts` | Counseling calls/meetings, private-note redaction, follow-ups, notifications, isolated finance ledger, duplicate-payment protection. | 2 |
| `tests/phase7.portals.test.ts` | Student portal schedule/achievements/goals, strict parent-child linking, private-note stripping, `canViewFinance` gating. | 2 |
| `tests/phase8.reports.test.ts` | Jalali leap/non-leap accuracy, all 6 live PG reports, role scoping, RTL Excel (`.xlsx`) & Vazirmatn PDF exports. | 4 |
| `tests/phase9.qa-security.test.ts` | Unit tests, 401/400/413/429 hardening, 17 invalid-input regression tests, SQLi/XSS/formula checks, 6-role auth matrix, DB consistency verifier (`runDatabaseConsistencyChecks`), latency benchmarks, and clean-target backup/restore + tamper drill. | 9 |
| `tests/foundation.test.tsx` | Persian RTL foundation, Login validation, password visibility toggle, password recovery dialog, shell navigation. | 4 |
| `tests/phase4.ui.test.tsx` | Executive dashboard retry state, student enrollment modal, counselor/staff workflows, activity log inspection. | 1 |
| `tests/phase5.ui.test.tsx` | Counselor study planning/feedback/exam scoring modals & charts, read-only student educational flows, error recovery. | 3 |
| `tests/phase6.ui.test.tsx` | Counselor notifications & follow-ups UI, finance payment recording & duplicate-tracking error surface, read-only parent finance view. | 3 |
| `tests/phase7.ui.test.tsx` | Student & Parent Portal warm themes, quick-log modal, child switcher, restricted access notices. | 3 |
| `tests/phase8.ui.test.tsx` | Reporting Center report tabs, Jalali preset/custom range validation, XLSX/PDF downloads, finance tab isolation. | 2 |
| `tests/phase9.rtl-a11y.test.tsx` | RTL `dir="rtl"` & `lang="fa"`, skip-to-content navigation, `aria-current="page"`, modal `aria-modal`/Escape/focus-restoration, notification popover Escape dismissal, accessible control labeling. | 3 |
| `tests/phase10.production.test.ts` | Runtime env validation (`ENFORCE_PROD_SECRETS`), PG SSL mode parsing (`DATABASE_URL`/`PGSSLMODE`), structured log credential redaction, `/api/health` & `/api/health/ready` probes, `/api/metrics` Prometheus format & token/IP guard, encrypted AES-256-GCM backup/restore roundtrip, and `BACKUP_DIR` path confinement. | 7 |

---

## 2. Live Staging Verification Remaining

- Build and boot full Docker Compose topology (`postgres:16-alpine`, `migrate`, `app`, `backup`, `nginx`) on target Linux host.
- Multi-viewport headless Chromium Playwright suite (`375px`, `768px`, `1440px`) against the live HTTPS Nginx staging origin.
