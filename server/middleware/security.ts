import crypto from 'node:crypto';
import type {NextFunction, Request, Response} from 'express';
import {
  ROLE_PERMISSIONS,
  SYSTEM_ROLE_TO_THEME,
  type PermissionCode,
  type SystemRole,
} from '../config/security.ts';
import type {AuthStore, UserRecord} from '../db/authStore.ts';
import {hashToken} from '../utils/crypto.ts';

export interface AuthContext {
  user: UserRecord;
  sessionId: string;
  permissions: PermissionCode[];
  theme: string;
}

export interface AuthenticatedRequest extends Request {
  correlationId: string;
  auth?: AuthContext;
}

export function correlationIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const correlationId = crypto.randomUUID();
  (req as AuthenticatedRequest).correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);
  next();
}

export function securityHeadersMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const isApiRoute = req.path.startsWith('/api');
  const isProduction = process.env.NODE_ENV?.trim().toLowerCase() === 'production';
  const isStrictProd =
    isProduction && process.env.ENFORCE_PROD_SECRETS?.trim() === 'true';

  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (isApiRoute || isStrictProd) {
    res.setHeader('X-Frame-Options', 'DENY');
  }
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()',
  );
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (isApiRoute || isStrictProd) {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  }

  if (isApiRoute) {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'",
    );
  } else if (isProduction) {
    const frameAncestors = isStrictProd
      ? "frame-ancestors 'none'"
      : "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.usercontent.goog";
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; ${frameAncestors}`,
    );
  }
  next();
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  store?: AuthStore;
  maxTrackedKeys?: number;
}) {
  const buckets = new Map<string, number[]>();
  const maxTrackedKeys = options.maxTrackedKeys ?? 5000;
  let requestCounter = 0;

  const pruneExpiredBuckets = (now: number) => {
    for (const [bucketKey, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < options.windowMs);
      if (fresh.length === 0) {
        buckets.delete(bucketKey);
      } else if (fresh.length !== timestamps.length) {
        buckets.set(bucketKey, fresh);
      }
    }
    while (buckets.size >= maxTrackedKeys) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      buckets.delete(oldestKey);
    }
  };

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    requestCounter += 1;
    if (requestCounter % 200 === 0 || buckets.size >= maxTrackedKeys) {
      pruneExpiredBuckets(now);
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${clientIp}:${req.path}`;
    const existing = buckets.get(key) ?? [];
    const activeWindow = existing.filter((ts) => now - ts < options.windowMs);

    if (activeWindow.length >= options.maxRequests) {
      const retryAfterSeconds = Math.ceil(options.windowMs / 1000);
      res.setHeader('Retry-After', String(retryAfterSeconds));

      if (options.store) {
        options.store.insertAuditEvent({
          actorUserId: null,
          action: 'auth.rate_limited',
          targetEntity: 'auth',
          correlationId:
            (req as AuthenticatedRequest).correlationId ?? crypto.randomUUID(),
          ipAddress: clientIp,
          metadata: {path: req.path},
        });
      }

      res.status(429).json({
        errorCode: 'RATE_LIMITED',
        message: 'Too many authentication attempts. Please try again later.',
      });
      return;
    }

    activeWindow.push(now);
    buckets.set(key, activeWindow);
    next();
  };
}

export function createRequireAuth(store: AuthStore, hmacKey: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        errorCode: 'UNAUTHORIZED',
        message: 'Authentication required.',
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token.length < 16) {
      res.status(401).json({
        errorCode: 'UNAUTHORIZED',
        message: 'Invalid authentication token.',
      });
      return;
    }

    const tokenHash = hashToken(token, hmacKey);
    const match = store.findActiveSessionAndUser(tokenHash);
    if (!match) {
      res.status(401).json({
        errorCode: 'INVALID_SESSION',
        message: 'Session is invalid or revoked.',
      });
      return;
    }

    if (new Date(match.session.expiresAt).getTime() <= Date.now()) {
      store.revokeSessionById(match.session.id);
      store.insertAuditEvent({
        actorUserId: match.user.id,
        action: 'auth.session_expired',
        targetEntity: 'user_sessions',
        targetRecordId: match.session.id,
        correlationId:
          (req as AuthenticatedRequest).correlationId ?? crypto.randomUUID(),
        ipAddress: req.ip ?? null,
      });
      res.status(401).json({
        errorCode: 'SESSION_EXPIRED',
        message: 'Session has expired. Please sign in again.',
      });
      return;
    }

    if (match.user.status !== 'active') {
      store.revokeSessionById(match.session.id);
      res.status(403).json({
        errorCode: 'ACCOUNT_INACTIVE',
        message: 'Account is suspended or locked.',
      });
      return;
    }

    (req as AuthenticatedRequest).auth = {
      user: match.user,
      sessionId: match.session.id,
      permissions: ROLE_PERMISSIONS[match.user.role],
      theme: SYSTEM_ROLE_TO_THEME[match.user.role],
    };

    next();
  };
}

export function createRequireRoles(
  allowedRoles: SystemRole[],
  store: AuthStore,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.auth) {
      res.status(401).json({
        errorCode: 'UNAUTHORIZED',
        message: 'Authentication required.',
      });
      return;
    }

    if (!allowedRoles.includes(authReq.auth.user.role)) {
      store.insertAuditEvent({
        actorUserId: authReq.auth.user.id,
        action: 'authz.denied',
        targetEntity: 'route',
        correlationId: authReq.correlationId,
        ipAddress: req.ip ?? null,
        metadata: {
          path: req.path,
          method: req.method,
          actorRole: authReq.auth.user.role,
          requiredRoles: allowedRoles,
        },
      });

      res.status(403).json({
        errorCode: 'FORBIDDEN',
        message: 'Insufficient permissions for this resource.',
      });
      return;
    }

    next();
  };
}

export function createRequirePermission(
  requiredPermission: PermissionCode,
  store: AuthStore,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.auth) {
      res.status(401).json({
        errorCode: 'UNAUTHORIZED',
        message: 'Authentication required.',
      });
      return;
    }

    if (!authReq.auth.permissions.includes(requiredPermission)) {
      store.insertAuditEvent({
        actorUserId: authReq.auth.user.id,
        action: 'authz.denied',
        targetEntity: 'permission',
        correlationId: authReq.correlationId,
        ipAddress: req.ip ?? null,
        metadata: {
          path: req.path,
          method: req.method,
          actorRole: authReq.auth.user.role,
          requiredPermission,
        },
      });

      res.status(403).json({
        errorCode: 'FORBIDDEN',
        message: 'Permission denied.',
      });
      return;
    }

    next();
  };
}
