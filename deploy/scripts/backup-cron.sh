#!/bin/sh
set -eu

INTERVAL_SECONDS="${BACKUP_INTERVAL_SECONDS:-86400}"

echo "{\"timestamp\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"level\":\"info\",\"service\":\"nastaran-backup\",\"message\":\"backup_scheduler_started\",\"intervalSeconds\":${INTERVAL_SECONDS}}"

while true; do
  if ! node /app/server/cli/backup.ts; then
    echo "{\"timestamp\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"level\":\"error\",\"service\":\"nastaran-backup\",\"message\":\"scheduled_backup_failed\"}" >&2
  fi
  sleep "${INTERVAL_SECONDS}"
done
