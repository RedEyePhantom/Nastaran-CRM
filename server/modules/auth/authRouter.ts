import crypto from 'node:crypto';
import {Router} from 'express';
import {z} from 'zod';
import {
  ROLE_PERMISSIONS,
  SECURITY_POLICY,
  SYSTEM_ROLE_TO_THEME,
} from '../../config/security.ts';
import {AuthStore, DatabaseAccessError} from '../../db/authStore.ts';
import {
  createRateLimiter,
  createRequireAuth,
  type AuthenticatedRequest,
} from '../../middleware/security.ts';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../../utils/crypto.ts';

const bootstrapAdminSchema = z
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
    password: z.string().min(SECURITY_POLICY.minPasswordLength).max(128),
    bootstrapPasscode: z.string().optional(),
  })
  .strict();

const loginSchema = z
  .object({
    identifier: z.string().trim().min(3).max(128),
    password: z.string().min(1).max(128),
    rememberMe: z.boolean().optional().default(false),
  })
  .strict();

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(SECURITY_POLICY.minPasswordLength).max(128),
  })
  .strict();

const forgotPasswordSchema = z
  .object({
    phone: z
      .string()
      .trim()
      .regex(/^09\d{9}$/),
  })
  .strict();

const resetPasswordSchema = z
  .object({
    resetToken: z.string().trim().min(16).max(256),
    newPassword: z.string().min(SECURITY_POLICY.minPasswordLength).max(128),
  })
  .strict();

export interface AuthRouterOptions {
  store: AuthStore;
  hmacKey: string;
  loginRateLimitMax?: number;
  sessionTtlMinutes?: number;
  ensureReady?: () => Promise<unknown>;
  onPasswordResetTokenIssued?: (payload: {
    userId: string;
    resetToken: string;
  }) => void;
}

function constantTimeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();
  const {store, hmacKey} = options;
  const requireAuth = createRequireAuth(store, hmacKey);
  const authRateLimit = createRateLimiter({
    windowMs: SECURITY_POLICY.loginRateLimitWindowMs,
    maxRequests:
      options.loginRateLimitMax ?? SECURITY_POLICY.loginRateLimitMaxRequests,
    store,
  });

  router.get('/bootstrap-status', async (_req, res) => {
    if (options.ensureReady) {
      await options.ensureReady().catch(() => {});
    }
    const hasAdmin = store.hasAnyAdmin();
    const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
    res.json({
      needsSetup: !hasAdmin,
      passcodeRequired: Boolean(envPasscode),
    });
  });

  router.post('/bootstrap-admin', authRateLimit, async (req, res) => {
    const parsed = bootstrapAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        errorCode: 'VALIDATION_ERROR',
        message: 'Invalid administrator setup payload.',
      });
      return;
    }

    const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
    if (envPasscode) {
      if (
        !parsed.data.bootstrapPasscode ||
        !constantTimeCompare(parsed.data.bootstrapPasscode, envPasscode)
      ) {
        res.status(403).json({
          errorCode: 'INVALID_BOOTSTRAP_PASSCODE',
          message: 'Invalid administrator bootstrap passcode.',
        });
        return;
      }
    }

    try {
      const passwordHash = await hashPassword(parsed.data.password);
      const created = store.createFirstAdmin({
        username: parsed.data.username,
        phone: parsed.data.phone,
        passwordHash,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
      });

      const accessToken = generateOpaqueToken();
      const tokenHash = hashToken(accessToken, hmacKey);
      const ttlMinutes =
        options.sessionTtlMinutes ?? SECURITY_POLICY.sessionTtlMinutes;
      const expiresAt = new Date(
        Date.now() + ttlMinutes * 60 * 1000,
      ).toISOString();

      store.createSession({
        userId: created.id,
        tokenHash,
        expiresAt,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      store.insertAuditEvent({
        actorUserId: created.id,
        action: 'auth.admin_bootstrapped',
        targetEntity: 'users',
        targetRecordId: created.id,
        correlationId: (req as AuthenticatedRequest).correlationId,
        ipAddress: req.ip ?? null,
        metadata: {username: created.username},
      });

      res.status(201).json({
        accessToken,
        expiresAt,
        user: created,
        theme: SYSTEM_ROLE_TO_THEME[created.role],
        permissions: ROLE_PERMISSIONS[created.role],
      });
    } catch (error) {
      if (error instanceof DatabaseAccessError) {
        res.status(error.statusCode).json({
          errorCode: error.code,
          message: error.message,
        });
        return;
      }
      res.status(500).json({
        errorCode: 'INTERNAL_ERROR',
        message: 'Unable to complete initial setup.',
      });
    }
  });

  router.post('/login', authRateLimit, async (req, res) => {
    if (options.ensureReady) {
      await options.ensureReady().catch(() => {});
    }
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        errorCode: 'VALIDATION_ERROR',
        message: 'Invalid login request.',
      });
      return;
    }

    const authReq = req as AuthenticatedRequest;
    const candidate = store.findUserForAuthentication(parsed.data.identifier);

    if (!candidate) {
      store.insertAuditEvent({
        actorUserId: null,
        action: 'auth.login.failed',
        targetEntity: 'users',
        correlationId: authReq.correlationId,
        ipAddress: req.ip ?? null,
        metadata: {reason: 'unknown_identifier'},
      });
      res.status(401).json({
        errorCode: 'INVALID_CREDENTIALS',
        message: 'Invalid username or password.',
      });
      return;
    }

    if (candidate.status === 'suspended') {
      store.insertAuditEvent({
        actorUserId: candidate.id,
        action: 'auth.login.blocked_suspended',
        targetEntity: 'users',
        targetRecordId: candidate.id,
        correlationId: authReq.correlationId,
        ipAddress: req.ip ?? null,
      });
      res.status(403).json({
        errorCode: 'ACCOUNT_SUSPENDED',
        message: 'This account has been suspended by an administrator.',
      });
      return;
    }

    if (
      candidate.status === 'locked' ||
      (candidate.lockedUntil &&
        new Date(candidate.lockedUntil).getTime() > Date.now())
    ) {
      store.insertAuditEvent({
        actorUserId: candidate.id,
        action: 'auth.login.blocked_locked',
        targetEntity: 'users',
        targetRecordId: candidate.id,
        correlationId: authReq.correlationId,
        ipAddress: req.ip ?? null,
      });
      res.status(423).json({
        errorCode: 'ACCOUNT_LOCKED',
        message: 'Account is temporarily locked due to failed login attempts.',
      });
      return;
    }

    const passwordValid = await verifyPassword(
      parsed.data.password,
      candidate.passwordHash,
    );

    if (!passwordValid) {
      const lockResult = store.recordFailedLogin(candidate.id);
      store.insertAuditEvent({
        actorUserId: candidate.id,
        action: lockResult.becameLocked
          ? 'auth.login.locked'
          : 'auth.login.failed',
        targetEntity: 'users',
        targetRecordId: candidate.id,
        correlationId: authReq.correlationId,
        ipAddress: req.ip ?? null,
        metadata: {failedLoginCount: lockResult.failedLoginCount},
      });
      res.status(401).json({
        errorCode: 'INVALID_CREDENTIALS',
        message: 'Invalid username or password.',
      });
      return;
    }

    store.recordSuccessfulLogin(candidate.id);
    const accessToken = generateOpaqueToken();
    const tokenHash = hashToken(accessToken, hmacKey);
    const ttlMinutes =
      options.sessionTtlMinutes ??
      (parsed.data.rememberMe
        ? SECURITY_POLICY.rememberMeTtlMinutes
        : SECURITY_POLICY.sessionTtlMinutes);
    const expiresAt = new Date(
      Date.now() + ttlMinutes * 60 * 1000,
    ).toISOString();

    const session = store.createSession({
      userId: candidate.id,
      tokenHash,
      expiresAt,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    store.insertAuditEvent({
      actorUserId: candidate.id,
      action: 'auth.login.success',
      targetEntity: 'user_sessions',
      targetRecordId: session.id,
      correlationId: authReq.correlationId,
      ipAddress: req.ip ?? null,
      metadata: {role: candidate.role},
    });

    const {passwordHash: _omitted, ...safeUser} = candidate;
    res.json({
      accessToken,
      expiresAt,
      user: safeUser,
      theme: SYSTEM_ROLE_TO_THEME[safeUser.role],
      permissions: ROLE_PERMISSIONS[safeUser.role],
    });
  });

  router.get('/me', requireAuth, (req, res) => {
    const authReq = req as AuthenticatedRequest;
    res.json({
      user: authReq.auth!.user,
      theme: authReq.auth!.theme,
      permissions: authReq.auth!.permissions,
    });
  });

  router.post('/logout', requireAuth, (req, res) => {
    const authReq = req as AuthenticatedRequest;
    store.revokeSessionById(authReq.auth!.sessionId);
    store.insertAuditEvent({
      actorUserId: authReq.auth!.user.id,
      action: 'auth.logout',
      targetEntity: 'user_sessions',
      targetRecordId: authReq.auth!.sessionId,
      correlationId: authReq.correlationId,
      ipAddress: req.ip ?? null,
    });
    res.status(204).send();
  });

  router.post('/change-password', requireAuth, async (req, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        errorCode: 'VALIDATION_ERROR',
        message: 'Invalid password change payload.',
      });
      return;
    }

    const authReq = req as AuthenticatedRequest;
    const actor = {
      userId: authReq.auth!.user.id,
      role: authReq.auth!.user.role,
    };

    const userRecord = store.getUserWithPasswordById(actor, actor.userId);
    if (!userRecord) {
      res.status(404).json({errorCode: 'USER_NOT_FOUND'});
      return;
    }

    const currentValid = await verifyPassword(
      parsed.data.currentPassword,
      userRecord.passwordHash,
    );
    if (!currentValid) {
      res.status(400).json({
        errorCode: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect.',
      });
      return;
    }

    const nextHash = await hashPassword(parsed.data.newPassword);
    store.updateOwnPassword(actor, nextHash, authReq.auth!.sessionId);

    store.insertAuditEvent({
      actorUserId: actor.userId,
      action: 'auth.password_changed',
      targetEntity: 'users',
      targetRecordId: actor.userId,
      correlationId: authReq.correlationId,
      ipAddress: req.ip ?? null,
    });

    res.json({success: true});
  });

  router.post('/forgot-password', authRateLimit, (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        errorCode: 'VALIDATION_ERROR',
        message: 'Valid phone number is required.',
      });
      return;
    }

    const authReq = req as AuthenticatedRequest;
    const user = store.findUserForAuthentication(parsed.data.phone);

    if (user && user.status === 'active') {
      const resetToken = generateOpaqueToken();
      const tokenHash = hashToken(resetToken, hmacKey);
      const expiresAt = new Date(
        Date.now() + SECURITY_POLICY.passwordResetTtlMinutes * 60 * 1000,
      ).toISOString();

      store.createPasswordResetToken({
        userId: user.id,
        tokenHash,
        expiresAt,
      });

      store.insertAuditEvent({
        actorUserId: user.id,
        action: 'auth.password_reset_requested',
        targetEntity: 'password_reset_tokens',
        targetRecordId: user.id,
        correlationId: authReq.correlationId,
        ipAddress: req.ip ?? null,
      });

      if (options.onPasswordResetTokenIssued) {
        options.onPasswordResetTokenIssued({
          userId: user.id,
          resetToken,
        });
      }
    }

    /* Uniform response prevents phone number enumeration */
    res.json({
      success: true,
      message: 'If the account exists, recovery instructions have been issued.',
    });
  });

  router.post('/reset-password', authRateLimit, async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        errorCode: 'VALIDATION_ERROR',
        message: 'Invalid password reset request.',
      });
      return;
    }

    const authReq = req as AuthenticatedRequest;
    const tokenHash = hashToken(parsed.data.resetToken, hmacKey);
    const nextHash = await hashPassword(parsed.data.newPassword);
    const updatedUserId = store.consumePasswordResetToken(tokenHash, nextHash);

    if (!updatedUserId) {
      res.status(400).json({
        errorCode: 'INVALID_OR_EXPIRED_RESET_TOKEN',
        message: 'Password reset token is invalid or has expired.',
      });
      return;
    }

    store.insertAuditEvent({
      actorUserId: updatedUserId,
      action: 'auth.password_reset_completed',
      targetEntity: 'users',
      targetRecordId: updatedUserId,
      correlationId: authReq.correlationId,
      ipAddress: req.ip ?? null,
    });

    res.json({success: true});
  });

  return router;
}
