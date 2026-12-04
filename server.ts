import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadRuntimeEnvConfig} from './server/config/env.ts';
import {getSessionHmacKey} from './server/config/security.ts';
import {AuthStore} from './server/db/authStore.ts';
import {seedDemoWorkspace} from './server/db/demoSeed.ts';
import {
  createInMemoryPostgresHandle,
  createPersistentPGliteHandle,
  createPostgresHandleFromEnv,
  type PgDatabaseHandle,
} from './server/db/pgClient.ts';
import {
  correlationIdMiddleware,
  securityHeadersMiddleware,
  type AuthenticatedRequest,
} from './server/middleware/security.ts';
import {createAdminRouter} from './server/modules/admin/adminRouter.ts';
import {initializeAdminPostgres} from './server/modules/admin/adminService.ts';
import {createAuthRouter} from './server/modules/auth/authRouter.ts';
import {createEducationRouter} from './server/modules/education/educationRouter.ts';
import {createOperationsRouter} from './server/modules/operations/operationsRouter.ts';
import {createPortalsRouter} from './server/modules/portals/portalsRouter.ts';
import {createReportsRouter} from './server/modules/reports/reportsRouter.ts';
import {createUsersAndProtectedRouter} from './server/modules/users/usersRouter.ts';
import {
  createStructuredLogger,
  type StructuredLogger,
} from './server/utils/logger.ts';
import {
  isMetricsAuthorized,
  MetricsRegistry,
} from './server/utils/metrics.ts';

export interface CreateAppOptions {
  dbPath?: string;
  pgDb?: PgDatabaseHandle;
  pgDataDir?: string;
  hmacKey?: string;
  loginRateLimitMax?: number;
  sessionTtlMinutes?: number;
  metricsToken?: string | null;
  logger?: StructuredLogger;
  autoSeedDemo?: boolean;
  onPasswordResetTokenIssued?: (payload: {
    userId: string;
    resetToken: string;
  }) => void;
}

