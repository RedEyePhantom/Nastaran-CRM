# NASTARAN CRM — Production Deployment & Operations Guide (Iranian Cloud Infrastructure)

**Target Stack:** Ubuntu 22.04/24.04 LTS + Docker Engine 26+ + Docker Compose v2 + Nginx 1.27 + PostgreSQL 16 + Node.js 22 LTS  
**Application Port (Internal):** `3000` (proxied behind Nginx `80`/`443` with TLS 1.2/1.3)

---

## 1. Iranian Cloud Infrastructure Prerequisites

1. **Compute & Network (VPS / IaaS — ArvanCloud, AbrDeraz, Parspack, or AsianTech)**
   - Minimum recommended VPS: 2 vCPU, 4 GB RAM, 40 GB NVMe SSD.
   - Firewall (`ufw` / Cloud Security Group): Allow inbound **TCP 22** (SSH restricted by IP/VPN), **TCP 80** (ACME challenge + HTTPS redirect), and **TCP 443** (HTTPS). Block direct external access to ports `3000` and `5432`.
   - Timezone synchronization: Enable NTP and keep containers on `Asia/Tehran` (defaulted in `docker-compose.yml`).

2. **DNS & CDN Considerations**
   - Point your domain A record (e.g., `crm.example.ir`) to the server public IPv4.
   - If fronting with **ArvanCloud CDN**:
     - Temporarily set CDN proxy mode to **DNS-Only (Grey Cloud)** during initial Let's Encrypt issuance (`./deploy/scripts/init-letsencrypt.sh`).
     - After certificate issuance, set SSL/TLS mode to **Full (Strict)** so end-to-end TLS encryption is enforced between ArvanCloud edge and Nginx.

3. **Iranian Registry & Mirror Configuration (Optional)**
   - If outbound Docker Hub or npm registry access is throttled or filtered on your datacenter network:
     - Configure Docker daemon registry mirrors in `/etc/docker/daemon.json` (`"registry-mirrors": ["https://docker.arvancloud.ir"]`) and run `systemctl restart docker`.
     - Pass `--build-arg NPM_CONFIG_REGISTRY=https://mirror-npm.runflare.com` (or your internal Nexus/Verdaccio URL) when building the image.

---

## 2. Environment Variable Setup

Never store real secrets in Git. Create `/opt/nastaran-crm/.env` from `.env.example` with restricted permissions:

```bash
cp .env.example .env
chmod 600 .env
```

Generate cryptographically random secrets directly on the host:

```bash
# Generate 64-char hex SESSION_HMAC_KEY
openssl rand -hex 32

# Generate strong PostgreSQL password
openssl rand -base64 24

# Generate optional backup encryption key and Prometheus metrics token
openssl rand -hex 32
openssl rand -hex 24
```

Populate `.env` using generated values and verify these mandatory fields:

| Variable | Description |
| :--- | :--- |
| `NODE_ENV` | Set to `production`. |
| `ENFORCE_PROD_SECRETS` | Set to `true` so startup fails fast if secrets or DB variables are missing. |
| `SESSION_HMAC_KEY` | At least 32 characters (use 64-char hex). Kept strictly outside `.env.example` default exports. |
| `PGDATABASE`, `PGUSER`, `PGPASSWORD` | Credentials shared between `postgres`, `migrate`, `app`, and `backup` services. |
| `PGSSLMODE` | `disable` on isolated internal Docker bridge; `require` or `verify-full` (+ `PGSSLROOTCERT`) when using external managed PostgreSQL. |
| `BACKUP_ENCRYPTION_KEY` | Optional AES-256-GCM passphrase (>= 16 chars) encrypting `.json.enc` backup bundles. |
| `BACKUP_RETENTION_DAYS` | Retention window in days (default `30`). |
| `METRICS_TOKEN` | Bearer/header token protecting `GET /api/metrics`. |
| `DOMAIN_NAME`, `CERTBOT_EMAIL` | Production FQDN and ACME email for Let's Encrypt TLS. |

---

## 3. Build, Migration, and First Startup

1. **Build the Docker images (with optional npm mirror):**
   ```bash
   docker compose build --build-arg NPM_CONFIG_REGISTRY=https://registry.npmjs.org
   ```

2. **Start PostgreSQL and execute checksum-verified migrations:**
   ```bash
   docker compose up -d postgres
   docker compose run --rm migrate
   ```
   The migration runner (`server/cli/migrate.ts`) applies SQL migrations `0001`–`0008`, enforces the `nastaran_app` non-superuser RLS role, and seeds baseline academic catalogs (`academic_years`, `grade_levels`, `subjects`, `organization_settings`).

3. **Start the application, backup scheduler, and Nginx proxy:**
   ```bash
   docker compose up -d app backup nginx
   ```

