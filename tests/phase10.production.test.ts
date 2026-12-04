import express from 'express';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import {afterEach, describe, expect, it} from 'vitest';
import {createApp} from '../server.ts';
import {loadRuntimeEnvConfig} from '../server/config/env.ts';
import {getSessionHmacKey} from '../server/config/security.ts';
import {AuthStore} from '../server/db/authStore.ts';
import {
  decryptBackupBuffer,
  encryptBackupBuffer,
  executeBackupJob,
  executeRestoreJob,
  pruneExpiredBackups,
  resolveSafeBackupPath,
} from '../server/db/backupFiles.ts';
import {runDatabaseConsistencyChecks} from '../server/db/backupService.ts';
import {DEMO_ACCOUNTS, seedDemoWorkspace} from '../server/db/demoSeed.ts';
import {ensureApplicationRole, runMigrations} from '../server/db/migrator.ts';
import {
  buildPostgresSslConfig,
  createInMemoryPostgresHandle,
  type PgDatabaseHandle,
} from '../server/db/pgClient.ts';
import {initializeAdminPostgres} from '../server/modules/admin/adminService.ts';
import {securityHeadersMiddleware} from '../server/middleware/security.ts';
import {hashPassword} from '../server/utils/crypto.ts';
import {createStructuredLogger} from '../server/utils/logger.ts';
import {isPrivateOrLoopbackIp} from '../server/utils/metrics.ts';

const TEST_HMAC_KEY = 'phase10-prod-test-hmac-key-32-chars';

