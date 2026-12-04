import {Router, type Request, type RequestHandler} from 'express';
import {AuthStore} from '../../db/authStore.ts';
import type {PgDatabaseHandle} from '../../db/pgClient.ts';
import {
  createRequireAuth,
  type AuthenticatedRequest,
} from '../../middleware/security.ts';
import {handleDomainRouteError} from '../../utils/httpErrors.ts';
import {DomainServiceError} from '../core/coreDataService.ts';
import {
  buildReportExportFilename,
  generateExcelReportBuffer,
  generatePdfReportBuffer,
} from './exportService.ts';
import {
  generateReportData,
  getReportsMetadata,
  recordReportExportAudit,
} from './reportsService.ts';

function handleRouteError(res: Parameters<RequestHandler>[1], error: unknown): void {
  handleDomainRouteError(res, error, 'Unexpected reporting service error.');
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

function extractReportQueryParams(query: Request['query']): Record<string, unknown> {
  const allowedKeys = [
    'preset',
    'jalaliFrom',
    'jalaliTo',
    'fromDate',
    'toDate',
    'studentId',
    'counselorUserId',
    'gradeLevelId',
    'subjectId',
    'invoiceStatus',
  ];
  const out: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    const val = query[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      out[key] = val.trim();
    }
  }
  return out;
}

export function createReportsRouter(options: {
  store: AuthStore;
  hmacKey: string;
  getPgDb: () => Promise<PgDatabaseHandle>;
}): Router {
  const {store, hmacKey, getPgDb} = options;
  const router = Router();
  const requireAuth = createRequireAuth(store, hmacKey);

  router.use(requireAuth);

  router.get('/meta', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const meta = await getReportsMetadata(pgDb, store, toActor(req));
      res.json(meta);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/:reportType/export', async (req, res) => {
    try {
      const format =
        typeof req.query.format === 'string'
          ? req.query.format.trim().toLowerCase()
          : '';
      if (format !== 'xlsx' && format !== 'pdf') {
        throw new DomainServiceError(
          'INVALID_EXPORT_FORMAT',
          'Export format must be xlsx or pdf',
          400,
        );
      }

      const pgDb = await getPgDb();
      const actor = toActor(req);
      const report = await generateReportData(
        pgDb,
        store,
        actor,
        req.params.reportType,
        extractReportQueryParams(req.query),
      );

      const buffer =
        format === 'xlsx'
          ? await generateExcelReportBuffer(report)
          : await generatePdfReportBuffer(report);

      await recordReportExportAudit(pgDb, actor, report, format);

      const filename = buildReportExportFilename(report, format);
      const contentType =
        format === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/pdf';

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/:reportType', async (req, res) => {
    try {
      const pgDb = await getPgDb();
      const report = await generateReportData(
        pgDb,
        store,
        toActor(req),
        req.params.reportType,
        extractReportQueryParams(req.query),
      );
      res.json(report);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  return router;
}
