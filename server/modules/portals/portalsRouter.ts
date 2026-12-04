import {Router, type Request, type RequestHandler} from 'express';
import {AuthStore} from '../../db/authStore.ts';
import type {PgDatabaseHandle} from '../../db/pgClient.ts';
import {
  createRequireAuth,
  type AuthenticatedRequest,
} from '../../middleware/security.ts';
import {handleDomainRouteError} from '../../utils/httpErrors.ts';
import {
  getParentPortalDashboard,
  getStudentPortalDashboard,
} from './portalsService.ts';

function handleRouteError(res: Parameters<RequestHandler>[1], error: unknown): void {
  handleDomainRouteError(res, error, 'Unexpected portal service error.');
}

function toActor(req: Request) {
  const authReq = req as unknown as AuthenticatedRequest;
  return {
    userId: authReq.auth!.user.id,
    role: authReq.auth!.user.role,
    ipAddress: authReq.ip ?? null,
    correlationId: authReq.correlationId,
  };
}

export function createPortalsRouter(options: {
  store: AuthStore;
  hmacKey: string;
  getPgDb: () => Promise<PgDatabaseHandle>;
}): Router {
  const {store, hmacKey, getPgDb} = options;
  const router = Router();
  const requireAuth = createRequireAuth(store, hmacKey);

  router.use(requireAuth);

  router.get('/student', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const data = await getStudentPortalDashboard(pgDb, store, toActor(req));
      res.json(data);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/parent', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const studentId =
        typeof req.query.studentId === 'string' && req.query.studentId
          ? req.query.studentId
          : undefined;
      const data = await getParentPortalDashboard(
        pgDb,
        store,
        toActor(req),
        studentId,
      );
      res.json(data);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  return router;
}