describe('NASTARAN CRM Phase 10 Production Infrastructure & Operations', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it('supports zero-config Cloud Run production while enforcing strict secrets/DB when ENFORCE_PROD_SECRETS=true and always rejecting weak keys', () => {
    const devCfg = loadRuntimeEnvConfig({NODE_ENV: 'development'});
    expect(devCfg.isProduction).toBe(false);
    expect(devCfg.port).toBe(3000);
    expect(devCfg.backupRetentionDays).toBe(30);

    // Zero-config Cloud Run single-container production boots without external PG/SESSION_HMAC_KEY
    const cloudRunCfg = loadRuntimeEnvConfig({
      NODE_ENV: 'production',
      PORT: '8080',
    });
    expect(cloudRunCfg.isProduction).toBe(true);
    expect(cloudRunCfg.enforceProdSecrets).toBe(false);
    expect(cloudRunCfg.port).toBe(8080);

    // Explicitly configured weak/placeholder SESSION_HMAC_KEY is STILL rejected in all production modes
    expect(() =>
      loadRuntimeEnvConfig({
        NODE_ENV: 'production',
        SESSION_HMAC_KEY: 'aaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbcccccccc',
      }),
    ).toThrow(/SESSION_HMAC_KEY/);

    expect(() =>
      loadRuntimeEnvConfig({
        NODE_ENV: 'production',
        SESSION_HMAC_KEY: 'change-me-placeholder-secret-value-over-32',
      }),
    ).toThrow(/SESSION_HMAC_KEY/);

    // Strict VPS/Compose production (ENFORCE_PROD_SECRETS=true) rejects missing secret & missing PG
    expect(() =>
      loadRuntimeEnvConfig({
        NODE_ENV: 'production',
        ENFORCE_PROD_SECRETS: 'true',
      }),
    ).toThrow(/SESSION_HMAC_KEY/);

    expect(() =>
      loadRuntimeEnvConfig({
        NODE_ENV: 'production',
        ENFORCE_PROD_SECRETS: 'true',
        SESSION_HMAC_KEY: 'K9#mP2$vL8@nQ4^xR7*wZ5&cT3!jF6%hB',
      }),
    ).toThrow(/PostgreSQL connection variables/);

    const validProd = loadRuntimeEnvConfig({
      NODE_ENV: 'production',
      ENFORCE_PROD_SECRETS: 'true',
      PORT: '3000',
      LOG_LEVEL: 'warn',
      SESSION_HMAC_KEY: 'K9#mP2$vL8@nQ4^xR7*wZ5&cT3!jF6%hB',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/nastaran_crm',
      BACKUP_RETENTION_DAYS: '14',
      METRICS_TOKEN: 'metrics-secret-token',
    });
    expect(validProd.isProduction).toBe(true);
    expect(validProd.enforceProdSecrets).toBe(true);
    expect(validProd.logLevel).toBe('warn');
    expect(validProd.hasExternalPostgres).toBe(true);
    expect(validProd.backupRetentionDays).toBe(14);
    expect(validProd.metricsToken).toBe('metrics-secret-token');

    const prevNodeEnv = process.env.NODE_ENV;
    const prevEnforce = process.env.ENFORCE_PROD_SECRETS;
    const prevHmac = process.env.SESSION_HMAC_KEY;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.SESSION_HMAC_KEY;
      delete process.env.ENFORCE_PROD_SECRETS;
      // Cloud Run fallback generates a 64-char hex runtime HMAC key
      expect(getSessionHmacKey()).toHaveLength(64);

      process.env.ENFORCE_PROD_SECRETS = 'true';
      expect(() => getSessionHmacKey()).toThrow(/SESSION_HMAC_KEY/);

      process.env.SESSION_HMAC_KEY = 'K9#mP2$vL8@nQ4^xR7*wZ5&cT3!jF6%hB';
      expect(getSessionHmacKey()).toBe('K9#mP2$vL8@nQ4^xR7*wZ5&cT3!jF6%hB');
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevEnforce === undefined) {
        delete process.env.ENFORCE_PROD_SECRETS;
      } else {
        process.env.ENFORCE_PROD_SECRETS = prevEnforce;
      }
      if (prevHmac === undefined) {
        delete process.env.SESSION_HMAC_KEY;
      } else {
        process.env.SESSION_HMAC_KEY = prevHmac;
      }
    }
  });

  it('parses PGSSLMODE/PGSSLROOTCERT and enforces verified TLS on remote production PostgreSQL hosts', async () => {
    expect(buildPostgresSslConfig({PGSSLMODE: 'disable'})).toBe(false);
    expect(buildPostgresSslConfig({PGSSLMODE: 'no-verify'})).toEqual({
      rejectUnauthorized: false,
    });
    expect(buildPostgresSslConfig({PGSSLMODE: 'require'})).toEqual({
      rejectUnauthorized: true,
    });

    // Remote production host defaults to verified TLS and rejects insecure downgrades
    expect(
      buildPostgresSslConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://crm:pass@pg-prod.arvancloud.internal:5432/crm',
      }),
    ).toEqual({rejectUnauthorized: true});

    expect(() =>
      buildPostgresSslConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://crm:pass@pg-prod.arvancloud.internal:5432/crm',
        PGSSLMODE: 'no-verify',
      }),
    ).toThrow(/verified TLS/);

    expect(() =>
      buildPostgresSslConfig({
        NODE_ENV: 'production',
        PGHOST: 'db.external.ir',
        PGSSLMODE: 'disable',
      }),
    ).toThrow(/verified TLS/);

    // Internal Docker Compose bridge host preserves explicit PGSSLMODE=disable
    expect(
      buildPostgresSslConfig({
        NODE_ENV: 'production',
        PGHOST: 'postgres',
        PGSSLMODE: 'disable',
      }),
    ).toBe(false);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nastaran-ssl-'));
    cleanups.push(async () => {
      await fs.rm(tmpDir, {recursive: true, force: true});
    });

    const caPath = path.join(tmpDir, 'ca.crt');
    await fs.writeFile(caPath, '-----BEGIN CERTIFICATE-----\nTESTCA\n-----END CERTIFICATE-----\n');

    expect(
      buildPostgresSslConfig({PGSSLMODE: 'verify-full', PGSSLROOTCERT: caPath}),
    ).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nTESTCA\n-----END CERTIFICATE-----\n',
    });
  });

  it('emits structured JSON logs with level filtering and automatic secret/URL-credential redaction', () => {
    const lines: string[] = [];
    const testLogger = createStructuredLogger({
      level: 'info',
      env: 'production',
      silent: false,
      writer: (line) => lines.push(line),
    });

    testLogger.debug('ignored_debug_message', {step: 1});
    testLogger.info('user_login_attempt', {
      correlationId: 'corr-123',
      password: 'plain-password',
      authorization: 'Bearer secret-token-value',
      nested: {
        pgpassword: 'db-secret-password',
        connectionUrl: 'postgres://nastaran:SuperSecret99@db.internal:5432/crm',
      },
      note: 'Using Bearer abcdef123456 token accidentally',
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(parsed.level).toBe('info');
    expect(parsed.service).toBe('nastaran-crm');
    expect(parsed.correlationId).toBe('corr-123');
    expect(parsed.password).toBe('[REDACTED]');
    expect(parsed.authorization).toBe('[REDACTED]');
    const nested = parsed.nested as Record<string, string>;
    expect(nested.pgpassword).toBe('[REDACTED]');
    expect(nested.connectionUrl).toBe(
      'postgres://nastaran:[REDACTED]@db.internal:5432/crm',
    );
    expect(parsed.note).not.toContain('abcdef123456');
  });

  it('serves /api/health liveness and /api/health/ready readiness checks (including 503 degraded state)', async () => {
    const pgDb = await createInMemoryPostgresHandle();
    const {app, close} = createApp({
      dbPath: ':memory:',
      pgDb,
      hmacKey: TEST_HMAC_KEY,
    });
    cleanups.push(close);

    const liveRes = await request(app).get('/api/health');
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.status).toBe('ok');
    expect(liveRes.body.service).toBe('nastaran-crm');

    const readyRes = await request(app).get('/api/health/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.status).toBe('ready');
    expect(readyRes.body.checks.authStore).toBe('up');
    expect(readyRes.body.checks.postgres).toBe('up');
    expect(readyRes.body.checks.migrationsApplied).toBeGreaterThanOrEqual(8);

    // Simulate failed PG readiness probe
    const brokenPg: PgDatabaseHandle = {
      async query() {
        throw new Error('connection refused');
      },
      async exec() {
        throw new Error('connection refused');
      },
      async transaction() {
        throw new Error('connection refused');
      },
      async close() {},
    };
    const degradedApp = createApp({
      dbPath: ':memory:',
      pgDb: brokenPg,
      hmacKey: TEST_HMAC_KEY,
    });
    cleanups.push(degradedApp.close);

    const degradedRes = await request(degradedApp.app).get('/api/health/ready');
    expect(degradedRes.status).toBe(503);
    expect(degradedRes.body.status).toBe('degraded');
    expect(degradedRes.body.checks.postgres).toBe('down');
    expect(degradedRes.headers['x-frame-options']).toBe('DENY');

    const prevNodeEnv = process.env.NODE_ENV;
    const prevEnforce = process.env.ENFORCE_PROD_SECRETS;
    const prevDbUrl = process.env.DATABASE_URL;
    const prevPgHost = process.env.PGHOST;
    const prevHmac = process.env.SESSION_HMAC_KEY;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.DATABASE_URL;
      delete process.env.PGHOST;
      delete process.env.SESSION_HMAC_KEY;
      delete process.env.ENFORCE_PROD_SECRETS;

      // Single-container Cloud Run mode boots cleanly without external PG or SESSION_HMAC_KEY
      const cloudRunApp = createApp({dbPath: ':memory:'});
      cleanups.push(cloudRunApp.close);
      const cloudLive = await request(cloudRunApp.app).get('/api/health');
      expect(cloudLive.status).toBe(200);
      const cloudReady = await request(cloudRunApp.app).get('/api/health/ready');
      expect(cloudReady.status).toBe(200);
      expect(cloudReady.body.status).toBe('ready');

      // When ENFORCE_PROD_SECRETS=true, createApp without PG config throws fail-fast
      process.env.ENFORCE_PROD_SECRETS = 'true';
      process.env.SESSION_HMAC_KEY = 'K9#mP2$vL8@nQ4^xR7*wZ5&cT3!jF6%hB';
      expect(() => createApp({dbPath: ':memory:'})).toThrow(/PostgreSQL/);

      // Cloud Run / preview SPA route allows AI Studio iframe embedding while keeping default-src 'self'
      delete process.env.ENFORCE_PROD_SECRETS;
      const spaTestApp = express();
      spaTestApp.use(securityHeadersMiddleware);
      spaTestApp.get('/', (_req, res) => {
        res.status(200).send('<html></html>');
      });
      const previewSpaRes = await request(spaTestApp).get('/');
      expect(previewSpaRes.status).toBe(200);
      expect(previewSpaRes.headers['x-frame-options']).toBeUndefined();
      expect(previewSpaRes.headers['content-security-policy']).toContain("default-src 'self'");
      expect(previewSpaRes.headers['content-security-policy']).toContain('https://aistudio.google.com');

      // Dedicated strict VPS production (ENFORCE_PROD_SECRETS=true) enforces X-Frame-Options: DENY and frame-ancestors 'none'
      process.env.ENFORCE_PROD_SECRETS = 'true';
      const strictSpaRes = await request(spaTestApp).get('/');
      expect(strictSpaRes.status).toBe(200);
      expect(strictSpaRes.headers['x-frame-options']).toBe('DENY');
      expect(strictSpaRes.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevEnforce === undefined) {
        delete process.env.ENFORCE_PROD_SECRETS;
      } else {
        process.env.ENFORCE_PROD_SECRETS = prevEnforce;
      }
      if (prevDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = prevDbUrl;
      }
      if (prevPgHost === undefined) {
        delete process.env.PGHOST;
      } else {
        process.env.PGHOST = prevPgHost;
      }
      if (prevHmac === undefined) {
        delete process.env.SESSION_HMAC_KEY;
      } else {
        process.env.SESSION_HMAC_KEY = prevHmac;
      }
    }
  });

  it('exposes Prometheus /api/metrics guarded by constant-time METRICS_TOKEN and private IP checks', async () => {
    const pgDb = await createInMemoryPostgresHandle();
    const {app, close} = createApp({
      dbPath: ':memory:',
      pgDb,
      hmacKey: TEST_HMAC_KEY,
      metricsToken: 'prom-scrape-token-xyz',
    });
    cleanups.push(close);

    await request(app).get('/api/health/ready');

    const denied = await request(app).get('/api/metrics');
    expect(denied.status).toBe(403);

    const wrongToken = await request(app)
      .get('/api/metrics')
      .set('Authorization', 'Bearer wrong-token');
    expect(wrongToken.status).toBe(403);

    const allowed = await request(app)
      .get('/api/metrics')
      .set('Authorization', 'Bearer prom-scrape-token-xyz');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['content-type']).toContain('text/plain');
    expect(allowed.text).toContain('nastaran_http_requests_total');
    expect(allowed.text).toContain('nastaran_http_request_duration_ms_bucket');
    expect(allowed.text).toContain('nastaran_db_ready 1');

    expect(isPrivateOrLoopbackIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrLoopbackIp('::ffff:172.18.0.5')).toBe(true);
    expect(isPrivateOrLoopbackIp('185.10.20.30')).toBe(false);
  });

  it('creates AES-256-GCM encrypted backup files, rejects wrong keys, and restores cleanly with 7/7 consistency checks', async () => {
    const tmpBackupDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'nastaran-backup-phase10-'),
    );
    cleanups.push(async () => {
      await fs.rm(tmpBackupDir, {recursive: true, force: true});
    });

    const sourceAuth = new AuthStore(':memory:');
    const sourcePg = await createInMemoryPostgresHandle();
    await initializeAdminPostgres(sourceAuth, sourcePg);
    const adminPass = await hashPassword('Phase10Admin#99');
    sourceAuth.createFirstAdmin({
      username: 'phase10_admin',
      phone: '09120001122',
      passwordHash: adminPass,
      firstName: 'Admin',
      lastName: 'Operator',
    });
    await initializeAdminPostgres(sourceAuth, sourcePg);

    const encryptionKey = 'backup-encryption-test-key-minimum-32-chars';
    const backupResult = await executeBackupJob({
      pgDb: sourcePg,
      authStore: sourceAuth,
      backupDir: tmpBackupDir,
      retentionDays: 30,
      encryptionKey,
    });
    sourceAuth.close();
    await sourcePg.close();

    expect(backupResult.encrypted).toBe(true);
    expect(backupResult.filePath.endsWith('.json.enc')).toBe(true);

    const encryptedBytes = await fs.readFile(backupResult.filePath);
    expect(() =>
      decryptBackupBuffer(encryptedBytes, 'wrong-encryption-key-should-fail'),
    ).toThrow();
    expect(decryptBackupBuffer(encryptedBytes, encryptionKey).toString('utf8')).toContain(
      'phase10_admin',
    );

    const roundtripEnvelope = encryptBackupBuffer(
      Buffer.from('hello-world', 'utf8'),
      encryptionKey,
    );
    expect(decryptBackupBuffer(roundtripEnvelope, encryptionKey).toString('utf8')).toBe(
      'hello-world',
    );

    // Restore onto clean migrated targets
    const targetAuth = new AuthStore(':memory:');
    const targetPg = await createInMemoryPostgresHandle();
    await runMigrations(targetPg);
    await ensureApplicationRole(targetPg, 'nastaran_app');

    const restoreResult = await executeRestoreJob({
      filePath: path.basename(backupResult.filePath),
      backupDir: tmpBackupDir,
      encryptionKey,
      targetAuthStore: targetAuth,
      targetPgDb: targetPg,
    });

    expect(restoreResult.encrypted).toBe(true);
    expect(restoreResult.restoredAuthRows).toBeGreaterThanOrEqual(1);
    expect(restoreResult.consistency.ok).toBe(true);
    expect(restoreResult.consistency.checks).toHaveLength(7);

    const restoredAdmin = targetAuth.findUserForAuthentication('phase10_admin');
    expect(restoredAdmin?.role).toBe('admin');

    targetAuth.close();
    await targetPg.close();
  });

  it('prevents path traversal outside BACKUP_DIR and prunes only expired backup artifacts', async () => {
    const tmpBackupDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'nastaran-prune-'),
    );
    cleanups.push(async () => {
      await fs.rm(tmpBackupDir, {recursive: true, force: true});
    });

    expect(() =>
      resolveSafeBackupPath(tmpBackupDir, '../../etc/passwd', false),
    ).toThrow(/escapes configured BACKUP_DIR/);

    const oldBackupPath = path.join(
      tmpBackupDir,
      'nastaran-backup-2025-01-01_00-00-00-000Z.json',
    );
    const freshBackupPath = path.join(
      tmpBackupDir,
      'nastaran-backup-2026-12-03_00-00-00-000Z.json',
    );
    const unrelatedFilePath = path.join(tmpBackupDir, 'keep-me-notes.txt');

    await fs.writeFile(oldBackupPath, '{}');
    await fs.writeFile(freshBackupPath, '{}');
    await fs.writeFile(unrelatedFilePath, 'keep');

    const fortyDaysAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    await fs.utimes(oldBackupPath, fortyDaysAgo, fortyDaysAgo);

    const pruned = await pruneExpiredBackups(tmpBackupDir, 30);
    expect(pruned).toEqual(['nastaran-backup-2025-01-01_00-00-00-000Z.json']);

    await expect(fs.stat(freshBackupPath)).resolves.toBeTruthy();
    await expect(fs.stat(unrelatedFilePath)).resolves.toBeTruthy();
  });

  it('seeds complete multi-role demo workspace idempotently and passes 7/7 consistency checks', async () => {
    const store = new AuthStore(':memory:');
    const pgDb = await createInMemoryPostgresHandle();
    cleanups.push(async () => {
      store.close();
      await pgDb.close();
    });

    await initializeAdminPostgres(store, pgDb);
    const first = await seedDemoWorkspace(store, pgDb);
    expect(first.seeded).toBe(true);
    expect(first.userCount).toBe(DEMO_ACCOUNTS.length);

    // Second call must be a strict idempotent no-op
    const second = await seedDemoWorkspace(store, pgDb);
    expect(second.seeded).toBe(false);
    expect(second.userCount).toBe(0);

    const counts = await pgDb.query<{
      students: number;
      guardians: number;
      plans: number;
      logs: number;
      exams: number;
      scores: number;
      interactions: number;
      notifications: number;
      contracts: number;
      invoices: number;
      payments: number;
    }>(`
      SELECT
        (SELECT COUNT(*)::int FROM students) AS students,
        (SELECT COUNT(*)::int FROM guardians) AS guardians,
        (SELECT COUNT(*)::int FROM study_plans) AS plans,
        (SELECT COUNT(*)::int FROM study_logs) AS logs,
        (SELECT COUNT(*)::int FROM exams) AS exams,
        (SELECT COUNT(*)::int FROM exam_scores) AS scores,
        (SELECT COUNT(*)::int FROM interactions) AS interactions,
        (SELECT COUNT(*)::int FROM notifications) AS notifications,
        (SELECT COUNT(*)::int FROM tuition_contracts) AS contracts,
        (SELECT COUNT(*)::int FROM invoices) AS invoices,
        (SELECT COUNT(*)::int FROM payments) AS payments
    `);

    expect(counts.rows[0]).toEqual({
      students: 5,
      guardians: 4,
      plans: 5,
      logs: 14,
      exams: 4,
      scores: 18,
      interactions: 5,
      notifications: 8,
      contracts: 4,
      invoices: 8,
      payments: 5,
    });

    const consistency = await runDatabaseConsistencyChecks(store, pgDb);
    expect(consistency.ok).toBe(true);
    expect(consistency.checks).toHaveLength(7);
    expect(consistency.checks.every((c) => c.passed)).toBe(true);
  });
});
