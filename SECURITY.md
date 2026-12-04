# NASTARAN CRM — Security Architecture & Threat Model

**Security Posture:** Defense-in-Depth, Zero-Trust Client Boundary, Server-Enforced Authorization  
**Target Compliance Goals:** OWASP ASVS Level 2 baseline, WCAG 2.2 AA accessibility alignment, strict PII & Financial Data Isolation.

---

## 1. Security Boundaries

```text
[Untrusted Zone]                [DMZ / Edge]                 [Trusted Application Tier]          [Data Tier]
Public Internet / Browser  -->  Nginx (TLS 1.3, Rate Limit)  -->  Express API (Auth + RBAC)  -->  PostgreSQL 16
(RTL React SPA)                 (Security Headers)               (Zod + Scope + Audit)            (Least-Privilege Role)
```

1. **Client-Side Zero Trust:** The React frontend holds **no secrets**, **no service keys**, and **no authoritative permission state**. UI visibility controls exist solely for UX; every read/write operation is re-authenticated and re-authorized server-side.
2. **Database Least Privilege:** The application DB user (`nastaran_app`) holds `SELECT, INSERT, UPDATE, DELETE` on operational tables and **only `INSERT, SELECT`** on `audit_logs` (preventing log tampering even by compromised app logic). Schema migrations run under a separate migration role (`nastaran_migrator`).
3. **Financial & Clinical Isolation Boundary:**
   - Financial routes (`/api/finance/*`) enforce strict role allowlisting (`super_admin`, `executive_manager`, `finance_operator`, and scoped read-only for `parent` on own child's invoices).
   - Counselor private session notes (`counseling_sessions.private_notes`) are stripped at the SQL projection/serializer layer for `student`, `parent`, and `finance_operator`.

---

## 2. Threat Model (STRIDE Matrix)

| Threat Category | Concrete Attack Scenario | Impact | Mitigation Controls |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Credential stuffing or brute-force guessing against `/api/auth/login` or password reset | Account takeover | `argon2id` password hashing; progressive IP + account rate limiting; temporary account lockout after 5 failed attempts (`locked_until`); uniform error responses (`401`) without username enumeration. |
| **Tampering** | Modifying JSON payloads to inject `role: 'super_admin'`, negative payment amounts, or forging `student_id` | Privilege escalation / financial fraud | Strict Zod schemas rejecting unknown fields (`z.object(...).strict()`); server derives `actor_user_id` and `role` solely from session lookup; DB `CHECK` constraints (`amount_paid > 0`). |
| **Tampering (Session/CSRF)** | Cross-site request forgery or XSS stealing auth tokens | Unauthorized actions | Opaque random 256-bit session tokens stored hashed (`SHA-256`) in `user_sessions`; delivered via `HttpOnly; Secure; SameSite=Lax` cookies; CSRF origin/header verification (`X-CSRF-Token` double-submit on state-changing requests). |
| **Repudiation** | Staff denies altering exam grades, deleting a contract, or reassigning a student | Compliance & trust failure | Mandatory transactional append-only `audit_logs` capturing `actor_user_id`, `action`, `target_entity`, `target_record_id`, `correlation_id`, `ip_address`, and redacted metadata. |
| **Information Disclosure (IDOR)** | Counselor A requests `/api/students/:id` belonging to Counselor B; Parent A requests Invoice of Student B | Student PII / financial leak | Object-level authorization middleware (`assertCanAccessStudent(actor, studentId)`) querying `counselor_assignments` or `student_guardians` on every single-record and list endpoint. |
| **Information Disclosure (Logs/Errors)** | Stack traces, SQL syntax, or tokens leaked in API errors or server logs | Reconnaissance aid | Centralized error mapper returning safe error codes in production; redaction filter scrubbing `password`, `token`, `authorization`, `cookie` from logs and `audit_logs.metadata`. |
| **Denial of Service** | Oversized file uploads, expensive unpaginated queries, or login floods | Service outage | Mandatory pagination caps (`max limit = 100`); Multer/stream upload limit (`10MB`); Nginx body-size limits + per-IP rate limiting (`express-rate-limit`). |
| **Malicious File Upload** | Uploading SVG/HTML with embedded XSS or executable scripts disguised as PDF/JPEG | Stored XSS / RCE | Strict MIME + magic-byte inspection (`pdf`, `jpg`, `png`, `webp` only); randomized UUID storage keys stored **outside** public static directories; served only via authenticated `/api/documents/:id/download` with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`. |

---

## 3. Authentication & Session Policy

1. **Password Policy:** Minimum 10 characters, complexity verified server-side, hashed with `argon2id` (memory cost >= 64 MiB, time cost >= 3, parallelism >= 1).
2. **Session Lifecycle:**
   - Default session TTL: 8 hours (configurable in `organization_settings`, bounded 15 min – 24 hrs).
   - Idle timeout + absolute expiration enforced server-side.
   - Changing password or suspending an account immediately revokes all active rows in `user_sessions` for that `user_id`.
3. **Password Recovery:**
   - Generates cryptographically random token (`crypto.randomBytes(32)`), stores only `SHA-256` hash in `password_reset_tokens` with 15-minute expiration and single-use flag (`used_at`).
   - Always returns generic success acknowledgment to prevent account enumeration.

---

## 4. HTTP Security Headers & Transport

Enforced via Nginx (production) and Express `helmet` middleware:
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` (HTTPS production)
- `Content-Security-Policy`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'self'` (adjusted only for AI Studio preview iframe compatibility when running in preview mode)
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

---

## 5. Secrets & Backup Security

- **Environment Secrets:** `SESSION_SECRET`, `DATABASE_URL`, `BACKUP_ENCRYPTION_KEY` loaded strictly via environment variables (never committed to git, never prefixed with `VITE_`).
- **Automated Backups (Phase 10):** Daily `pg_dump --format=custom` compressed and encrypted via symmetric GPG/AES-256 (`BACKUP_ENCRYPTION_KEY`) prior to off-host storage, with periodic automated restore drills documented in `TEST_PLAN.md`.

---

## 6. PWA & Client-Side Cache Isolation

- **Static Assets Only:** Service worker caching is strictly restricted to versioned static shell assets (bundled JS, CSS, local `Vazirmatn` font files, and `src/locales/fa/*.json`).
- **Zero Authenticated API Caching:** All `/api/*` responses and `/api/documents/*` downloads must set `Cache-Control: no-store, private` and are never persisted in browser Cache Storage, `localStorage`, or IndexedDB.
- **Session Teardown:** Logging out or receiving `401 Unauthorized` immediately clears all in-memory query caches so subsequent users on a shared home/counseling device cannot inspect prior data.

---

## 7. Prioritized Security Risk Register (Phase 0 Baseline)

| Risk ID | Risk Description | Likelihood | Impact | Planned Mitigation Phase |
| :--- | :--- | :---: | :---: | :--- |
| **SEC-01** | Cross-tenant / IDOR access to unowned student profiles, private counselor notes, or invoices | Medium | Critical | Phase 2–4 (Object-level scope guards + negative integration tests) |
| **SEC-02** | Privilege escalation via mass-assignment or client-tampered role claims | Low | Critical | Phase 2 (Strict Zod `.strict()` DTOs + server-derived actor role) |
| **SEC-03** | Brute-force credential stuffing against student/parent phone logins | High | High | Phase 2 (Argon2id + progressive IP/account lockouts + rate limiter) |
| **SEC-04** | Stored XSS or malware distribution via uploaded student documents | Medium | High | Phase 4 (Magic-byte validation + non-webroot UUID storage + `nosniff`) |
| **SEC-05** | Shared-device data exposure via PWA service worker or browser history caching | Medium | High | Phase 1–2 (`Cache-Control: no-store` on APIs + logout cache purge) |
| **SEC-06** | Unencrypted database backups or secret leakage in deployment artifacts | Low | Critical | Phase 10 (AES/GPG encrypted `pg_dump` + non-committed `.env` secrets) |

---

## 8. Security Verification Gate (Pre-Production)

The platform will NOT be declared production-ready until automated tests verify:
- Unauthenticated requests to every `/api/*` endpoint (except `/api/auth/login`, `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/health`) return `401`.
- Cross-role and cross-student IDOR tests return `403`.
- SQL injection & XSS payloads are neutralized and rejected by Zod + parameterized Drizzle queries.
- Rate-limiting triggers `429` under simulated brute-force load.
- Audit log immutability and secret-redaction checks pass.
