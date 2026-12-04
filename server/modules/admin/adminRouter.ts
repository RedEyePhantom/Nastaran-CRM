import {Router, type Request, type RequestHandler} from 'express';
import {AuthStore} from '../../db/authStore.ts';
import type {PgDatabaseHandle} from '../../db/pgClient.ts';
import {
  createRequireAuth,
  createRequirePermission,
  createRequireRoles,
  type AuthenticatedRequest,
} from '../../middleware/security.ts';
import {handleDomainRouteError} from '../../utils/httpErrors.ts';
import {
  assignStudentCounselorWorkflow,
  createCounselorWorkflow,
  enrollStudentWorkflow,
  getCatalogs,
  getManagementDashboard,
  getStudentProfileHistory,
  listAdminActivity,
  listAssignmentsAdmin,
  listCounselorsAdmin,
  listStudentsAdmin,
  unassignStudentCounselorWorkflow,
  updateCounselorWorkflow,
  updateStaffIdentityWorkflow,
  updateStudentWorkflow,
} from './adminService.ts';

function handleRouteError(res: Parameters<RequestHandler>[1], error: unknown): void {
  handleDomainRouteError(res, error, 'Unexpected administrative service error.');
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

export function createAdminRouter(options: {
  store: AuthStore;
  hmacKey: string;
  getPgDb: () => Promise<PgDatabaseHandle>;
}): Router {
  const {store, hmacKey, getPgDb} = options;
  const router = Router();
  const requireAuth = createRequireAuth(store, hmacKey);
  const requireManagementRole = createRequireRoles(['admin', 'supervisor'], store);

  router.use(requireAuth);
  router.use(requireManagementRole);

  router.get('/catalogs', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const catalogs = await getCatalogs(pgDb, toActor(req));
      res.json(catalogs);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/dashboard', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const dashboard = await getManagementDashboard(
        pgDb,
        store,
        toActor(req),
      );
      res.json(dashboard);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/students', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const students = await listStudentsAdmin(
        pgDb,
        store,
        toActor(req),
        {
          q: typeof req.query.q === 'string' ? req.query.q : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          gradeLevelId:
            typeof req.query.gradeLevelId === 'string'
              ? req.query.gradeLevelId
              : undefined,
          assignmentState:
            typeof req.query.assignmentState === 'string'
              ? req.query.assignmentState
              : undefined,
        },
      );
      res.json({students});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/students', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const student = await enrollStudentWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({student});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.patch('/students/:studentId', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const student = await updateStudentWorkflow(
        pgDb,
        store,
        toActor(req),
        String(req.params.studentId),
        req.body,
      );
      res.json({student});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/students/:studentId/history', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const history = await getStudentProfileHistory(
        pgDb,
        store,
        toActor(req),
        String(req.params.studentId),
      );
      res.json(history);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/counselors', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const counselors = await listCounselorsAdmin(
        pgDb,
        store,
        toActor(req),
        {
          q: typeof req.query.q === 'string' ? req.query.q : undefined,
          specialtyTrack:
            typeof req.query.specialtyTrack === 'string'
              ? req.query.specialtyTrack
              : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
        },
      );
      res.json({counselors});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/counselors', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const counselor = await createCounselorWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({counselor});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.patch('/counselors/:userId', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const counselor = await updateCounselorWorkflow(
        pgDb,
        store,
        toActor(req),
        String(req.params.userId),
        req.body,
      );
      res.json({counselor});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/assignments', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const assignments = await listAssignmentsAdmin(
        pgDb,
        store,
        toActor(req),
      );
      res.json({assignments});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/assignments', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const assignment = await assignStudentCounselorWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({assignment});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/assignments/:studentId/unassign', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const result = await unassignStudentCounselorWorkflow(
        pgDb,
        store,
        toActor(req),
        String(req.params.studentId),
        req.body,
      );
      res.json(result);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.patch('/staff/:userId', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const user = await updateStaffIdentityWorkflow(
        pgDb,
        store,
        toActor(req),
        String(req.params.userId),
        req.body,
      );
      res.json({user});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get(
    '/activity',
    createRequirePermission('audit:read', store),
    async (req, res) => {
      try {
        const pgDb = await getPgDb();
        const limitRaw = Number(req.query.limit ?? 100);
        const events = await listAdminActivity(
          pgDb,
          store,
          toActor(req),
          {
            category:
              typeof req.query.category === 'string'
                ? req.query.category
                : undefined,
            q: typeof req.query.q === 'string' ? req.query.q : undefined,
            limit:
              Number.isFinite(limitRaw) && limitRaw > 0
                ? Math.floor(limitRaw)
                : 100,
          },
        );
        res.json({events});
      } catch (error) {
        handleRouteError(res, error);
      }
    },
  );

  return router;
}