export function createApp(options: CreateAppOptions = {}) {
  const hasTestInjectedConfig = Boolean(options.pgDb && options.hmacKey);
  const shouldAutoSeed =
    options.autoSeedDemo ??
    (options.dbPath !== ':memory:' &&
      process.env.VITEST !== 'true' &&
      process.env.NODE_ENV !== 'test' &&
      process.env.DISABLE_DEMO_SEED !== 'true' &&
      !process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim());
  const envConfig = loadRuntimeEnvConfig(process.env, {
    skipProdValidation: hasTestInjectedConfig,
  });
  const appLogger =
    options.logger ??
    createStructuredLogger({
      level: envConfig.logLevel,
      env: envConfig.nodeEnv,
    });
  const metrics = new MetricsRegistry();
  const effectiveMetricsToken =
    options.metricsToken !== undefined
      ? options.metricsToken
      : envConfig.metricsToken;

  const app = express();
  app.set('trust proxy', 1);

  const store = new AuthStore(options.dbPath);
  const hmacKey = options.hmacKey ?? getSessionHmacKey();
  if (
    envConfig.isProduction &&
    !envConfig.enforceProdSecrets &&
    !options.hmacKey &&
    !process.env.SESSION_HMAC_KEY?.trim()
  ) {
    appLogger.warn('production_ephemeral_hmac_key', {
      message:
        'SESSION_HMAC_KEY is not configured; using ephemeral runtime key (sessions reset on restart). Set SESSION_HMAC_KEY and ENFORCE_PROD_SECRETS=true for dedicated multi-restart production.',
    });
  }

  let pgReadyPromise: Promise<PgDatabaseHandle> | null = null;
  let pgHandleRef: PgDatabaseHandle | null = options.pgDb ?? null;

  const ensurePgReady = (): Promise<PgDatabaseHandle> => {
    if (!pgReadyPromise) {
      pgReadyPromise = (async () => {
        try {
          if (!pgHandleRef) {
            const fromEnv = createPostgresHandleFromEnv();
            if (fromEnv) {
              try {
                await fromEnv.query('SELECT 1');
                pgHandleRef = fromEnv;
              } catch (connError) {
                await fromEnv.close().catch(() => {});
                throw connError;
              }
            } else if (envConfig.isProduction && envConfig.enforceProdSecrets) {
              throw new Error(
                'ENFORCE_PROD_SECRETS=true requires external PostgreSQL configuration (DATABASE_URL or PGHOST/PGDATABASE/PGUSER). Refusing silent PGlite fallback.',
              );
            } else if (options.dbPath === ':memory:') {
              pgHandleRef = await createInMemoryPostgresHandle();
            } else {
              const targetPgDir = options.pgDataDir ?? envConfig.pgDataDir;
              if (envConfig.isProduction) {
                appLogger.warn('production_embedded_pglite_fallback', {
                  pgDataDir: targetPgDir,
                  message:
                    'External PostgreSQL is not configured; starting with embedded PGlite. Set ENFORCE_PROD_SECRETS=true with DATABASE_URL or PGHOST for dedicated production.',
                });
              }
              pgHandleRef = await createPersistentPGliteHandle(targetPgDir);
            }
          }
          await initializeAdminPostgres(store, pgHandleRef);
          if (shouldAutoSeed) {
            await seedDemoWorkspace(store, pgHandleRef);
          }
          metrics.setDbReady(true);
          return pgHandleRef;
        } catch (error) {
          pgReadyPromise = null;
          metrics.setDbReady(false);
          throw error;
        }
      })();
    }
    return pgReadyPromise;
  };

  app.use(correlationIdMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(metrics.createMiddleware());
  app.use((req, res, next) => {
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(
        (Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2),
      );
      const authReq = req as AuthenticatedRequest;
      const meta = {
        correlationId: authReq.correlationId,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        statusCode: res.statusCode,
        durationMs,
        ip: req.ip || req.socket.remoteAddress || 'unknown',
      };
      if (meta.path.startsWith('/api/health')) {
        appLogger.debug('http_health_probe', meta);
      } else if (res.statusCode >= 500) {
        appLogger.error('http_request_failed', meta);
      } else if (res.statusCode >= 400) {
        appLogger.warn('http_request_rejected', meta);
      } else {
        appLogger.info('http_request_completed', meta);
      }
    });
    next();
  });
  app.use(express.json({limit: '100kb'}));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'nastaran-crm',
      env: envConfig.nodeEnv,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health/ready', async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    let authStoreUp = false;
    let postgresUp = false;
    let migrationsApplied = 0;

    try {
      authStoreUp = store.ping();
    } catch {
      authStoreUp = false;
    }

    try {
      const pgDb = await ensurePgReady();
      const migrationRes = await pgDb.query<{cnt: number}>(
        'SELECT COUNT(*)::int AS cnt FROM schema_migrations',
      );
      migrationsApplied = Number(migrationRes.rows[0]?.cnt ?? 0);
      postgresUp = migrationsApplied >= 1;
    } catch (error) {
      postgresUp = false;
      appLogger.error('readiness_probe_pg_failed', {
        correlationId: authReq.correlationId,
        error,
      });
    }

    const ready = authStoreUp && postgresUp;
    metrics.setDbReady(ready);

    if (!ready) {
      res.status(503).json({
        status: 'degraded',
        checks: {
          authStore: authStoreUp ? 'up' : 'down',
          postgres: postgresUp ? 'up' : 'down',
        },
        timestamp: new Date().toISOString(),
      });
      return;
    }

    res.json({
      status: 'ready',
      checks: {
        authStore: 'up',
        postgres: 'up',
        migrationsApplied,
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/metrics', (req, res) => {
    if (
      !isMetricsAuthorized(
        req,
        effectiveMetricsToken,
        envConfig.isProduction,
      )
    ) {
      res.status(403).json({
        errorCode: 'FORBIDDEN',
        message: 'Metrics access denied.',
      });
      return;
    }
    res.setHeader(
      'Content-Type',
      'text/plain; version=0.0.4; charset=utf-8',
    );
    res.send(metrics.renderPrometheusText());
  });

  app.use(
    '/api/auth',
    createAuthRouter({
      store,
      hmacKey,
      loginRateLimitMax: options.loginRateLimitMax,
      sessionTtlMinutes: options.sessionTtlMinutes,
      ensureReady: shouldAutoSeed ? ensurePgReady : undefined,
      onPasswordResetTokenIssued: options.onPasswordResetTokenIssued,
    }),
  );

  const {usersRouter, auditRouter, protectedRouter} =
    createUsersAndProtectedRouter({store, hmacKey});

  app.use('/api/users', usersRouter);
  app.use('/api/audit-logs', auditRouter);
  app.use('/api/protected', protectedRouter);
  app.use(
    '/api/admin',
    createAdminRouter({
      store,
      hmacKey,
      getPgDb: ensurePgReady,
    }),
  );
  app.use(
    '/api/education',
    createEducationRouter({
      store,
      hmacKey,
      getPgDb: ensurePgReady,
    }),
  );
  app.use(
    '/api/operations',
    createOperationsRouter({
      store,
      hmacKey,
      getPgDb: ensurePgReady,
    }),
  );
  app.use(
    '/api/portals',
    createPortalsRouter({
      store,
      hmacKey,
      getPgDb: ensurePgReady,
    }),
  );
  app.use(
    '/api/reports',
    createReportsRouter({
      store,
      hmacKey,
      getPgDb: ensurePgReady,
    }),
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({
      errorCode: 'NOT_FOUND',
      message: 'API endpoint not found.',
    });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const authReq = req as AuthenticatedRequest;
      const errObj =
        typeof err === 'object' && err !== null
          ? (err as {type?: unknown; status?: unknown; statusCode?: unknown})
          : null;
      const status = Number(errObj?.status ?? errObj?.statusCode ?? 500);

      if (
        errObj?.type === 'entity.parse.failed' ||
        (err instanceof SyntaxError && status === 400)
      ) {
        res.status(400).json({
          errorCode: 'INVALID_JSON',
          message: 'Malformed JSON request body.',
        });
        return;
      }

      if (errObj?.type === 'entity.too.large' || status === 413) {
        res.status(413).json({
          errorCode: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds allowed size limit.',
        });
        return;
      }

      appLogger.error('unhandled_server_error', {
        correlationId: authReq.correlationId,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        error: err,
      });

      res.status(500).json({
        errorCode: 'INTERNAL_ERROR',
        message: 'Internal server error.',
      });
    },
  );

  return {
    app,
    store,
    ensurePgReady,
    logger: appLogger,
    metrics,
    close: async () => {
      store.close();
      if (pgHandleRef) {
        await pgHandleRef.close();
      }
    },
  };
}

