#!/usr/bin/env bash
set -euo pipefail

# Verified backup restoration procedure for NASTARAN CRM Docker deployment.
# Usage: ./deploy/scripts/restore-backup.sh <backup-filename-inside-BACKUP_DIR>

BACKUP_FILE="${1:-}"
if [ -z "${BACKUP_FILE}" ]; then
  echo "Usage: $0 <backup-filename-inside-BACKUP_DIR>" >&2
  exit 1
fi

echo "[1/4] Stopping application and backup containers to ensure quiesced state..."
docker compose stop app backup

echo "[2/4] Ensuring target PostgreSQL schema migrations are clean..."
echo "NOTE: Restoration requires an empty migrated target PostgreSQL + SQLite AuthStore."
echo "If restoring onto an existing cluster, wipe data volumes first before running restore."

echo "[3/4] Running verified restore inside ephemeral app container..."
docker compose run --rm --no-deps app node server/cli/restore.ts --file "${BACKUP_FILE}"

echo "[4/4] Starting application and backup containers..."
docker compose up -d app backup

echo "Restoration finished. Verify readiness with: curl -fsS http://127.0.0.1:3000/api/health/ready"
