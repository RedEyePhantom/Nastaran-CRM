import 'dotenv/config';
import {loadRuntimeEnvConfig} from '../config/env.ts';
import {AuthStore} from '../db/authStore.ts';
import {executeRestoreJob} from '../db/backupFiles.ts';
import {ensureApplicationRole, runMigrations} from '../db/migrator.ts';
import {
  createPersistentPGliteHandle,
  createPostgresHandleFromEnv,
} from '../db/pgClient.ts';
import {createStructuredLogger} from '../utils/logger.ts';

function parseCliArgs(argv: string[]): {
  filePath: string;
  allowExternalPath: boolean;
} {
  let filePath = '';
  let allowExternalPath = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) {
      filePath = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--file=')) {
      filePath = arg.slice('--file='.length);
    } else if (arg === '--allow-external-path') {
      allowExternalPath = true;
    }
  }

  return {filePath, allowExternalPath};
}

async function main(): Promise<void> {
  const {filePath, allowExternalPath} = parseCliArgs(process.argv.slice(2));
  if (!filePath) {
    throw new Error(
      'Missing required argument: --file <backup-file-name-or-path>',
    );
  }

  const envConfig = loadRuntimeEnvConfig();
  const logger = createStructuredLogger({
    level: envConfig.logLevel,
    env: envConfig.nodeEnv,
  });

  const authStore = new AuthStore(envConfig.authDbPath);
  const pgDb =
    createPostgresHandleFromEnv() ??
    (await createPersistentPGliteHandle(envConfig.pgDataDir));

  try {
    await runMigrations(pgDb);
    await ensureApplicationRole(pgDb, 'nastaran_app');

    const result = await executeRestoreJob({
      filePath,
      backupDir: envConfig.backupDir,
      allowExternalPath,
      encryptionKey: process.env.BACKUP_ENCRYPTION_KEY ?? null,
      targetAuthStore: authStore,
      targetPgDb: pgDb,
    });

    logger.info('backup_restore_completed', {
      filePath: result.filePath,
      encrypted: result.encrypted,
      restoredAuthRows: result.restoredAuthRows,
      restoredPgRows: result.restoredPgRows,
      consistencyChecksPassed: result.consistency.checks.length,
    });
  } finally {
    authStore.close();
    await pgDb.close();
  }
}

main().catch((error) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'nastaran-crm-cli',
      message: 'backup_restore_failed',
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exit(1);
});
