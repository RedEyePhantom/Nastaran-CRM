import 'dotenv/config';
import {loadRuntimeEnvConfig} from '../config/env.ts';
import {ensureApplicationRole, runMigrations} from '../db/migrator.ts';
import {
  createPersistentPGliteHandle,
  createPostgresHandleFromEnv,
} from '../db/pgClient.ts';
import {seedAcademicCatalogs} from '../modules/admin/adminService.ts';
import {createStructuredLogger} from '../utils/logger.ts';

async function main(): Promise<void> {
  const envConfig = loadRuntimeEnvConfig();
  const logger = createStructuredLogger({
    level: envConfig.logLevel,
    env: envConfig.nodeEnv,
  });

  const pgDb =
    createPostgresHandleFromEnv() ??
    (await createPersistentPGliteHandle(envConfig.pgDataDir));

  try {
    const migrationSummary = await runMigrations(pgDb);
    await ensureApplicationRole(pgDb, 'nastaran_app');
    await seedAcademicCatalogs(pgDb);

    logger.info('db_migration_completed', {
      externalPostgres: envConfig.hasExternalPostgres,
      applied: migrationSummary.applied,
      skipped: migrationSummary.skipped,
      total: migrationSummary.total,
    });
  } finally {
    await pgDb.close();
  }
}

main().catch((error) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'nastaran-crm-cli',
      message: 'db_migration_failed',
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exit(1);
});
