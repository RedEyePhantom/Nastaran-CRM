import path from 'node:path';
import {isWeakSessionSecret} from './security.ts';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface RuntimeEnvConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  logLevel: LogLevel;
  enforceProdSecrets: boolean;
  hasExternalPostgres: boolean;
  authDbPath: string;
  pgDataDir: string;
  backupDir: string;
  backupRetentionDays: number;
  metricsToken: string | null;
}

const VALID_LOG_LEVELS = new Set<LogLevel>(['debug', 'info', 'warn', 'error']);

export function loadRuntimeEnvConfig(
  env: NodeJS.ProcessEnv = process.env,
  options?: {skipProdValidation?: boolean},
): RuntimeEnvConfig {
  const nodeEnv = (env.NODE_ENV?.trim() || 'development').toLowerCase();
  const isProduction = nodeEnv === 'production';

  const parsedPort = Number.parseInt(env.PORT?.trim() || '3000', 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
    ? parsedPort
    : 3000;

  const rawLevel = (env.LOG_LEVEL?.trim().toLowerCase() || 'info') as LogLevel;
  const logLevel: LogLevel = VALID_LOG_LEVELS.has(rawLevel) ? rawLevel : 'info';

  const enforceProdSecrets =
    env.ENFORCE_PROD_SECRETS?.trim() === 'true' ||
    env.REQUIRE_EXTERNAL_PG?.trim() === 'true';
  const hasExternalPostgres = Boolean(
    env.DATABASE_URL?.trim() ||
      (env.PGHOST?.trim() && env.PGDATABASE?.trim() && env.PGUSER?.trim()),
  );

  const authDbPath =
    env.NASTARAN_DB_PATH?.trim() ||
    path.resolve(process.cwd(), 'data', 'nastaran-auth.sqlite');

  const pgDataDir =
    env.NASTARAN_PG_DATA_DIR?.trim() ||
    path.resolve(process.cwd(), 'data', 'nastaran-pg');

  const backupDir =
    env.BACKUP_DIR?.trim() || path.resolve(process.cwd(), 'backups');

  const parsedRetention = Number.parseInt(
    env.BACKUP_RETENTION_DAYS?.trim() || '30',
    10,
  );
  const backupRetentionDays =
    Number.isFinite(parsedRetention) && parsedRetention > 0
      ? Math.min(parsedRetention, 3650)
      : 30;

  const metricsToken = env.METRICS_TOKEN?.trim() || null;

  if (isProduction && !options?.skipProdValidation) {
    const errors: string[] = [];
    const hmacKey = env.SESSION_HMAC_KEY?.trim() || '';

    if (hmacKey.length > 0 && isWeakSessionSecret(hmacKey)) {
      errors.push(
        'SESSION_HMAC_KEY must be configured with a non-placeholder secret of at least 32 characters',
      );
    }

    if (enforceProdSecrets) {
      if (hmacKey.length === 0) {
        errors.push(
          'SESSION_HMAC_KEY must be configured with a non-placeholder secret of at least 32 characters when ENFORCE_PROD_SECRETS=true',
        );
      }
      if (!hasExternalPostgres) {
        errors.push(
          'PostgreSQL connection variables (DATABASE_URL or PGHOST/PGDATABASE/PGUSER) are required when ENFORCE_PROD_SECRETS=true',
        );
      }
    }

    if (errors.length > 0) {
      throw new Error(`Production environment validation failed: ${errors.join('; ')}`);
    }
  }

  return {
    nodeEnv,
    isProduction,
    port,
    logLevel,
    enforceProdSecrets,
    hasExternalPostgres,
    authDbPath,
    pgDataDir,
    backupDir,
    backupRetentionDays,
    metricsToken,
  };
}
