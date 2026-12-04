import {Router} from 'express';
import {z} from 'zod';
import {
  ACCOUNT_STATUSES,
  SECURITY_POLICY,
  SYSTEM_ROLES,
} from '../../config/security.ts';
import {AuthStore, DatabaseAccessError} from '../../db/authStore.ts';
import {
  createRequireAuth,
  createRequirePermission,
  createRequireRoles,
  type AuthenticatedRequest,
} from '../../middleware/security.ts';
import {hashPassword} from '../../utils/crypto.ts';

const createUserSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(4)
      .max(64)
      .regex(/^[a-zA-Z0-9._-]+$/),
    phone: z
      .string()
      .trim()
      .regex(/^09\d{9}$/),
    firstName: z.string().trim().min(2).max(100),
    lastName: z.string().trim().min(2).max(100),
    role: z.enum(SYSTEM_ROLES),
    password: z.string().min(SECURITY_POLICY.minPasswordLength).max(128),
  })
  .strict();

const updateStatusSchema = z
  .object({
    status: z.enum(ACCOUNT_STATUSES),
  })
  .strict();

const updateRoleSchema = z
  .object({
    role: z.enum(SYSTEM_ROLES),
  })
  .strict();

const uuidParamSchema = z.string().uuid();

export function createUsersAndProtectedRouter(options: {
  store: AuthStore;
  hmacKey: string;
}): {usersRouter: Router; auditRouter: Router; protectedRouter: Router} {
  const {store, hmacKey} = options;
  const requireAuth = createRequireAuth(store, hmacKey);

  const usersRouter = Router();
  usersRouter.use(requireAuth);

  usersRouter.get(
    '/',
    createRequirePermission('users:read', store),
    (req, res) => {
      const authReq = req as AuthenticatedRequest;
      try {
        const users = store.listUsersScoped({
          userId: authReq.auth!.user.id,
          role: authReq.auth!.user.role,
        });
        res.json({users});
      } catch (error) {
        if (error instanceof DatabaseAccessError) {
          res.status(error.statusCode).json({
            errorCode: error.code,
            message: error.message,
          });
          return;
        }
        res.status(500).json({errorCode: 'INTERNAL_ERROR'});
      }
    },
  );

  usersRouter.post(
    '/',
    createRequirePermission('users:create', store),
    async (req, res) => {
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          errorCode: 'VALIDATION_ERROR',
          message: 'Invalid account creation payload.',
        });
        return;
      }

      const authReq = req as AuthenticatedRequest;
      try {
        const passwordHash = await hashPassword(parsed.data.password);
        const created = store.createUserScoped(
          {
            userId: authReq.auth!.user.id,
            role: authReq.auth!.user.role,
          },
          {
            username: parsed.data.username,
            phone: parsed.data.phone,
            firstName: parsed.data.firstName,
            lastName: parsed.data.lastName,
            role: parsed.data.role,
            passwordHash,
          },
        );

        store.insertAuditEvent({
          actorUserId: authReq.auth!.user.id,
          action: 'user.created',
          targetEntity: 'users',
          targetRecordId: created.id,
          correlationId: authReq.correlationId,
          ipAddress: req.ip ?? null,
          metadata: {createdRole: created.role, username: created.username},
        });

        res.status(201).json({user: created});
      } catch (error) {
        if (error instanceof DatabaseAccessError) {
          if (error.code === 'DB_PRIVILEGE_ESCALATION_BLOCKED') {
            store.insertAuditEvent({
              actorUserId: authReq.auth!.user.id,
              action: 'authz.privilege_escalation_attempt',
              targetEntity: 'users',
              correlationId: authReq.correlationId,
              ipAddress: req.ip ?? null,
              metadata: {attemptedRole: parsed.data.role},
            });
          }
          res.status(error.statusCode).json({
            errorCode: error.code,
            message: error.message,
          });
          return;
        }
        res.status(500).json({errorCode: 'INTERNAL_ERROR'});
      }
    },
  );

  usersRouter.patch(
    '/:id/status',
    createRequirePermission('users:manage_status', store),
    (req, res) => {
      const parsed = updateStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          errorCode: 'VALIDATION_ERROR',
          message: 'Invalid status payload.',
        });
        return;
      }

      const authReq = req as AuthenticatedRequest;
      const targetIdParsed = uuidParamSchema.safeParse(req.params.id);
      if (!targetIdParsed.success) {
        res.status(400).json({
          errorCode: 'VALIDATION_ERROR',
          message: 'Invalid target user ID.',
        });
        return;
      }
      const targetUserId = targetIdParsed.data;

      try {
        const updated = store.updateUserStatusScoped(
          {
            userId: authReq.auth!.user.id,
            role: authReq.auth!.user.role,
          },
          targetUserId,
          parsed.data.status,
        );

        store.insertAuditEvent({
          actorUserId: authReq.auth!.user.id,
          action: 'user.status_changed',
          targetEntity: 'users',
          targetRecordId: updated.id,
          correlationId: authReq.correlationId,
          ipAddress: req.ip ?? null,
          metadata: {nextStatus: updated.status},
        });

        res.json({user: updated});
      } catch (error) {
        if (error instanceof DatabaseAccessError) {
          res.status(error.statusCode).json({
            errorCode: error.code,
            message: error.message,
          });
          return;
        }
        res.status(500).json({errorCode: 'INTERNAL_ERROR'});
      }
    },
  );

  usersRouter.patch(
    '/:id/role',
    createRequirePermission('users:manage_role', store),
    (req, res) => {
      const parsed = updateRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          errorCode: 'VALIDATION_ERROR',
          message: 'Invalid role payload.',
        });
        return;
      }

      const authReq = req as AuthenticatedRequest;
      const targetIdParsed = uuidParamSchema.safeParse(req.params.id);
      if (!targetIdParsed.success) {
        res.status(400).json({
          errorCode: 'VALIDATION_ERROR',
          message: 'Invalid target user ID.',
        });
        return;
      }
      const targetUserId = targetIdParsed.data;

      try {
        const updated = store.updateUserRoleScoped(
          {
            userId: authReq.auth!.user.id,
            role: authReq.auth!.user.role,
          },
          targetUserId,
          parsed.data.role,
        );

        store.insertAuditEvent({
          actorUserId: authReq.auth!.user.id,
          action: 'user.role_changed',
          targetEntity: 'users',
          targetRecordId: updated.id,
          correlationId: authReq.correlationId,
          ipAddress: req.ip ?? null,
          metadata: {nextRole: updated.role},
        });

        res.json({user: updated});
      } catch (error) {
        if (error instanceof DatabaseAccessError) {
          res.status(error.statusCode).json({
            errorCode: error.code,
            message: error.message,
          });
          return;
        }
        res.status(500).json({errorCode: 'INTERNAL_ERROR'});
      }
    },
  );

  const auditRouter = Router();
  auditRouter.use(requireAuth);
  auditRouter.get(
    '/',
    createRequirePermission('audit:read', store),
    (req, res) => {
      const authReq = req as AuthenticatedRequest;
      const limit = Number(req.query.limit ?? 50);
      try {
        const logs = store.listAuditEventsScoped(
          {
            userId: authReq.auth!.user.id,
            role: authReq.auth!.user.role,
          },
          Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 50,
        );
        res.json({logs});
      } catch (error) {
        if (error instanceof DatabaseAccessError) {
          res.status(error.statusCode).json({
            errorCode: error.code,
            message: error.message,
          });
          return;
        }
        res.status(500).json({errorCode: 'INTERNAL_ERROR'});
      }
    },
  );

  /* Role-scoped protected gate routes for Phase 2 authorization boundaries */
  const protectedRouter = Router();
  protectedRouter.use(requireAuth);

  protectedRouter.get(
    '/admin-summary',
    createRequireRoles(['admin'], store),
    (req, res) => {
      const authReq = req as AuthenticatedRequest;
      res.json({scope: 'admin', actorId: authReq.auth!.user.id});
    },
  );

  protectedRouter.get(
    '/supervisor-workspace',
    createRequireRoles(['admin', 'supervisor'], store),
    (req, res) => {
      const authReq = req as AuthenticatedRequest;
      res.json({scope: 'supervisor', actorId: authReq.auth!.user.id});
    },
  );

  protectedRouter.get(
    '/counselor-workspace',
    createRequireRoles(['admin', 'supervisor', 'counselor'], store),
    (req, res) => {
      const authReq = req as AuthenticatedRequest;
      res.json({scope: 'counselor', actorId: authReq.auth!.user.id});
    },
  );

  protectedRouter.get(
    '/student-portal',
    createRequireRoles(['student'], store),
    (req, res) => {
      const authReq = req as AuthenticatedRequest;
      res.json({scope: 'student', actorId: authReq.auth!.user.id});
    },
  );

  protectedRouter.get(
    '/parent-portal',
    createRequireRoles(['parent'], store),
    (req, res) => {
      const authReq = req as AuthenticatedRequest;
      res.json({scope: 'parent', actorId: authReq.auth!.user.id});
    },
  );

  protectedRouter.get(
    '/finance-ledger',
    createRequireRoles(['admin', 'finance'], store),
    (req, res) => {
      const authReq = req as AuthenticatedRequest;
      res.json({scope: 'finance', actorId: authReq.auth!.user.id});
    },
  );

  return {usersRouter, auditRouter, protectedRouter};
}
