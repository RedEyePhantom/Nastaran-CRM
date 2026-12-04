import 'dotenv/config';
import {loadRuntimeEnvConfig} from '../config/env.ts';
import {AuthStore} from '../db/authStore.ts';
import {executeBackupJob} from '../db/backupFiles.ts';
import {
  createPersistentPGliteHandle,
  createPostgresHandleFromEnv,
} from '../db/pgClient.ts';
import {createStructuredLogger} from '../utils/logger.ts';

async function main(): Promise<void> {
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
    const result = await executeBackupJob({
      pgDb,
      authStore,
      backupDir: envConfig.backupDir,
      retentionDays: envConfig.backupRetentionDays,
      encryptionKey: process.env.BACKUP_ENCRYPTION_KEY ?? null,
    });

    logger.info('backup_job_completed', {
      filePath: result.filePath,
      fileSha256: result.fileSha256,
      bundleChecksumSha256: result.bundleChecksumSha256,
      encrypted: result.encrypted,
      bytesWritten: result.bytesWritten,
      prunedCount: result.prunedFiles.length,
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
      message: 'backup_job_failed',
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exit(1);
});