4. **Issue Let's Encrypt TLS certificates & reload Nginx:**
   ```bash
   ./deploy/scripts/init-letsencrypt.sh
   ```
   Schedule monthly/daily certificate renewal via host cron (`certbot renew` mounting the same webroot/volume + `docker compose exec nginx nginx -s reload`).

---

## 4. Health Checks, Structured Logs & Monitoring

- **Liveness Probe:** `GET /api/health` returns `200 OK` JSON (`status`, `service`, `env`, `uptimeSeconds`, `timestamp`).
- **Readiness Probe:** `GET /api/health/ready` verifies `AuthStore` SQLite (`SELECT 1`) and PostgreSQL `schema_migrations` availability. Returns `200 {"status":"ready",...}` or `503 {"status":"degraded",...}`.
- **Structured JSON Logs:** Application logs (`server/utils/logger.ts`) and Nginx JSON access logs write single-line structured JSON with `correlationId`, HTTP status, latency, and automatic redaction of tokens, cookies, passwords, and connection strings.
  ```bash
  docker compose logs -f --tail=100 app nginx
  ```
- **Prometheus Monitoring:** `deploy/monitoring/prometheus.yml` scrapes `GET /api/metrics` (protected by `METRICS_TOKEN` + Nginx RFC1918 subnet ACLs). `deploy/monitoring/alerts.yml` defines alerts for downtime, DB readiness failure (`nastaran_db_ready == 0`), 5xx spikes, auth failure spikes, and P95 latency > 1000ms.

---

## 5. Automated Backups & Restoration Procedure

- **Automated Schedule:** The `backup` service executes `node /app/server/cli/backup.ts` every `BACKUP_INTERVAL_SECONDS` (default `86400`s / 24h), writing timestamped bundles (`nastaran-backup-<UTC>.json` or `.json.enc` when `BACKUP_ENCRYPTION_KEY` is configured) plus companion `.sha256` digests into `/var/backups/nastaran`, then safely pruning bundles older than `BACKUP_RETENTION_DAYS`.
- **Manual Snapshot:**
  ```bash
  docker compose exec app node server/cli/backup.ts
  ```
- **Recommended Off-Site Copy:** Sync `/var/lib/docker/volumes/nastaran_backup_data/_data` (encrypted `.json.enc` + `.sha256`) nightly to ArvanCloud Object Storage (S3) or a secondary server via `rclone` / `restic`.
- **Verified Restoration Procedure (`deploy/scripts/restore-backup.sh`):**
  1. Ensure the target database volumes (`pg_data`, `auth_data`) are freshly initialized (restoration refuses dirty targets to prevent accidental partial overwrites).
  2. Run:
     ```bash
     ./deploy/scripts/restore-backup.sh nastaran-backup-YYYY-MM-DD_HH-MM-SS-MMMZ.json.enc
     ```
  3. The restore script stops `app` & `backup`, verifies the `.sha256` sidecar + AES-256-GCM tag + bundle checksum, restores all 26 PostgreSQL tables and 4 SQLite AuthStore tables transactionally, runs `runDatabaseConsistencyChecks` (`7/7` invariants), and brings services back online.

---

## 6. Rollback Procedure

Execute an immediate rollback whenever post-deployment readiness checks (`/api/health/ready`) fail or elevated 5xx errors appear:

### A. Application Version Rollback (No Breaking Schema Change)
1. Tag each release before deploying (`git tag release-YYYYMMDD-HHMM` and `docker tag nastaran-app:latest nastaran-app:previous`).
2. Restore the previous application tag and restart with zero schema downtime:
   ```bash
   docker compose stop app
   docker tag nastaran-app:previous nastaran-app:latest
   docker compose up -d app nginx
   ```
3. Confirm readiness:
   ```bash
   docker compose exec app curl -fsS http://127.0.0.1:3000/api/health/ready
   ```

### B. Full Application + Database Snapshot Rollback (If a Release Included Data/Schema Mutations)
1. Take a safety snapshot first if possible, then stop traffic at Nginx or scale down `app` & `backup`:
   ```bash
   docker compose stop nginx app backup
   ```
2. Reset data volumes to a clean target (ensure pre-deploy snapshot file exists in `backup_data` first!):
   ```bash
   docker compose down
   docker volume rm nastaran_pg_data nastaran_auth_data
   docker compose up -d postgres
   docker compose run --rm migrate
   ```
3. Restore the verified pre-upgrade backup bundle:
   ```bash
   docker compose run --rm --no-deps app node server/cli/restore.ts --file <pre-upgrade-backup-file>
   ```
4. Check out the previous Git release tag, rebuild image if necessary, and start all services:
   ```bash
   git checkout <previous-release-tag>
   docker compose up -d --build app backup nginx
   ```
5. Verify `/api/health/ready` returns `200 {"status":"ready"}` and verify recent records in UI/API before reopening traffic.
