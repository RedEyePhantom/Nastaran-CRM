import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Pool, type PoolClient} from 'pg';
import type {SystemRole} from '../config/security.ts';

export interface QueryResultRow {
  [key: string]: unknown;
}

export interface PgQueryResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number | null;
}

export interface PgSessionClient {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<PgQueryResult<T>>;
  exec(sql: string): Promise<void>;
}

export interface PgDatabaseHandle extends PgSessionClient {
  transaction<T>(fn: (tx: PgSessionClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface ActorDbContext {
  userId?: string | null;
  role?: SystemRole | null;
  systemContext?: 'auth' | null;
  enforceAppRole?: string | null;
}

function assertSafeSqlIdentifier(identifier: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(identifier)) {
    throw new Error(`Invalid SQL identifier: ${identifier}`);
  }
  return identifier;
}

export function createPoolHandle(pool: Pool): PgDatabaseHandle {
  return {
    async query<T extends QueryResultRow = QueryResultRow>(
      sql: string,
      params: unknown[] = [],
    ): Promise<PgQueryResult<T>> {
      const result = await pool.query<T>(sql, params);
      return {
        rows: result.rows,
        rowCount: result.rowCount,
      };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async transaction<T>(fn: (tx: PgSessionClient) => Promise<T>): Promise<T> {
      const client: PoolClient = await pool.connect();
      const txClient: PgSessionClient = {
        async query<R extends QueryResultRow = QueryResultRow>(
          sql: string,
          params: unknown[] = [],
        ): Promise<PgQueryResult<R>> {
          const result = await client.query<R>(sql, params);
          return {
            rows: result.rows,
            rowCount: result.rowCount,
          };
        },
        async exec(sql: string): Promise<void> {
          await client.query(sql);
        },
      };

      try {
        await client.query('BEGIN');
        const value = await fn(txClient);
        await client.query('COMMIT');
        return value;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export function createPGliteHandle(pglite: PGlite): PgDatabaseHandle {
  return {
    async query<T extends QueryResultRow = QueryResultRow>(
      sql: string,
      params: unknown[] = [],
    ): Promise<PgQueryResult<T>> {
      const result = await pglite.query<T>(sql, params);
      return {
        rows: result.rows,
        rowCount: result.affectedRows ?? result.rows.length,
      };
    },
    async exec(sql: string): Promise<void> {
      await pglite.exec(sql);
    },
    async transaction<T>(fn: (tx: PgSessionClient) => Promise<T>): Promise<T> {
      return pglite.transaction(async (tx) => {
        const txClient: PgSessionClient = {
          async query<R extends QueryResultRow = QueryResultRow>(
            sql: string,
            params: unknown[] = [],
          ): Promise<PgQueryResult<R>> {
            const result = await tx.query<R>(sql, params);
            return {
              rows: result.rows,
              rowCount: result.affectedRows ?? result.rows.length,
            };
          },
          async exec(sql: string): Promise<void> {
            await tx.exec(sql);
          },
        };
        return fn(txClient);
      });
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };
}

function extractPgTargetHost(env: NodeJS.ProcessEnv): string {
  const connectionString = env.DATABASE_URL?.trim();
  if (connectionString) {
    try {
      const parsed = new URL(connectionString);
      return parsed.hostname.toLowerCase();
    } catch {
      return '';
    }
  }
  return (env.PGHOST?.trim() || '').toLowerCase();
}

function isLocalOrInternalDockerHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname === 'postgres'
  );
}

export function buildPostgresSslConfig(
  env: NodeJS.ProcessEnv = process.env,
): boolean | {rejectUnauthorized: boolean; ca?: string} {
  const isProduction = env.NODE_ENV?.trim().toLowerCase() === 'production';
  const targetHost = extractPgTargetHost(env);
  const isRemoteProd =
    isProduction && targetHost.length > 0 && !isLocalOrInternalDockerHost(targetHost);

  const rawMode = env.PGSSLMODE?.trim().toLowerCase();
  const mode = rawMode || (isRemoteProd ? 'require' : 'disable');

  if (isRemoteProd && ['disable', 'false', 'no-verify', 'allow', 'prefer'].includes(mode)) {
    throw new Error(
      'Remote production PostgreSQL connections require verified TLS (PGSSLMODE=require or verify-full).',
    );
  }

  if (mode === 'disable' || mode === 'false') {
    return false;
  }
  const rootCertPath = env.PGSSLROOTCERT?.trim();
  const ca =
    rootCertPath && fs.existsSync(rootCertPath)
      ? fs.readFileSync(rootCertPath, 'utf8')
      : undefined;

  if (mode === 'no-verify' || mode === 'allow' || mode === 'prefer') {
    return ca ? {rejectUnauthorized: false, ca} : {rejectUnauthorized: false};
  }

  return ca ? {rejectUnauthorized: true, ca} : {rejectUnauthorized: true};
}

export function createPostgresHandleFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): PgDatabaseHandle | null {
  const connectionString = env.DATABASE_URL?.trim();
  const ssl = buildPostgresSslConfig(env);

  if (connectionString) {
    const pool = new Pool({
      connectionString,
      ssl,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    return createPoolHandle(pool);
  }

  const host = env.PGHOST?.trim();
  const database = env.PGDATABASE?.trim();
  const user = env.PGUSER?.trim();
  const password = env.PGPASSWORD;

  if (!host || !database || !user) {
    return null;
  }

  const parsedPort = Number.parseInt(env.PGPORT || '5432', 10);
  const pool = new Pool({
    host,
    port: Number.isFinite(parsedPort) ? parsedPort : 5432,
    database,
    user,
    password: password ?? undefined,
    ssl,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  return createPoolHandle(pool);
}

export async function createInMemoryPostgresHandle(): Promise<PgDatabaseHandle> {
  const pglite = new PGlite();
  await pglite.waitReady;
  return createPGliteHandle(pglite);
}

export async function createPersistentPGliteHandle(
  dataDir?: string,
): Promise<PgDatabaseHandle> {
  const explicitDir = dataDir?.trim() || process.env.NASTARAN_PG_DATA_DIR?.trim();
  let resolvedDir =
    explicitDir || path.resolve(process.cwd(), 'data', 'nastaran-pg');

  try {
    fs.mkdirSync(resolvedDir, {recursive: true});
    fs.accessSync(resolvedDir, fs.constants.W_OK);
  } catch (error) {
    const errCode = (error as {code?: string} | null)?.code;
    const canFallback =
      !explicitDir &&
      process.env.ENFORCE_PROD_SECRETS?.trim() !== 'true' &&
      (errCode === 'EACCES' || errCode === 'EROFS' || errCode === 'EPERM');
    if (!canFallback) {
      throw error;
    }
    resolvedDir = path.join(os.tmpdir(), 'nastaran-crm', 'nastaran-pg');
    fs.mkdirSync(resolvedDir, {recursive: true});
  }

  const pglite = new PGlite(resolvedDir);
  await pglite.waitReady;
  return createPGliteHandle(pglite);
}

export async function withActorTransaction<T>(
  db: PgDatabaseHandle,
  actor: ActorDbContext,
  fn: (tx: PgSessionClient) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    if (actor.enforceAppRole) {
      const safeRole = assertSafeSqlIdentifier(actor.enforceAppRole);
      await tx.exec(`SET LOCAL ROLE ${safeRole}`);
    }

    await tx.query(
      `SELECT
        set_config('app.current_user_id', $1, true),
        set_config('app.current_role', $2, true),
        set_config('app.system_context', $3, true)`,
      [
        actor.userId ?? '',
        actor.role ?? '',
        actor.systemContext ?? '',
      ],
    );

    return fn(tx);
  });
}