async function startServer(): Promise<void> {
  const envConfig = loadRuntimeEnvConfig();
  const appLogger = createStructuredLogger({
    level: envConfig.logLevel,
    env: envConfig.nodeEnv,
  });

  const {app, ensurePgReady, close} = createApp({logger: appLogger});

  if (!envConfig.isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtmlPath);
      });
    } else {
      appLogger.warn('production_dist_missing', {
        distDir,
        hint: 'Run npm run build before starting production server.',
      });
      app.get('*', (_req, res) => {
        res.status(503).json({
          errorCode: 'FRONTEND_NOT_BUILT',
          message: 'Application bundle is not built.',
        });
      });
    }
  }

  const server = app.listen(envConfig.port, '0.0.0.0', () => {
    appLogger.info('server_started', {
      port: envConfig.port,
      host: '0.0.0.0',
      externalPostgres: envConfig.hasExternalPostgres,
      enforceProdSecrets: envConfig.enforceProdSecrets,
    });
  });

  // Warm up PostgreSQL / PGlite and migrations asynchronously so Cloud Run
  // opens the listening HTTP port immediately while /api/health/ready & API
  // handlers await the shared initialization promise.
  void ensurePgReady().catch((error) => {
    appLogger.error('startup_pg_warmup_failed', {error});
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    appLogger.info('server_shutdown_initiated', {signal});

    const forceTimer = setTimeout(() => {
      appLogger.error('server_shutdown_forced_timeout', {signal});
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(async (closeErr) => {
      if (closeErr) {
        appLogger.error('http_server_close_error', {error: closeErr});
      }
      try {
        await close();
        clearTimeout(forceTimer);
        appLogger.info('server_shutdown_completed', {signal});
        process.exit(0);
      } catch (err) {
        clearTimeout(forceTimer);
        appLogger.error('database_close_error', {error: err});
        process.exit(1);
      }
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

const currentFilePath = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === currentFilePath) {
  startServer().catch((error) => {
    console.error('Failed to start server:', error);
    process.exit(1);
  });
}
