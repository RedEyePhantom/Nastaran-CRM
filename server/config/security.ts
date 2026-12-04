import crypto from 'node:crypto';
import type {ThemeKey} from '../../src/types/foundation.ts';

export const SYSTEM_ROLES = [
  'admin',
  'supervisor',
  'counselor',
  'student',
  'parent',
  'finance',
] as const;

export type SystemRole = (typeof SYSTEM_ROLES)[number];

export const ACCOUNT_STATUSES = ['active', 'suspended', 'locked'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export type PermissionCode =
  | 'users:read'
  | 'users:create'
  | 'users:manage_status'
  | 'users:manage_role'
  | 'audit:read'
  | 'students:read_all'
  | 'students:read_assigned'
  | 'counselors:manage'
  | 'planning:manage'
  | 'planning:read_self'
  | 'reports:study_submit'
  | 'exams:manage'
  | 'exams:read_self'
  | 'counseling:manage'
  | 'finance:read'
  | 'finance:manage'
  | 'finance:read_child';

export const ROLE_PERMISSIONS: Record<SystemRole, PermissionCode[]> = {
  admin: [
    'users:read',
    'users:create',
    'users:manage_status',
    'users:manage_role',
    'audit:read',
    'students:read_all',
    'counselors:manage',
    'planning:manage',
    'exams:manage',
    'counseling:manage',
    'finance:read',
    'finance:manage',
  ],
  supervisor: [
    'users:read',
    'users:create',
    'users:manage_status',
    'students:read_all',
    'counselors:manage',
    'planning:manage',
    'exams:manage',
    'counseling:manage',
  ],
  counselor: [
    'students:read_assigned',
    'planning:manage',
    'exams:manage',
    'counseling:manage',
  ],
  student: [
    'planning:read_self',
    'reports:study_submit',
    'exams:read_self',
  ],
  parent: [
    'planning:read_self',
    'exams:read_self',
    'finance:read_child',
  ],
  finance: [
    'finance:read',
    'finance:manage',
  ],
};

export const SYSTEM_ROLE_TO_THEME: Record<SystemRole, ThemeKey> = {
  admin: 'admin',
  supervisor: 'admin',
  counselor: 'counselor',
  student: 'student',
  parent: 'parent',
  finance: 'finance',
};

export const SUPERVISOR_MANAGEABLE_ROLES: SystemRole[] = [
  'counselor',
  'student',
  'parent',
];

export const SECURITY_POLICY = {
  sessionTtlMinutes: 480,
  rememberMeTtlMinutes: 1440 * 7,
  passwordResetTtlMinutes: 15,
  maxFailedLoginAttempts: 5,
  lockoutDurationMinutes: 15,
  loginRateLimitWindowMs: 15 * 60 * 1000,
  loginRateLimitMaxRequests: 20,
  minPasswordLength: 8,
} as const;

const WEAK_SECRET_FRAGMENTS = [
  'changeme',
  'change-me',
  'placeholder',
  'example',
  'default-secret',
  'replace-with',
  '12345678',
] as const;

export function isWeakSessionSecret(secret: string): boolean {
  const trimmed = secret.trim();
  if (trimmed.length < 32) {
    return true;
  }
  if (new Set(trimmed).size < 8) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  return WEAK_SECRET_FRAGMENTS.some((fragment) => lower.includes(fragment));
}

let runtimeSessionHmacKey: string | null = null;

export function getSessionHmacKey(): string {
  const configured = process.env.SESSION_HMAC_KEY?.trim();
  const isProduction =
    process.env.NODE_ENV?.trim().toLowerCase() === 'production';
  const enforceProdSecrets =
    process.env.ENFORCE_PROD_SECRETS?.trim() === 'true' ||
    process.env.REQUIRE_EXTERNAL_PG?.trim() === 'true';

  if (configured) {
    if (isProduction && isWeakSessionSecret(configured)) {
      throw new Error(
        'SESSION_HMAC_KEY is too weak for production. Provide a cryptographically random secret of at least 32 characters.',
      );
    }
    if (configured.length >= 32) {
      return configured;
    }
    if (isProduction) {
      throw new Error(
        'SESSION_HMAC_KEY is too weak for production. Provide a cryptographically random secret of at least 32 characters.',
      );
    }
  }

  if (isProduction && enforceProdSecrets) {
    throw new Error(
      'SESSION_HMAC_KEY must be explicitly configured when ENFORCE_PROD_SECRETS=true (minimum 32 characters).',
    );
  }

  if (!runtimeSessionHmacKey) {
    runtimeSessionHmacKey = crypto.randomBytes(32).toString('hex');
  }
  return runtimeSessionHmacKey;
}
