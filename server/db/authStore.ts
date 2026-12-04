import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {
  SECURITY_POLICY,
  SUPERVISOR_MANAGEABLE_ROLES,
  type AccountStatus,
  type SystemRole,
} from '../config/security.ts';
import {redactMetadata} from '../utils/crypto.ts';

export interface DbActorContext {
  userId: string;
  role: SystemRole;
}

export interface UserRecord {
  id: string;
  username: string;
  phone: string;
  firstName: string;
  lastName: string;
  role: SystemRole;
  status: AccountStatus;
  failedLoginCount: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AuthUserInternal extends UserRecord {
  passwordHash: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface AuditLogRecord {
  id: string;
  actorUserId: string | null;
  action: string;
  targetEntity: string;
  targetRecordId: string | null;
  correlationId: string;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface RawUserRow {
  id: string;
  username: string;
  phone: string;
  password_hash: string;
  first_name: string;
  last_name: string;
  role_code: SystemRole;
  status: AccountStatus;
  failed_login_count: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
}

function toPublicUser(row: RawUserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    phone: row.phone,
    firstName: row.first_name,
    lastName: row.last_name,
    role: row.role_code,
    status: row.status,
    failedLoginCount: row.failed_login_count,
    lockedUntil: row.locked_until,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  };
}

export class DatabaseAccessError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(code: string, message: string, statusCode = 403) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class AuthStore {
  private readonly db: DatabaseSync;

  constructor(dbPath?: string) {
    const explicitPath = dbPath ?? process.env.NASTARAN_DB_PATH?.trim();
    const defaultPath = path.resolve(
      process.cwd(),
      'data',
      'nastaran-auth.sqlite',
    );
    let resolvedPath = explicitPath || defaultPath;

    const openSqliteDb = (targetPath: string): DatabaseSync => {
      if (targetPath !== ':memory:') {
        const parentDir = path.dirname(targetPath);
        if (!fs.existsSync(parentDir)) {
          fs.mkdirSync(parentDir, {recursive: true});
        }
      }
      const instance = new DatabaseSync(targetPath);
      instance.exec('PRAGMA foreign_keys = ON;');
      instance.exec('PRAGMA journal_mode = WAL;');
      return instance;
    };

    try {
      this.db = openSqliteDb(resolvedPath);
    } catch (error) {
      const errCode = (error as {code?: string} | null)?.code;
      const canFallback =
        !explicitPath &&
        process.env.ENFORCE_PROD_SECRETS?.trim() !== 'true' &&
        (errCode === 'EACCES' ||
          errCode === 'EROFS' ||
          errCode === 'EPERM' ||
          (error instanceof Error &&
            /readonly|permission denied|unable to open/i.test(error.message)));
      if (!canFallback) {
        throw error;
      }
      resolvedPath = path.join(
        os.tmpdir(),
        'nastaran-crm',
        'nastaran-auth.sqlite',
      );
      this.db = openSqliteDb(resolvedPath);
    }

    this.initializeSchema();
  }

  private initializeSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        phone TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        role_code TEXT NOT NULL CHECK (role_code IN ('admin', 'supervisor', 'counselor', 'student', 'parent', 'finance')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'locked')),
        failed_login_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
        locked_until TEXT NULL,
        last_login_at TEXT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_users_role_status ON users (role_code, status);

      CREATE TABLE IF NOT EXISTS user_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        ip_address TEXT NULL,
        user_agent TEXT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_user_sessions_active ON user_sessions (user_id, expires_at);

      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
        action TEXT NOT NULL,
        target_entity TEXT NOT NULL,
        target_record_id TEXT NULL,
        correlation_id TEXT NOT NULL,
        ip_address TEXT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);

      CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
      BEFORE UPDATE ON audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'audit_logs is append-only');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
      BEFORE DELETE ON audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'audit_logs is append-only');
      END;
    `);
  }

  public close(): void {
    this.db.close();
  }

  public ping(): boolean {
    const row = this.db.prepare('SELECT 1 AS ok').get() as
      | {ok: number}
      | undefined;
    return row?.ok === 1;
  }

  public hasAnyAdmin(): boolean {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) as cnt FROM users WHERE role_code = 'admin' AND deleted_at IS NULL",
      )
      .get() as {cnt: number};
    return row.cnt > 0;
  }

  public createFirstAdmin(input: {
    username: string;
    phone: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
  }): UserRecord {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const existing = this.db
        .prepare(
          "SELECT COUNT(*) as cnt FROM users WHERE role_code = 'admin' AND deleted_at IS NULL",
        )
        .get() as {cnt: number};

      if (existing.cnt > 0) {
        throw new DatabaseAccessError(
          'BOOTSTRAP_LOCKED',
          'Initial administrator account already exists',
          409,
        );
      }

      this.db
        .prepare(
          `INSERT INTO users (
            id, username, phone, password_hash, first_name, last_name,
            role_code, status, failed_login_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'admin', 'active', 0, ?, ?)`,
        )
        .run(
          id,
          input.username.toLowerCase(),
          input.phone,
          input.passwordHash,
          input.firstName,
          input.lastName,
          now,
          now,
        );

      const created = this.db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(id) as unknown as RawUserRow;

      this.db.exec('COMMIT;');
      return toPublicUser(created);
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  public findUserForAuthentication(identifier: string): AuthUserInternal | null {
    const normalized = identifier.trim().toLowerCase();
    const row = this.db
      .prepare(
        `SELECT * FROM users
         WHERE (LOWER(username) = ? OR phone = ?)
           AND deleted_at IS NULL
         LIMIT 1`,
      )
      .get(normalized, identifier.trim()) as unknown as RawUserRow | undefined;

    if (!row) {
      return null;
    }

    return {
      ...toPublicUser(row),
      passwordHash: row.password_hash,
    };
  }

  public recordFailedLogin(userId: string): {
    failedLoginCount: number;
    lockedUntil: string | null;
    becameLocked: boolean;
  } {
    const now = new Date();
    const row = this.db
      .prepare('SELECT failed_login_count, status FROM users WHERE id = ?')
      .get(userId) as
      | {failed_login_count: number; status: AccountStatus}
      | undefined;

    if (!row) {
      return {failedLoginCount: 0, lockedUntil: null, becameLocked: false};
    }

    const nextCount = row.failed_login_count + 1;
    const shouldLock = nextCount >= SECURITY_POLICY.maxFailedLoginAttempts;
    const lockedUntil = shouldLock
      ? new Date(
          now.getTime() + SECURITY_POLICY.lockoutDurationMinutes * 60 * 1000,
        ).toISOString()
      : null;

    this.db
      .prepare(
        `UPDATE users
         SET failed_login_count = ?,
             locked_until = COALESCE(?, locked_until),
             updated_at = ?
         WHERE id = ?`,
      )
      .run(nextCount, lockedUntil, now.toISOString(), userId);

    return {
      failedLoginCount: nextCount,
      lockedUntil,
      becameLocked: shouldLock,
    };
  }

  public recordSuccessfulLogin(userId: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE users
         SET failed_login_count = 0,
             locked_until = NULL,
             last_login_at = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(now, now, userId);
  }

  public createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
    ipAddress?: string;
    userAgent?: string;
  }): SessionRecord {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO user_sessions (
          id, user_id, token_hash, ip_address, user_agent, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.userId,
        input.tokenHash,
        input.ipAddress ?? null,
        input.userAgent ?? null,
        input.expiresAt,
        now,
      );

    return {
      id,
      userId: input.userId,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };
  }

  public findActiveSessionAndUser(tokenHash: string): {
    session: SessionRecord;
    user: UserRecord;
  } | null {
    const row = this.db
      .prepare(
        `SELECT
           s.id as s_id,
           s.user_id as s_user_id,
           s.expires_at as s_expires_at,
           s.revoked_at as s_revoked_at,
           u.*
         FROM user_sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?
           AND s.revoked_at IS NULL
           AND u.deleted_at IS NULL
         LIMIT 1`,
      )
      .get(tokenHash) as
      | (RawUserRow & {
          s_id: string;
          s_user_id: string;
          s_expires_at: string;
          s_revoked_at: string | null;
        })
      | undefined;

    if (!row) {
      return null;
    }

    return {
      session: {
        id: row.s_id,
        userId: row.s_user_id,
        expiresAt: row.s_expires_at,
        revokedAt: row.s_revoked_at,
      },
      user: toPublicUser(row),
    };
  }

  public revokeSessionById(sessionId: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
      .run(now, sessionId);
  }

  public revokeAllUserSessions(
    userId: string,
    exceptSessionId?: string,
  ): void {
    const now = new Date().toISOString();
    if (exceptSessionId) {
      this.db
        .prepare(
          'UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL',
        )
        .run(now, userId, exceptSessionId);
      return;
    }
    this.db
      .prepare(
        'UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
      )
      .run(now, userId);
  }

  public createPasswordResetToken(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): void {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, input.userId, input.tokenHash, input.expiresAt, now);
  }

  public consumePasswordResetToken(
    tokenHash: string,
    newPasswordHash: string,
  ): string | null {
    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const tokenRow = this.db
        .prepare(
          `SELECT id, user_id, expires_at, used_at
           FROM password_reset_tokens
           WHERE token_hash = ?
           LIMIT 1`,
        )
        .get(tokenHash) as
        | {
            id: string;
            user_id: string;
            expires_at: string;
            used_at: string | null;
          }
        | undefined;

      if (
        !tokenRow ||
        tokenRow.used_at !== null ||
        new Date(tokenRow.expires_at).getTime() <= Date.now()
      ) {
        this.db.exec('ROLLBACK;');
        return null;
      }

      this.db
        .prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?')
        .run(now, tokenRow.id);

      this.db
        .prepare(
          `UPDATE users
           SET password_hash = ?,
               failed_login_count = 0,
               locked_until = NULL,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(newPasswordHash, now, tokenRow.user_id);

      this.db
        .prepare(
          'UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
        )
        .run(now, tokenRow.user_id);

      this.db.exec('COMMIT;');
      return tokenRow.user_id;
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  public getUserWithPasswordById(
    actor: DbActorContext,
    targetUserId: string,
  ): AuthUserInternal | null {
    if (actor.userId !== targetUserId && actor.role !== 'admin') {
      throw new DatabaseAccessError(
        'DB_ACCESS_DENIED',
        'Database access denied for requested credential record',
        403,
      );
    }

    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .get(targetUserId) as unknown as RawUserRow | undefined;

    if (!row) {
      return null;
    }

    return {
      ...toPublicUser(row),
      passwordHash: row.password_hash,
    };
  }

  public updateOwnPassword(
    actor: DbActorContext,
    newPasswordHash: string,
    currentSessionId?: string,
  ): void {
    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
        .run(newPasswordHash, now, actor.userId);
      this.revokeAllUserSessions(actor.userId, currentSessionId);
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  /* Database-layer scoped queries requiring verified DbActorContext */
  public listUsersScoped(actor: DbActorContext): UserRecord[] {
    if (actor.role === 'admin') {
      const rows = this.db
        .prepare(
          'SELECT * FROM users WHERE deleted_at IS NULL ORDER BY created_at DESC',
        )
        .all() as unknown as RawUserRow[];
      return rows.map(toPublicUser);
    }

    if (actor.role === 'supervisor') {
      const rows = this.db
        .prepare(
          `SELECT * FROM users
           WHERE deleted_at IS NULL
             AND role_code IN ('counselor', 'student', 'parent')
           ORDER BY created_at DESC`,
        )
        .all() as unknown as RawUserRow[];
      return rows.map(toPublicUser);
    }

    throw new DatabaseAccessError(
      'DB_SCOPE_DENIED',
      'Database role restriction blocks listing users',
      403,
    );
  }

  public createUserScoped(
    actor: DbActorContext,
    input: {
      username: string;
      phone: string;
      passwordHash: string;
      firstName: string;
      lastName: string;
      role: SystemRole;
    },
  ): UserRecord {
    if (actor.role === 'admin') {
      // Admin may create any valid system role
    } else if (actor.role === 'supervisor') {
      if (!SUPERVISOR_MANAGEABLE_ROLES.includes(input.role)) {
        throw new DatabaseAccessError(
          'DB_PRIVILEGE_ESCALATION_BLOCKED',
          'Supervisor cannot create privileged roles',
          403,
        );
      }
    } else {
      throw new DatabaseAccessError(
        'DB_SCOPE_DENIED',
        'Role is not permitted to create accounts',
        403,
      );
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    try {
      this.db
        .prepare(
          `INSERT INTO users (
            id, username, phone, password_hash, first_name, last_name,
            role_code, status, failed_login_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)`,
        )
        .run(
          id,
          input.username.toLowerCase(),
          input.phone,
          input.passwordHash,
          input.firstName,
          input.lastName,
          input.role,
          now,
          now,
        );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('UNIQUE constraint failed')) {
        throw new DatabaseAccessError(
          'USER_CONFLICT',
          'Username or phone number already exists',
          409,
        );
      }
      throw error;
    }

    const created = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as unknown as RawUserRow;
    return toPublicUser(created);
  }

  public updateUserStatusScoped(
    actor: DbActorContext,
    targetUserId: string,
    nextStatus: AccountStatus,
  ): UserRecord {
    if (actor.userId === targetUserId) {
      throw new DatabaseAccessError(
        'SELF_STATUS_CHANGE_FORBIDDEN',
        'Users cannot suspend or lock their own active account',
        400,
      );
    }

    const target = this.db
      .prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .get(targetUserId) as unknown as RawUserRow | undefined;

    if (!target) {
      throw new DatabaseAccessError('USER_NOT_FOUND', 'Target user not found', 404);
    }

    if (actor.role === 'supervisor') {
      if (!SUPERVISOR_MANAGEABLE_ROLES.includes(target.role_code)) {
        throw new DatabaseAccessError(
          'DB_PRIVILEGE_ESCALATION_BLOCKED',
          'Supervisor cannot modify status of admin, supervisor, or finance accounts',
          403,
        );
      }
    } else if (actor.role !== 'admin') {
      throw new DatabaseAccessError(
        'DB_SCOPE_DENIED',
        'Role is not permitted to manage account statuses',
        403,
      );
    }

    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `UPDATE users
           SET status = ?,
               failed_login_count = CASE WHEN ? = 'active' THEN 0 ELSE failed_login_count END,
               locked_until = CASE WHEN ? = 'active' THEN NULL ELSE locked_until END,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(nextStatus, nextStatus, nextStatus, now, targetUserId);

      if (nextStatus !== 'active') {
        this.revokeAllUserSessions(targetUserId);
      }

      const updated = this.db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(targetUserId) as unknown as RawUserRow;

      this.db.exec('COMMIT;');
      return toPublicUser(updated);
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  public updateUserRoleScoped(
    actor: DbActorContext,
    targetUserId: string,
    nextRole: SystemRole,
  ): UserRecord {
    if (actor.role !== 'admin') {
      throw new DatabaseAccessError(
        'DB_PRIVILEGE_ESCALATION_BLOCKED',
        'Only administrators may modify user roles',
        403,
      );
    }
    if (actor.userId === targetUserId) {
      throw new DatabaseAccessError(
        'SELF_ROLE_CHANGE_FORBIDDEN',
        'Administrators cannot change their own role',
        400,
      );
    }

    const target = this.db
      .prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .get(targetUserId) as unknown as RawUserRow | undefined;

    if (!target) {
      throw new DatabaseAccessError('USER_NOT_FOUND', 'Target user not found', 404);
    }

    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare('UPDATE users SET role_code = ?, updated_at = ? WHERE id = ?')
        .run(nextRole, now, targetUserId);
      this.revokeAllUserSessions(targetUserId);

      const updated = this.db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(targetUserId) as unknown as RawUserRow;

      this.db.exec('COMMIT;');
      return toPublicUser(updated);
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  public insertAuditEvent(input: {
    actorUserId: string | null;
    action: string;
    targetEntity: string;
    targetRecordId?: string | null;
    correlationId: string;
    ipAddress?: string | null;
    metadata?: Record<string, unknown>;
  }): AuditLogRecord {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const sanitizedMetadata = redactMetadata(input.metadata ?? {});
    const metadataJson = JSON.stringify(sanitizedMetadata);

    this.db
      .prepare(
        `INSERT INTO audit_logs (
          id, actor_user_id, action, target_entity, target_record_id,
          correlation_id, ip_address, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.actorUserId,
        input.action,
        input.targetEntity,
        input.targetRecordId ?? null,
        input.correlationId,
        input.ipAddress ?? null,
        metadataJson,
        now,
      );

    return {
      id,
      actorUserId: input.actorUserId,
      action: input.action,
      targetEntity: input.targetEntity,
      targetRecordId: input.targetRecordId ?? null,
      correlationId: input.correlationId,
      ipAddress: input.ipAddress ?? null,
      metadata: sanitizedMetadata,
      createdAt: now,
    };
  }

  public listAuditEventsScoped(
    actor: DbActorContext,
    limit = 50,
  ): AuditLogRecord[] {
    if (actor.role !== 'admin') {
      throw new DatabaseAccessError(
        'DB_SCOPE_DENIED',
        'Only administrators may read audit logs',
        403,
      );
    }

    const safeLimit = Math.min(Math.max(1, limit), 100);
    const rows = this.db
      .prepare(
        'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?',
      )
      .all(safeLimit) as unknown as Array<{
      id: string;
      actor_user_id: string | null;
      action: string;
      target_entity: string;
      target_record_id: string | null;
      correlation_id: string;
      ip_address: string | null;
      metadata_json: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      actorUserId: row.actor_user_id,
      action: row.action,
      targetEntity: row.target_entity,
      targetRecordId: row.target_record_id,
      correlationId: row.correlation_id,
      ipAddress: row.ip_address,
      metadata: JSON.parse(row.metadata_json) as Record<string, unknown>,
      createdAt: row.created_at,
    }));
  }

  public updateUserIdentityScoped(
    actor: DbActorContext,
    targetUserId: string,
    input: {
      firstName: string;
      lastName: string;
      phone: string;
    },
  ): UserRecord {
    if (actor.role !== 'admin' && actor.role !== 'supervisor') {
      throw new DatabaseAccessError(
        'DB_SCOPE_DENIED',
        'Insufficient role to modify user profiles',
        403,
      );
    }

    const target = this.db
      .prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .get(targetUserId) as unknown as RawUserRow | undefined;

    if (!target) {
      throw new DatabaseAccessError('USER_NOT_FOUND', 'Target user not found', 404);
    }

    if (
      actor.role === 'supervisor' &&
      !SUPERVISOR_MANAGEABLE_ROLES.includes(target.role_code)
    ) {
      throw new DatabaseAccessError(
        'DB_PRIVILEGE_ESCALATION_BLOCKED',
        'Supervisors may only update counselor, student, or parent profiles',
        403,
      );
    }

    const phoneConflict = this.db
      .prepare('SELECT id FROM users WHERE phone = ? AND id <> ? LIMIT 1')
      .get(input.phone.trim(), targetUserId) as unknown as {id: string} | undefined;

    if (phoneConflict) {
      throw new DatabaseAccessError(
        'USER_CONFLICT',
        'Phone number is already registered to another user',
        409,
      );
    }

    const now = new Date().toISOString();
    this.db
      .prepare(
        'UPDATE users SET first_name = ?, last_name = ?, phone = ?, updated_at = ? WHERE id = ?',
      )
      .run(
        input.firstName.trim(),
        input.lastName.trim(),
        input.phone.trim(),
        now,
        targetUserId,
      );

    const updated = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(targetUserId) as unknown as RawUserRow;

    return toPublicUser(updated);
  }

  public listUsersForPgSync(): AuthUserInternal[] {
    const rows = this.db
      .prepare('SELECT * FROM users WHERE deleted_at IS NULL ORDER BY created_at ASC')
      .all() as unknown as RawUserRow[];

    return rows.map((row) => ({
      ...toPublicUser(row),
      passwordHash: row.password_hash,
    }));
  }

  public rollbackCreatedUser(userId: string): void {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  }

  public exportSnapshot(): {
    users: Array<Record<string, string | number | null>>;
    user_sessions: Array<Record<string, string | number | null>>;
    password_reset_tokens: Array<Record<string, string | number | null>>;
    audit_logs: Array<Record<string, string | number | null>>;
  } {
    this.db.exec('BEGIN;');
    try {
      const users = this.db
        .prepare('SELECT * FROM users ORDER BY created_at ASC, id ASC')
        .all() as unknown as Array<Record<string, string | number | null>>;
      const user_sessions = this.db
        .prepare('SELECT * FROM user_sessions ORDER BY created_at ASC, id ASC')
        .all() as unknown as Array<Record<string, string | number | null>>;
      const password_reset_tokens = this.db
        .prepare(
          'SELECT * FROM password_reset_tokens ORDER BY created_at ASC, id ASC',
        )
        .all() as unknown as Array<Record<string, string | number | null>>;
      const audit_logs = this.db
        .prepare('SELECT * FROM audit_logs ORDER BY created_at ASC, id ASC')
        .all() as unknown as Array<Record<string, string | number | null>>;
      this.db.exec('COMMIT;');
      return {
        users,
        user_sessions,
        password_reset_tokens,
        audit_logs,
      };
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  public restoreFromSnapshot(snapshot: {
    users: Array<Record<string, string | number | null>>;
    user_sessions: Array<Record<string, string | number | null>>;
    password_reset_tokens: Array<Record<string, string | number | null>>;
    audit_logs: Array<Record<string, string | number | null>>;
  }): void {
    const existingUsers = (
      this.db.prepare('SELECT COUNT(*) as cnt FROM users').get() as {cnt: number}
    ).cnt;
    const existingAudits = (
      this.db.prepare('SELECT COUNT(*) as cnt FROM audit_logs').get() as {
        cnt: number;
      }
    ).cnt;

    if (existingUsers > 0 || existingAudits > 0) {
      throw new DatabaseAccessError(
        'RESTORE_TARGET_NOT_CLEAN',
        'Backup restoration requires an empty clean AuthStore target.',
        409,
      );
    }

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const insertUser = this.db.prepare(`
        INSERT INTO users (
          id, username, phone, password_hash, first_name, last_name,
          role_code, status, failed_login_count, locked_until, last_login_at,
          created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of snapshot.users) {
        insertUser.run(
          row.id ?? null,
          row.username ?? null,
          row.phone ?? null,
          row.password_hash ?? null,
          row.first_name ?? null,
          row.last_name ?? null,
          row.role_code ?? null,
          row.status ?? 'active',
          row.failed_login_count ?? 0,
          row.locked_until ?? null,
          row.last_login_at ?? null,
          row.created_at ?? null,
          row.updated_at ?? null,
          row.deleted_at ?? null,
        );
      }

      const insertSession = this.db.prepare(`
        INSERT INTO user_sessions (
          id, user_id, token_hash, ip_address, user_agent, expires_at, revoked_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of snapshot.user_sessions) {
        insertSession.run(
          row.id ?? null,
          row.user_id ?? null,
          row.token_hash ?? null,
          row.ip_address ?? null,
          row.user_agent ?? null,
          row.expires_at ?? null,
          row.revoked_at ?? null,
          row.created_at ?? null,
        );
      }

      const insertReset = this.db.prepare(`
        INSERT INTO password_reset_tokens (
          id, user_id, token_hash, expires_at, used_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const row of snapshot.password_reset_tokens) {
        insertReset.run(
          row.id ?? null,
          row.user_id ?? null,
          row.token_hash ?? null,
          row.expires_at ?? null,
          row.used_at ?? null,
          row.created_at ?? null,
        );
      }

      const insertAudit = this.db.prepare(`
        INSERT INTO audit_logs (
          id, actor_user_id, action, target_entity, target_record_id,
          correlation_id, ip_address, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of snapshot.audit_logs) {
        insertAudit.run(
          row.id ?? null,
          row.actor_user_id ?? null,
          row.action ?? null,
          row.target_entity ?? null,
          row.target_record_id ?? null,
          row.correlation_id ?? null,
          row.ip_address ?? null,
          row.metadata_json ?? '{}',
          row.created_at ?? null,
        );
      }

      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  /* Exposed only for internal DB immutability verification in tests */
  public getRawConnectionForTest(): DatabaseSync {
    return this.db;
  }
}
