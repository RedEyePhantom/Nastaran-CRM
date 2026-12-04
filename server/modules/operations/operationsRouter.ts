import {Router, type Request, type RequestHandler} from 'express';
import {AuthStore} from '../../db/authStore.ts';
import type {PgDatabaseHandle} from '../../db/pgClient.ts';
import {
  createRequireAuth,
  type AuthenticatedRequest,
} from '../../middleware/security.ts';
import {handleDomainRouteError} from '../../utils/httpErrors.ts';
import {
  createInteractionWorkflow,
  dispatchNotificationWorkflow,
  getCounselingWorkspace,
  listMyNotifications,
  markAllNotificationsReadWorkflow,
  markNotificationReadWorkflow,
  updateFollowUpWorkflow,
} from './counselingService.ts';
import {
  createInstallmentsScheduleWorkflow,
  createInvoiceWorkflow,
  createTuitionContractWorkflow,
  getFinanceAuditHistory,
  getFinanceOverview,
  recordPaymentWorkflow,
  reversePaymentWorkflow,
  voidInvoiceWorkflow,
} from './financeService.ts';

function handleRouteError(res: Parameters<RequestHandler>[1], error: unknown): void {
  handleDomainRouteError(res, error, 'Unexpected operational service error.');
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

export function createOperationsRouter(options: {
  store: AuthStore;
  hmacKey: string;
  getPgDb: () => Promise<PgDatabaseHandle>;
}): Router {
  const {store, hmacKey, getPgDb} = options;
  const router = Router();
  const requireAuth = createRequireAuth(store, hmacKey);

  router.use(requireAuth);

  // Counseling, calls, parent meetings & follow-up tasks
  router.get('/counseling', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const data = await getCounselingWorkspace(pgDb, store, toActor(req), {
        studentId:
          typeof req.query.studentId === 'string' && req.query.studentId
            ? req.query.studentId
            : undefined,
        channel:
          typeof req.query.channel === 'string' && req.query.channel
            ? req.query.channel
            : undefined,
        followUpStatus:
          typeof req.query.followUpStatus === 'string' && req.query.followUpStatus
            ? req.query.followUpStatus
            : undefined,
      });
      res.json(data);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/interactions', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const interaction = await createInteractionWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({interaction});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.patch('/interactions/:interactionId/follow-up', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const interaction = await updateFollowUpWorkflow(
        pgDb,
        store,
        toActor(req),
        req.params.interactionId,
        req.body,
      );
      res.json({interaction});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  // Notifications
  router.get('/notifications', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const data = await listMyNotifications(pgDb, store, toActor(req));
      res.json(data);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/notifications', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const notification = await dispatchNotificationWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({notification});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.patch('/notifications/:notificationId/read', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const notification = await markNotificationReadWorkflow(
        pgDb,
        store,
        toActor(req),
        req.params.notificationId,
      );
      res.json({notification});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/notifications/read-all', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const result = await markAllNotificationsReadWorkflow(
        pgDb,
        store,
        toActor(req),
      );
      res.json(result);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  // Financial Ledger (strictly admin, finance, or finance-permitted guardian read-only)
  router.get('/finance/overview', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const overview = await getFinanceOverview(pgDb, store, toActor(req), {
        studentId:
          typeof req.query.studentId === 'string' && req.query.studentId
            ? req.query.studentId
            : undefined,
        status:
          typeof req.query.status === 'string' && req.query.status
            ? req.query.status
            : undefined,
      });
      res.json(overview);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/finance/audit-history', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const events = await getFinanceAuditHistory(pgDb, store, toActor(req));
      res.json({events});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/finance/contracts', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const contract = await createTuitionContractWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({contract});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/finance/contracts/:contractId/installments', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const schedule = await createInstallmentsScheduleWorkflow(
        pgDb,
        store,
        toActor(req),
        req.params.contractId,
        req.body,
      );
      res.status(201).json(schedule);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/finance/invoices', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const invoice = await createInvoiceWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({invoice});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/finance/invoices/:invoiceId/void', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const invoice = await voidInvoiceWorkflow(
        pgDb,
        store,
        toActor(req),
        req.params.invoiceId,
        req.body,
      );
      res.json({invoice});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/finance/payments', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const payment = await recordPaymentWorkflow(
        pgDb,
        store,
        toActor(req),
        req.body,
      );
      res.status(201).json({payment});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/finance/payments/:paymentId/reverse', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const payment = await reversePaymentWorkflow(
        pgDb,
        store,
        toActor(req),
        req.params.paymentId,
        req.body,
      );
      res.json({payment});
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  return router;
}
