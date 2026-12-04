# NASTARAN CRM — Engineering Backlog & Next Steps

## Completed Phases
- [x] **Phase 0**: System architecture, ERD, security threat model, and governance docs.
- [x] **Phase 1**: Persian RTL foundation, Vazirmatn local fonts, 5 role themes, typed JSON i18n, UI primitives, Luxury Login, and AppShell.
- [x] **Phase 2**: Server-side `scrypt` authentication, opaque Bearer sessions, RBAC + DB-scoped guards, rate limiting, account lockout, recovery tokens, and immutable audit logs.
- [x] **Phase 3**: PostgreSQL migrations (`0001`–`0008`), Drizzle ORM schema, checksum migrator, Zod schemas, transactional services, financial/audit triggers, and RLS isolation.
- [x] **Phase 4**: Executive Dashboard, Student Management & Profile History, Counselor Management & Assignments, Staff Lifecycle, and Activity Monitoring.
- [x] **Phase 5**: Weekly Study Planning, Study Log Submission & Counselor Feedback, Exam Management, Subject Scores & Analytics, and Progress Charts.
- [x] **Phase 6**: Calls, Counseling Sessions, Parent Meetings, Follow-Ups, Notifications Inbox/Bell, Tuition Contracts, Installments, Invoices, Duplicate-Protected Payments, and Financial Audit History.
- [x] **Phase 7**: Dedicated Student Portal and Parent Portal with strict parent-child authorization, `privateNotes` redaction, and conditional finance gating.
- [x] **Phase 8**: Student, Counselor, Study, Exam, Financial, and Management Reports (`/api/reports/*`), Jalali calendar filtering, and RTL Excel + Persian PDF exports.
- [x] **Phase 9**: Full QA & Security Review (`SECURITY_REVIEW.md`), Dialog focus-stealing fix, strict ISO calendar validation, bounded rate limiting, malformed JSON/oversized error handlers, backup/restore verification (`server/db/backupService.ts`), dependency audit, and 15-suite / 54-test verification pass.

- [x] **Phase 10 (Artifacts)**: Production `Dockerfile`, `.dockerignore`, `docker-compose.yml`, Nginx TLS 1.2/1.3 reverse proxy, env validation, `db:migrate` / `backup:create` / `backup:restore` CLI tools, encrypted backups, `/api/health/ready`, Prometheus `/api/metrics` + alerts, structured JSON logs, `DEPLOYMENT.md`, rollback procedure, and `PRODUCTION_READINESS.md`.

## Live Operator Rollout Checklist (On Target Iranian Cloud VPS)
- [ ] Provision VPS + PostgreSQL credentials in `.env` (`chmod 600 .env`) outside repository.
- [ ] Run `docker compose build`, `docker compose run --rm migrate`, and `docker compose up -d app backup nginx`.
- [ ] Issue production TLS certificate via `./deploy/scripts/init-letsencrypt.sh` and verify `https://<DOMAIN_NAME>/api/health/ready`.
- [ ] Wire live Iranian SMS gateway adapter (`Kavenegar` / `SMS.ir`) for password recovery token delivery if external SMS delivery is required.
- [ ] Run clean-target restore drill in staging (`./deploy/scripts/restore-backup.sh`) and off-site S3/Object Storage backup sync.
- [ ] Run Playwright headless Chromium RTL/layout/contrast check across mobile (`375px`), tablet (`768px`), and desktop (`1440px`) viewports in staging.
