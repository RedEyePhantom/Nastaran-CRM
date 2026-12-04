import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {PgDatabaseHandle} from './pgClient.ts';

export interface MigrationRecord {
  version: string;
  checksum: string;
  appliedAt: string;
}

export interface MigrationRunSummary {
  applied: string[];
  skipped: string[];
  total: number;
}

const DEFAULT_MIGRATIONS_DIR = path.resolve(process.cwd(), 'db', 'migrations');

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export async function runMigrations(
  db: PgDatabaseHandle,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<MigrationRunSummary> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(128) PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const entries = await fs.readdir(migrationsDir, {withFileTypes: true});
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const filename of sqlFiles) {
    const version = filename.replace(/\.sql$/i, '');
    const fullPath = path.join(migrationsDir, filename);
    const sqlContent = await fs.readFile(fullPath, 'utf8');
    const checksum = sha256(sqlContent);

    const existing = await db.query<{version: string; checksum: string}>(
      'SELECT version, checksum FROM schema_migrations WHERE version = $1',
      [version],
    );

    if (existing.rows.length > 0) {
      if (existing.rows[0].checksum !== checksum) {
        throw new Error(
          `Migration checksum mismatch for ${version}. Never alter an already-applied migration.`,
        );
      }
      skipped.push(version);
      continue;
    }

    await db.transaction(async (tx) => {
      await tx.exec(sqlContent);
      await tx.query(
        'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
        [version, checksum],
      );
    });

    applied.push(version);
  }

  return {
    applied,
    skipped,
    total: sqlFiles.length,
  };
}

export async function listAppliedMigrations(
  db: PgDatabaseHandle,
): Promise<MigrationRecord[]> {
  const result = await db.query<{
    version: string;
    checksum: string;
    applied_at: Date | string;
  }>(
    'SELECT version, checksum, applied_at FROM schema_migrations ORDER BY version ASC',
  );

  return result.rows.map((row) => ({
    version: row.version,
    checksum: row.checksum,
    appliedAt:
      row.applied_at instanceof Date
        ? row.applied_at.toISOString()
        : String(row.applied_at),
  }));
}

export async function ensureApplicationRole(
  db: PgDatabaseHandle,
  roleName = 'nastaran_app',
): Promise<void> {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(roleName)) {
    throw new Error(`Invalid application role identifier: ${roleName}`);
  }

  await db.exec(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${roleName}') THEN
        CREATE ROLE ${roleName} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
      END IF;
    END
    $$;
    GRANT USAGE ON SCHEMA public TO ${roleName};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${roleName};
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${roleName};
  `);
}
