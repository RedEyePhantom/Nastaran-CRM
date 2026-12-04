import crypto from 'node:crypto';
import type {AuthStore} from './authStore.ts';
import type {PgDatabaseHandle, PgSessionClient} from './pgClient.ts';

export interface TableBackupSpec {
  readonly tableName: string;
  readonly columns: readonly string[];
  readonly jsonbColumns?: readonly string[];
  readonly conflictColumns?: readonly string[];
  readonly orderBy: string;
  readonly seededCatalog?: boolean;
}

const PG_BACKUP_TABLES: readonly TableBackupSpec[] = [
  {
    tableName: 'roles',
    columns: ['code', 'theme_key', 'created_at'],
    conflictColumns: ['code'],
    orderBy: 'code ASC',
  },
  {
    tableName: 'permissions',
    columns: ['code', 'module'],
    conflictColumns: ['code'],
    orderBy: 'code ASC',
  },
  {
    tableName: 'role_permissions',
    columns: ['role_code', 'permission_code'],
    conflictColumns: ['role_code', 'permission_code'],
    orderBy: 'role_code ASC, permission_code ASC',
  },
  {
    tableName: 'users',
    columns: [
      'id',
      'username',
      'phone',
      'password_hash',
      'first_name',
      'last_name',
      'role_code',
      'status',
      'failed_login_count',
      'locked_until',
      'last_login_at',
      'created_at',
      'updated_at',
      'deleted_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'user_sessions',
    columns: [
      'id',
      'user_id',
      'token_hash',
      'ip_address',
      'user_agent',
      'expires_at',
      'revoked_at',
      'created_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'password_reset_tokens',
    columns: ['id', 'user_id', 'token_hash', 'expires_at', 'used_at', 'created_at'],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'audit_logs',
    columns: [
      'id',
      'actor_user_id',
      'action',
      'target_entity',
      'target_record_id',
      'correlation_id',
      'ip_address',
      'metadata',
      'created_at',
    ],
    jsonbColumns: ['metadata'],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'profiles',
    columns: [
      'id',
      'user_id',
      'national_id',
      'avatar_path',
      'specialty_track',
      'max_capacity',
      'bio',
      'preferred_currency',
      'created_at',
      'updated_at',
      'deleted_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'academic_years',
    columns: ['id', 'code', 'start_date', 'end_date', 'is_active', 'created_at'],
    orderBy: 'created_at ASC, id ASC',
    seededCatalog: true,
  },
  {
    tableName: 'grade_levels',
    columns: ['id', 'code', 'track', 'sort_order'],
    orderBy: 'sort_order ASC, id ASC',
    seededCatalog: true,
  },
  {
    tableName: 'subjects',
    columns: ['id', 'code', 'track', 'is_specialized', 'is_active'],
    orderBy: 'code ASC, id ASC',
    seededCatalog: true,
  },
  {
    tableName: 'organization_settings',
    columns: [
      'id',
      'brand_name',
      'active_academic_year_id',
      'default_currency',
      'session_ttl_minutes',
      'backup_retention_days',
      'updated_at',
    ],
    orderBy: 'id ASC',
    seededCatalog: true,
  },
  {
    tableName: 'students',
    columns: [
      'id',
      'user_id',
      'student_code',
      'academic_year_id',
      'grade_level_id',
      'school_name',
      'target_major',
      'enrollment_status',
      'daily_study_goal_minutes',
      'enrollment_date',
      'created_at',
      'updated_at',
      'deleted_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'guardians',
    columns: [
      'id',
      'user_id',
      'occupation',
      'emergency_phone',
      'created_at',
      'updated_at',
      'deleted_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'student_guardians',
    columns: [
      'student_id',
      'guardian_id',
      'relationship_type',
      'is_primary_contact',
      'can_view_finance',
      'created_at',
    ],
    orderBy: 'created_at ASC, student_id ASC, guardian_id ASC',
  },
  {
    tableName: 'counselor_assignments',
    columns: [
      'id',
      'student_id',
      'counselor_user_id',
      'assigned_by_user_id',
      'assigned_at',
      'unassigned_at',
      'is_active',
      'notes',
    ],
    orderBy: 'assigned_at ASC, id ASC',
  },
  {
    tableName: 'study_plans',
    columns: [
      'id',
      'student_id',
      'counselor_user_id',
      'title',
      'week_start_date',
      'week_end_date',
      'revision_number',
      'status',
      'counselor_notes',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'study_plan_items',
    columns: [
      'id',
      'study_plan_id',
      'subject_id',
      'scheduled_date',
      'topic',
      'planned_minutes',
      'planned_test_count',
      'priority',
      'sort_order',
    ],
    orderBy: 'scheduled_date ASC, sort_order ASC, id ASC',
  },
  {
    tableName: 'study_logs',
    columns: [
      'id',
      'student_id',
      'study_plan_item_id',
      'subject_id',
      'study_date',
      'actual_minutes',
      'completed_test_count',
      'completion_percentage',
      'quality_score',
      'student_note',
      'counselor_feedback',
      'reviewed_by_user_id',
      'reviewed_at',
      'created_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'exams',
    columns: [
      'id',
      'academic_year_id',
      'grade_level_id',
      'title',
      'exam_provider',
      'exam_date',
      'max_t_score',
      'created_by_user_id',
      'created_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'exam_scores',
    columns: [
      'id',
      'exam_id',
      'student_id',
      'subject_id',
      'correct_count',
      'wrong_count',
      'blank_count',
      'percentage',
      't_score',
      'cohort_rank',
      'national_rank',
      'is_weak_subject',
      'counselor_analysis',
      'recorded_by_user_id',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'interactions',
    columns: [
      'id',
      'student_id',
      'counselor_user_id',
      'guardian_id',
      'channel',
      'occurred_at',
      'duration_minutes',
      'summary',
      'private_notes',
      'follow_up_date',
      'reminder_at',
      'reminder_dispatched_at',
      'follow_up_status',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'tuition_contracts',
    columns: [
      'id',
      'contract_number',
      'student_id',
      'academic_year_id',
      'total_amount',
      'discount_amount',
      'currency_code',
      'signed_date',
      'status',
      'created_by_user_id',
      'created_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'invoices',
    columns: [
      'id',
      'invoice_number',
      'contract_id',
      'student_id',
      'total_due',
      'currency_code',
      'issued_date',
      'due_date',
      'status',
      'created_by_user_id',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'payments',
    columns: [
      'id',
      'invoice_id',
      'amount_paid',
      'currency_code',
      'payment_method',
      'tracking_code',
      'status',
      'paid_at',
      'recorded_by_user_id',
      'notes',
      'created_at',
    ],
    orderBy: 'created_at ASC, id ASC',
  },
  {
    tableName: 'notifications',
    columns: [
      'id',
      'recipient_user_id',
      'category',
      'title_key',
      'message_payload',
      'action_url',
      'is_read',
      'read_at',
      'created_at',
    ],
    jsonbColumns: ['message_payload'],
    orderBy: 'created_at ASC, id ASC',
  },
];

export type AuthStoreSnapshot = ReturnType<AuthStore['exportSnapshot']>;

export interface DatabaseBackupBundle {
  backupVersion: 1;
  createdAt: string;
  checksumSha256: string;
  rowCounts: {
    authStore: Record<string, number>;
    postgres: Record<string, number>;
  };
  payload: {
    authStore: AuthStoreSnapshot;
    postgres: Record<string, Array<Record<string, unknown>>>;
  };
}

export interface DatabaseConsistencyReport {
  ok: boolean;
  checks: Array<{
    name: string;
    passed: boolean;
    detail: string;
  }>;
}

function serializePgValue(value: unknown, isJsonb: boolean): unknown {
  if (value === undefined || value === null) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (isJsonb) {
    return typeof value === 'string' ? JSON.parse(value) : value;
  }
  return value;
}

function computeBundleChecksum(payload: DatabaseBackupBundle['payload']): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload), 'utf8')
    .digest('hex');
}

export async function createFullDatabaseBackup(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
): Promise<DatabaseBackupBundle> {
  const authSnapshot = authStore.exportSnapshot();
  const postgresTables: Record<string, Array<Record<string, unknown>>> = {};

  await pgDb.transaction(async (tx) => {
    for (const spec of PG_BACKUP_TABLES) {
      const colList = spec.columns.join(', ');
      const res = await tx.query<Record<string, unknown>>(
        `SELECT ${colList} FROM ${spec.tableName} ORDER BY ${spec.orderBy}`,
      );
      const jsonbSet = new Set(spec.jsonbColumns ?? []);
      postgresTables[spec.tableName] = res.rows.map((row) => {
        const normalized: Record<string, unknown> = {};
        for (const col of spec.columns) {
          normalized[col] = serializePgValue(row[col], jsonbSet.has(col));
        }
        return normalized;
      });
    }
  });

  const payload: DatabaseBackupBundle['payload'] = {
    authStore: authSnapshot,
    postgres: postgresTables,
  };

  const authCounts: Record<string, number> = {
    users: authSnapshot.users.length,
    user_sessions: authSnapshot.user_sessions.length,
    password_reset_tokens: authSnapshot.password_reset_tokens.length,
    audit_logs: authSnapshot.audit_logs.length,
  };

  const pgCounts: Record<string, number> = {};
  for (const spec of PG_BACKUP_TABLES) {
    pgCounts[spec.tableName] = postgresTables[spec.tableName].length;
  }

  return {
    backupVersion: 1,
    createdAt: new Date().toISOString(),
    checksumSha256: computeBundleChecksum(payload),
    rowCounts: {
      authStore: authCounts,
      postgres: pgCounts,
    },
    payload,
  };
}

export function verifyBackupIntegrity(bundle: DatabaseBackupBundle): {
  valid: boolean;
  reason?: string;
} {
  if (!bundle || bundle.backupVersion !== 1 || !bundle.payload) {
    return {valid: false, reason: 'Unsupported or malformed backup bundle'};
  }
  if (!bundle.payload.authStore || !bundle.payload.postgres) {
    return {valid: false, reason: 'Missing authStore or postgres payload'};
  }
  const actualChecksum = computeBundleChecksum(bundle.payload);
  if (
    typeof bundle.checksumSha256 !== 'string' ||
    bundle.checksumSha256.length !== actualChecksum.length ||
    !crypto.timingSafeEqual(
      Buffer.from(bundle.checksumSha256, 'utf8'),
      Buffer.from(actualChecksum, 'utf8'),
    )
  ) {
    return {valid: false, reason: 'Backup SHA-256 integrity checksum mismatch'};
  }

  for (const spec of PG_BACKUP_TABLES) {
    if (!Array.isArray(bundle.payload.postgres[spec.tableName])) {
      return {
        valid: false,
        reason: `Missing backup table snapshot: ${spec.tableName}`,
      };
    }
  }

  return {valid: true};
}

async function assertCleanPgRestoreTarget(tx: PgSessionClient): Promise<void> {
  const usersCount = await tx.query<{cnt: string | number}>(
    'SELECT COUNT(*) AS cnt FROM users',
  );
  const studentsCount = await tx.query<{cnt: string | number}>(
    'SELECT COUNT(*) AS cnt FROM students',
  );
  const auditsCount = await tx.query<{cnt: string | number}>(
    'SELECT COUNT(*) AS cnt FROM audit_logs',
  );
  if (
    Number(usersCount.rows[0]?.cnt ?? 0) > 0 ||
    Number(studentsCount.rows[0]?.cnt ?? 0) > 0 ||
    Number(auditsCount.rows[0]?.cnt ?? 0) > 0
  ) {
    throw new Error(
      'PostgreSQL backup restoration requires a clean migrated target database',
    );
  }
}

export async function restoreFullDatabaseBackup(
  bundle: DatabaseBackupBundle,
  targetAuthStore: AuthStore,
  targetPgDb: PgDatabaseHandle,
): Promise<{
  restoredAuthRows: number;
  restoredPgRows: number;
}> {
  const integrity = verifyBackupIntegrity(bundle);
  if (!integrity.valid) {
    throw new Error(integrity.reason || 'Backup verification failed');
  }

  let restoredPgRows = 0;

  await targetPgDb.transaction(async (tx) => {
    await assertCleanPgRestoreTarget(tx);

    // Clear pre-seeded catalog tables on an empty target so restored rows keep original UUIDs.
    await tx.exec(`
      DELETE FROM organization_settings;
      DELETE FROM subjects;
      DELETE FROM grade_levels;
      DELETE FROM academic_years;
    `);

    for (const spec of PG_BACKUP_TABLES) {
      const rows = bundle.payload.postgres[spec.tableName] ?? [];
      if (rows.length === 0) {
        continue;
      }

      const jsonbSet = new Set(spec.jsonbColumns ?? []);
      const placeholders = spec.columns
        .map((col, idx) => (jsonbSet.has(col) ? `$${idx + 1}::jsonb` : `$${idx + 1}`))
        .join(', ');
      const colList = spec.columns.join(', ');
      const conflictClause = spec.conflictColumns
        ? ` ON CONFLICT (${spec.conflictColumns.join(', ')}) DO NOTHING`
        : '';

      const sql = `INSERT INTO ${spec.tableName} (${colList}) VALUES (${placeholders})${conflictClause}`;

      for (const row of rows) {
        const params = spec.columns.map((col) => {
          const val = row[col];
          if (val === undefined || val === null) {
            return null;
          }
          if (jsonbSet.has(col)) {
            return typeof val === 'string' ? val : JSON.stringify(val);
          }
          return val;
        });
        await tx.query(sql, params);
        restoredPgRows += 1;
      }
    }
  });

  // Restore SQLite AuthStore after PostgreSQL succeeds
  targetAuthStore.restoreFromSnapshot(bundle.payload.authStore);
  const restoredAuthRows =
    bundle.payload.authStore.users.length +
    bundle.payload.authStore.user_sessions.length +
    bundle.payload.authStore.password_reset_tokens.length +
    bundle.payload.authStore.audit_logs.length;

  return {
    restoredAuthRows,
    restoredPgRows,
  };
}

export async function runDatabaseConsistencyChecks(
  authStore: AuthStore,
  pgDb: PgDatabaseHandle,
): Promise<DatabaseConsistencyReport> {
  const checks: DatabaseConsistencyReport['checks'] = [];

  // 1. SQLite AuthStore triggers exist
  const sqliteConn = authStore.getRawConnectionForTest();
  const sqliteTriggers = sqliteConn
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'trigger' AND name IN ('trg_audit_logs_no_update', 'trg_audit_logs_no_delete')`,
    )
    .all() as Array<{name: string}>;
  checks.push({
    name: 'sqlite_audit_immutability_triggers',
    passed: sqliteTriggers.length === 2,
    detail: `Found ${sqliteTriggers.length}/2 SQLite audit append-only triggers`,
  });

  // 2. Single active counselor per student invariant
  const multiCounselor = await pgDb.query<{cnt: string | number}>(`
    SELECT COUNT(*) AS cnt FROM (
      SELECT student_id FROM counselor_assignments
      WHERE is_active = TRUE
      GROUP BY student_id
      HAVING COUNT(*) > 1
    ) dup
  `);
  checks.push({
    name: 'single_active_counselor_per_student',
    passed: Number(multiCounselor.rows[0]?.cnt ?? 0) === 0,
    detail: `Students with multiple active counselors: ${Number(multiCounselor.rows[0]?.cnt ?? 0)}`,
  });

  // 3. No over-paid invoices (confirmed payments sum <= total_due)
  const overpaidInvoices = await pgDb.query<{cnt: string | number}>(`
    SELECT COUNT(*) AS cnt FROM (
      SELECT i.id
      FROM invoices i
      LEFT JOIN payments p ON p.invoice_id = i.id AND p.status = 'confirmed'
      GROUP BY i.id, i.total_due
      HAVING COALESCE(SUM(p.amount_paid), 0) > i.total_due
    ) inv
  `);
  checks.push({
    name: 'no_overpaid_invoices',
    passed: Number(overpaidInvoices.rows[0]?.cnt ?? 0) === 0,
    detail: `Overpaid invoices count: ${Number(overpaidInvoices.rows[0]?.cnt ?? 0)}`,
  });

  // 4. Paid status matches net confirmed payments
  const statusMismatch = await pgDb.query<{cnt: string | number}>(`
    SELECT COUNT(*) AS cnt FROM (
      SELECT i.id, i.status, i.total_due, COALESCE(SUM(p.amount_paid), 0) AS paid_sum
      FROM invoices i
      LEFT JOIN payments p ON p.invoice_id = i.id AND p.status = 'confirmed'
      GROUP BY i.id, i.status, i.total_due
      HAVING (i.status = 'paid' AND COALESCE(SUM(p.amount_paid), 0) < i.total_due)
          OR (i.status IN ('unpaid', 'partial') AND COALESCE(SUM(p.amount_paid), 0) >= i.total_due)
    ) mis
  `);
  checks.push({
    name: 'invoice_status_matches_ledger',
    passed: Number(statusMismatch.rows[0]?.cnt ?? 0) === 0,
    detail: `Invoice/payment status mismatches: ${Number(statusMismatch.rows[0]?.cnt ?? 0)}`,
  });

  // 5. Financial no-delete and audit append-only triggers present in PostgreSQL
  const pgTriggers = await pgDb.query<{tgname: string}>(`
    SELECT tgname FROM pg_trigger
    WHERE NOT tgisinternal
      AND tgname IN ('trg_audit_logs_no_update', 'trg_invoices_no_delete', 'trg_payments_no_delete')
  `);
  checks.push({
    name: 'pg_immutability_triggers',
    passed: pgTriggers.rows.length === 3,
    detail: `Found ${pgTriggers.rows.length}/3 PostgreSQL immutability triggers`,
  });

  // 6. Row-Level Security enabled on all 18 RLS-governed tables
  const rlsTables = await pgDb.query<{cnt: string | number}>(`
    SELECT COUNT(*) AS cnt
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relrowsecurity = TRUE
  `);
  checks.push({
    name: 'pg_rls_enabled_all_sensitive_tables',
    passed: Number(rlsTables.rows[0]?.cnt ?? 0) >= 18,
    detail: `RLS-enabled domain tables: ${Number(rlsTables.rows[0]?.cnt ?? 0)}`,
  });

  // 7. AuthStore user parity with PostgreSQL users mirror
  const sqliteUserCount = (
    sqliteConn
      .prepare('SELECT COUNT(*) as cnt FROM users WHERE deleted_at IS NULL')
      .get() as {cnt: number}
  ).cnt;
  const pgUserCount = await pgDb.query<{cnt: string | number}>(
    'SELECT COUNT(*) AS cnt FROM users WHERE deleted_at IS NULL',
  );
  checks.push({
    name: 'auth_pg_user_parity',
    passed: sqliteUserCount === Number(pgUserCount.rows[0]?.cnt ?? -1),
    detail: `SQLite active users=${sqliteUserCount}, PostgreSQL users=${Number(pgUserCount.rows[0]?.cnt ?? 0)}`,
  });

  return {
    ok: checks.every((c) => c.passed),
    checks,
  };
}
