import {Router, type Request, type RequestHandler} from 'express';
import {AuthStore} from '../../db/authStore.ts';
import type {PgDatabaseHandle} from '../../db/pgClient.ts';
import {
  createRequireAuth,
  type AuthenticatedRequest,
} from '../../middleware/security.ts';
import {handleDomainRouteError} from '../../utils/httpErrors.ts';
import {
  createExamWorkflow,
  createStudyPlanWorkflow,
  getEducationContext,
  getExamAnalytics,
  listExams,
  listStudyLogs,
  listStudyPlans,
  recordExamScoreWorkflow,
  reviewStudyLogFeedbackWorkflow,
  submitStudyLogWorkflow,
  updateExamWorkflow,
  updateStudyPlanWorkflow,
} from './educationService.ts';

function handleRouteError(res: Parameters<RequestHandler>[1], error: unknown): void {
  handleDomainRouteError(res, error, 'Unexpected educational service error.');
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

export function createEducationRouter(options: {
  store: AuthStore;
  hmacKey: string;
  getPgDb: () => Promise<PgDatabaseHandle>;
}): Router {
  const {store, hmacKey, getPgDb} = options;
  const router = Router();
  const requireAuth = createRequireAuth(store, hmacKey);

  router.use(requireAuth);

  router.get('/context', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const context = await getEducationContext(pgDb, store, toActor(req));
      res.json(context);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/study-plans', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const plans = await listStudyPlans(pgDb, store, toActor(req), {
        studentId:
          typeof req.query.studentId === 'string' && req.query.studentId
            ? req.query.studentId
            : undefined,
        status:
          typeof req.query.status === 'string' && req.query.status
            ? req.query.status
            : undefined,
      });
      res.json({plans});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/study-plans', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const created = await createStudyPlanWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({plan: created});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.patch('/study-plans/:planId', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const updated = await updateStudyPlanWorkflow(
        pgDb,
        store,
        toActor(req),
        req.params.planId,
        req.body,
      );
      res.json({plan: updated});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/study-logs', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const data = await listStudyLogs(pgDb, store, toActor(req), {
        studentId:
          typeof req.query.studentId === 'string' && req.query.studentId
            ? req.query.studentId
            : undefined,
        subjectId:
          typeof req.query.subjectId === 'string' && req.query.subjectId
            ? req.query.subjectId
            : undefined,
        reviewStatus:
          typeof req.query.reviewStatus === 'string' && req.query.reviewStatus
            ? req.query.reviewStatus
            : undefined,
        fromDate:
          typeof req.query.fromDate === 'string' && req.query.fromDate
            ? req.query.fromDate
            : undefined,
        toDate:
          typeof req.query.toDate === 'string' && req.query.toDate
            ? req.query.toDate
            : undefined,
      });
      res.json(data);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/study-logs', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const created = await submitStudyLogWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({log: created});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/study-logs/:logId/feedback', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const reviewed = await reviewStudyLogFeedbackWorkflow(
        pgDb,
        store,
        toActor(req),
        req.params.logId,
        req.body,
      );
      res.json({log: reviewed});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/exams', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const exams = await listExams(pgDb, store, toActor(req), {
        academicYearId:
          typeof req.query.academicYearId === 'string' && req.query.academicYearId
            ? req.query.academicYearId
            : undefined,
        gradeLevelId:
          typeof req.query.gradeLevelId === 'string' && req.query.gradeLevelId
            ? req.query.gradeLevelId
            : undefined,
      });
      res.json({exams});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/exams', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const exam = await createExamWorkflow(pgDb, store, toActor(req), req.body);
      res.status(201).json({exam});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.patch('/exams/:examId', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const exam = await updateExamWorkflow(
        pgDb,
        store,
        toActor(req),
        req.params.examId,
        req.body,
      );
      res.json({exam});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/exam-scores', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const score = await recordExamScoreWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({score});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/analytics', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const analytics = await getExamAnalytics(pgDb, store, toActor(req), {
        studentId:
          typeof req.query.studentId === 'string' && req.query.studentId
            ? req.query.studentId
            : undefined,
        examId:
          typeof req.query.examId === 'string' && req.query.examId
            ? req.query.examId
            : undefined,
      });
      res.json(analytics);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  return router;
}
