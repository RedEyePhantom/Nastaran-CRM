import crypto from 'node:crypto';
import {z} from 'zod';
import type {AuthStore} from '../../db/authStore.ts';
import {
  withActorTransaction,
  type PgDatabaseHandle,
  type PgSessionClient,
} from '../../db/pgClient.ts';
import {redactMetadata} from '../../utils/crypto.ts';
import {syncAuthUsersToPg} from '../admin/adminService.ts';
import {DomainServiceError, type ServiceActor} from '../core/coreDataService.ts';
import {strictIsoDateSchema as isoDateSchema} from '../core/validationSchemas.ts';

const uuidSchema = z.string().uuid();

const createInteractionSchema = z
  .object({
    studentId: uuidSchema,
    guardianId: uuidSchema.nullable().optional(),
    channel: z.enum([
      'phone_call',
      'in_person',
      'online_video',
      'parent_meeting',
    ]),
    occurredAt: z.string().trim().min(10).max(64),
    durationMinutes: z.number().int().min(0).max(360),
    summary: z.string().trim().min(2).max(4000),
    privateNotes: z.string().trim().max(4000).nullable().optional(),
    followUpDate: isoDateSchema.nullable().optional(),
    reminderAt: z.string().trim().min(10).max(64).nullable().optional(),
    followUpStatus: z
      .enum(['none', 'pending', 'completed', 'cancelled'])
      .default('none'),
  })
  .strict();

const updateFollowUpSchema = z
  .object({
    followUpStatus: z.enum(['none', 'pending', 'completed', 'cancelled']),
    followUpDate: isoDateSchema.nullable().optional(),
    reminderAt: z.string().trim().min(10).max(64).nullable().optional(),
  })
  .strict();

const dispatchNotificationSchema = z
  .object({
    recipientUserId: uuidSchema,
    category: z.enum([
      'follow_up',
      'study_plan',
      'payment_due',
      'announcement',
      'exam',
    ]),
    titleKey: z.string().trim().min(2).max(120),
    messagePayload: z.record(z.string(), z.unknown()).default({}),
    actionUrl: z
      .string()
      .trim()
      .regex(/^\/[a-zA-Z0-9/_-]*$/)
      .max(255)
      .nullable()
      .optional(),
  })
  .strict();

function parseOrThrow<T>(
  parser: {
    safeParse: (
      input: unknown,
    ) => {success: true; data: T} | {success: false; error: {issues: {message: string}[]}};
  },
  input: unknown,
): T {
  const parsed = parser.safeParse(input);
  if (!parsed.success) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid input',
      400,
    );
  }
  return parsed.data;
}

function normalizeTimestampInput(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      'Invalid timestamp format',
      400,
    );
  }
  return parsed.toISOString();
}

function assertCounselingRole(actor: ServiceActor): void {
  if (actor.role === 'finance' || actor.role === 'student') {
    throw new DomainServiceError(
      'FORBIDDEN_COUNSELING_ACCESS',
      'Role cannot access counseling records',
      403,
    );
  }
}

async function emitCounselingAudit(
  tx: PgSessionClient,
  actor: ServiceActor,
  action: string,
  targetEntity: string,
  targetRecordId: string | null,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const correlationId = actor.correlationId ?? crypto.randomUUID();
  const safeMetadata = JSON.stringify(redactMetadata(metadata));

  await tx.query(
    `INSERT INTO audit_logs (
      actor_user_id, action, target_entity, target_record_id, correlation_id, ip_address, metadata
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      actor.userId,
      action,
      targetEntity,
      targetRecordId,
      correlationId,
      actor.ipAddress ?? null,
      safeMetadata,
    ],
  );
}

async function resolveCounselingStudents(
  tx: PgSessionClient,
  actor: ServiceActor,
  requestedStudentId?: string,
): Promise<string[]> {
  if (requestedStudentId) {
    parseOrThrow(uuidSchema, requestedStudentId);
  }

  if (actor.role === 'counselor') {
    if (requestedStudentId) {
      const check = await tx.query<{id: string}>(
        `SELECT s.id
         FROM students s
         INNER JOIN counselor_assignments ca ON ca.student_id = s.id
         WHERE s.id = $1 AND s.deleted_at IS NULL
           AND ca.counselor_user_id = $2 AND ca.is_active = TRUE
         LIMIT 1`,
        [requestedStudentId, actor.userId],
      );
      if (check.rows.length === 0) {
        throw new DomainServiceError(
          'COUNSELOR_NOT_ASSIGNED',
          'Counselor is not actively assigned to this student',
          403,
        );
      }
      return [requestedStudentId];
    }

    const res = await tx.query<{id: string}>(
      `SELECT s.id
       FROM students s
       INNER JOIN counselor_assignments ca ON ca.student_id = s.id
       WHERE s.deleted_at IS NULL AND ca.counselor_user_id = $1 AND ca.is_active = TRUE
       ORDER BY s.student_code ASC`,
      [actor.userId],
    );
    return res.rows.map((r) => r.id);
  }

  if (actor.role === 'parent') {
    if (requestedStudentId) {
      const check = await tx.query<{id: string}>(
        `SELECT s.id
         FROM students s
         INNER JOIN student_guardians sg ON sg.student_id = s.id
         INNER JOIN guardians g ON g.id = sg.guardian_id
         WHERE s.id = $1 AND s.deleted_at IS NULL
           AND g.user_id = $2 AND g.deleted_at IS NULL
         LIMIT 1`,
        [requestedStudentId, actor.userId],
      );
      if (check.rows.length === 0) {
        throw new DomainServiceError(
          'GUARDIAN_LINK_REQUIRED',
          'Guardian is not linked to this student',
          403,
        );
      }
      return [requestedStudentId];
    }

    const res = await tx.query<{id: string}>(
      `SELECT s.id
       FROM students s
       INNER JOIN student_guardians sg ON sg.student_id = s.id
       INNER JOIN guardians g ON g.id = sg.guardian_id
       WHERE s.deleted_at IS NULL AND g.user_id = $1 AND g.deleted_at IS NULL
       ORDER BY s.student_code ASC`,
      [actor.userId],
    );
    return res.rows.map((r) => r.id);
  }

  // admin or supervisor
  if (requestedStudentId) {
    const check = await tx.query<{id: string}>(
      'SELECT id FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
      [requestedStudentId],
    );
    if (check.rows.length === 0) {
      throw new DomainServiceError('STUDENT_NOT_FOUND', 'Student not found', 404);
    }
    return [requestedStudentId];
  }

  const res = await tx.query<{id: string}>(
    'SELECT id FROM students WHERE deleted_at IS NULL ORDER BY student_code ASC',
  );
  return res.rows.map((r) => r.id);
}

async function loadLinkedGuardiansForStudents(
  pgDb: PgDatabaseHandle,
  studentIds: string[],
): Promise<
  Array<{
    student_id: string;
    guardian_id: string;
    guardian_user_id: string;
    relationship_type: string;
  }>
> {
  if (studentIds.length === 0) {
    return [];
  }
  return withActorTransaction(
    pgDb,
    {systemContext: 'auth', role: 'admin', enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const res = await tx.query<{
        student_id: string;
        guardian_id: string;
        guardian_user_id: string;
        relationship_type: string;
      }>(
        `SELECT sg.student_id, g.id AS guardian_id, g.user_id AS guardian_user_id, sg.relationship_type
         FROM student_guardians sg
         INNER JOIN guardians g ON g.id = sg.guardian_id
         WHERE sg.student_id = ANY($1::uuid[]) AND g.deleted_at IS NULL`,
        [studentIds],
      );
      return res.rows;
    },
  );
}

async function resolveGuardianUserForStudent(
  pgDb: PgDatabaseHandle,
  studentId: string,
  guardianId: string,
): Promise<string | null> {
  return withActorTransaction(
    pgDb,
    {systemContext: 'auth', role: 'admin', enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const res = await tx.query<{user_id: string}>(
        `SELECT g.user_id
         FROM student_guardians sg
         INNER JOIN guardians g ON g.id = sg.guardian_id
         WHERE sg.student_id = $1 AND sg.guardian_id = $2 AND g.deleted_at IS NULL
         LIMIT 1`,
        [studentId, guardianId],
      );
      return res.rows[0]?.user_id ?? null;
    },
  );
}

async function isCounselorAuthorizedRecipient(
  pgDb: PgDatabaseHandle,
  counselorUserId: string,
  recipientUserId: string,
): Promise<boolean> {
  return withActorTransaction(
    pgDb,
    {systemContext: 'auth', role: 'admin', enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const res = await tx.query<{ok: number}>(
        `SELECT 1 AS ok
         FROM counselor_assignments ca
         INNER JOIN students s ON s.id = ca.student_id
         LEFT JOIN student_guardians sg ON sg.student_id = s.id
         LEFT JOIN guardians g ON g.id = sg.guardian_id
         WHERE ca.counselor_user_id = $1
           AND ca.is_active = TRUE
           AND s.deleted_at IS NULL
           AND (s.user_id = $2 OR g.user_id = $2)
         LIMIT 1`,
        [counselorUserId, recipientUserId],
      );
      return res.rows.length > 0;
    },
  );
}

export async function getCounselingWorkspace(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  filters: {
    studentId?: string;
    channel?: string;
    followUpStatus?: string;
  } = {},
) {
  assertCounselingRole(actor);

  if (
    filters.channel &&
    !['phone_call', 'in_person', 'online_video', 'parent_meeting'].includes(
      filters.channel,
    )
  ) {
    throw new DomainServiceError('VALIDATION_ERROR', 'Invalid channel filter', 400);
  }

  if (
    filters.followUpStatus &&
    !['none', 'pending', 'completed', 'cancelled'].includes(filters.followUpStatus)
  ) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      'Invalid follow-up status filter',
      400,
    );
  }

  await syncAuthUsersToPg(authStore, pgDb);
  const authUsers = authStore.listUsersForPgSync();
  const userById = new Map(authUsers.map((u) => [u.id, u]));

  const scopedData = await withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const studentIds = await resolveCounselingStudents(
        tx,
        actor,
        filters.studentId,
      );

      const studentsRes =
        studentIds.length === 0
          ? {rows: []}
          : await tx.query<{
              id: string;
              user_id: string;
              student_code: string;
              grade_level_code: string;
            }>(
              `SELECT s.id, s.user_id, s.student_code, gl.code AS grade_level_code
               FROM students s
               INNER JOIN grade_levels gl ON gl.id = s.grade_level_id
               WHERE s.id = ANY($1::uuid[]) AND s.deleted_at IS NULL
               ORDER BY s.student_code ASC`,
              [studentIds],
            );

      if (studentIds.length === 0) {
        return {
          studentIds,
          studentRows: studentsRes.rows,
          interactionRows: [],
        };
      }

      const params: unknown[] = [studentIds];
      const conditions = ['i.student_id = ANY($1::uuid[])'];
      if (filters.channel) {
        params.push(filters.channel);
        conditions.push(`i.channel = $${params.length}`);
      }
      if (filters.followUpStatus) {
        params.push(filters.followUpStatus);
        conditions.push(`i.follow_up_status = $${params.length}`);
      }

      const interactionsRes = await tx.query<{
        id: string;
        student_id: string;
        student_user_id: string;
        student_code: string;
        counselor_user_id: string;
        guardian_id: string | null;
        channel: string;
        occurred_at: string;
        duration_minutes: number;
        summary: string;
        private_notes: string | null;
        follow_up_date: string | null;
        reminder_at: string | null;
        follow_up_status: string;
        created_at: string;
      }>(
        `SELECT
           i.id,
           i.student_id,
           s.user_id AS student_user_id,
           s.student_code,
           i.counselor_user_id,
           i.guardian_id,
           i.channel,
           i.occurred_at::text,
           i.duration_minutes,
           i.summary,
           i.private_notes,
           i.follow_up_date::text,
           i.reminder_at::text,
           i.follow_up_status,
           i.created_at::text
         FROM interactions i
         INNER JOIN students s ON s.id = i.student_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY i.occurred_at DESC, i.created_at DESC`,
        params,
      );

      return {
        studentIds,
        studentRows: studentsRes.rows,
        interactionRows: interactionsRes.rows,
      };
    },
  );

  // Load linked guardians sequentially outside actor tx to avoid nested PGlite transactions
  const guardianRows = await loadLinkedGuardiansForStudents(
    pgDb,
    scopedData.studentIds,
  );

  const guardiansByStudent = new Map<
    string,
    Array<{
      guardianId: string;
      guardianUserId: string;
      fullName: string;
      relationshipType: string;
    }>
  >();
  const guardianNameById = new Map<string, string>();

  for (const row of guardianRows) {
    const gUser = userById.get(row.guardian_user_id);
    const fullName = gUser
      ? `${gUser.firstName} ${gUser.lastName}`
      : row.guardian_user_id;
    guardianNameById.set(row.guardian_id, fullName);
    const list = guardiansByStudent.get(row.student_id) ?? [];
    list.push({
      guardianId: row.guardian_id,
      guardianUserId: row.guardian_user_id,
      fullName,
      relationshipType: row.relationship_type,
    });
    guardiansByStudent.set(row.student_id, list);
  }

  const students = scopedData.studentRows.map((s) => {
    const u = userById.get(s.user_id);
    return {
      id: s.id,
      userId: s.user_id,
      studentCode: s.student_code,
      firstName: u?.firstName ?? s.student_code,
      lastName: u?.lastName ?? '',
      gradeLevelCode: s.grade_level_code,
      guardians: guardiansByStudent.get(s.id) ?? [],
    };
  });

  const todayIso = new Date().toISOString().slice(0, 10);

  const interactions = scopedData.interactionRows.map((r) => {
    const sUser = userById.get(r.student_user_id);
    const cUser = userById.get(r.counselor_user_id);
    const canSeePrivateNotes =
      actor.role === 'admin' ||
      actor.role === 'supervisor' ||
      (actor.role === 'counselor' && r.counselor_user_id === actor.userId);
    const isOverdue =
      r.follow_up_status === 'pending' &&
      r.follow_up_date !== null &&
      r.follow_up_date < todayIso;

    return {
      id: r.id,
      studentId: r.student_id,
      studentCode: r.student_code,
      studentName: sUser
        ? `${sUser.firstName} ${sUser.lastName}`
        : r.student_code,
      counselorUserId: r.counselor_user_id,
      counselorName: cUser
        ? `${cUser.firstName} ${cUser.lastName}`
        : '',
      guardianId: r.guardian_id,
      guardianName: r.guardian_id
        ? (guardianNameById.get(r.guardian_id) ?? null)
        : null,
      channel: r.channel as
        | 'phone_call'
        | 'in_person'
        | 'online_video'
        | 'parent_meeting',
      occurredAt: r.occurred_at,
      durationMinutes: r.duration_minutes,
      summary: r.summary,
      privateNotes: canSeePrivateNotes ? r.private_notes : null,
      followUpDate: r.follow_up_date,
      reminderAt: r.reminder_at,
      followUpStatus: r.follow_up_status as
        | 'none'
        | 'pending'
        | 'completed'
        | 'cancelled',
      isOverdue,
      createdAt: r.created_at,
    };
  });

  const summary = {
    totalInteractions: interactions.length,
    callsCount: interactions.filter((i) => i.channel === 'phone_call').length,
    sessionsCount: interactions.filter(
      (i) => i.channel === 'in_person' || i.channel === 'online_video',
    ).length,
    parentMeetingsCount: interactions.filter(
      (i) => i.channel === 'parent_meeting',
    ).length,
    pendingFollowUps: interactions.filter(
      (i) => i.followUpStatus === 'pending',
    ).length,
    overdueFollowUps: interactions.filter((i) => i.isOverdue).length,
  };

  return {
    students,
    interactions,
    summary,
    canWrite: actor.role !== 'parent',
  };
}

export async function createInteractionWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (
    actor.role !== 'admin' &&
    actor.role !== 'supervisor' &&
    actor.role !== 'counselor'
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_INTERACTION_WRITE',
      'Only counselors, supervisors, or admins may log interactions',
      403,
    );
  }

  const input = parseOrThrow(createInteractionSchema, rawInput);
  const occurredAtIso = normalizeTimestampInput(input.occurredAt);
  const reminderAtIso = input.reminderAt
    ? normalizeTimestampInput(input.reminderAt)
    : null;

  await syncAuthUsersToPg(authStore, pgDb);

  const guardianUserId = input.guardianId
    ? await resolveGuardianUserForStudent(pgDb, input.studentId, input.guardianId)
    : null;

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const studentRes = await tx.query<{id: string; user_id: string}>(
        'SELECT id, user_id FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
        [input.studentId],
      );
      if (studentRes.rows.length === 0) {
        if (actor.role === 'counselor') {
          throw new DomainServiceError(
            'COUNSELOR_NOT_ASSIGNED',
            'Counselor is not actively assigned to this student',
            403,
          );
        }
        throw new DomainServiceError('STUDENT_NOT_FOUND', 'Student not found', 404);
      }

      if (actor.role === 'counselor') {
        await resolveCounselingStudents(tx, actor, input.studentId);
      }

      if (input.guardianId && !guardianUserId) {
        throw new DomainServiceError(
          'INVALID_GUARDIAN_LINK',
          'Guardian is not linked to this student',
          400,
        );
      }

      const inserted = await tx.query<{
        id: string;
        student_id: string;
        channel: string;
        follow_up_status: string;
      }>(
        `INSERT INTO interactions (
          student_id, counselor_user_id, guardian_id, channel, occurred_at,
          duration_minutes, summary, private_notes, follow_up_date, reminder_at, follow_up_status
        ) VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8, $9::date, $10::timestamptz, $11)
        RETURNING id, student_id, channel, follow_up_status`,
        [
          input.studentId,
          actor.userId,
          input.guardianId ?? null,
          input.channel,
          occurredAtIso,
          input.durationMinutes,
          input.summary,
          input.privateNotes ?? null,
          input.followUpDate ?? null,
          reminderAtIso,
          input.followUpStatus,
        ],
      );

      const interaction = inserted.rows[0];
      await emitCounselingAudit(
        tx,
        actor,
        'interaction.logged',
        'interactions',
        interaction.id,
        {
          studentId: input.studentId,
          channel: input.channel,
          followUpStatus: input.followUpStatus,
        },
      );

      if (input.followUpStatus === 'pending' || input.channel === 'parent_meeting') {
        const targetUserId = guardianUserId ?? studentRes.rows[0].user_id;
        await tx.query(
          `INSERT INTO notifications (
            id, recipient_user_id, category, title_key, message_payload, action_url
          ) VALUES ($1, $2, 'follow_up', $3, $4::jsonb, '/counseling')`,
          [
            crypto.randomUUID(),
            targetUserId,
            input.channel === 'parent_meeting'
              ? 'operations.notifications.parentMeetingLogged'
              : 'operations.notifications.followUpScheduled',
            JSON.stringify({
              channel: input.channel,
              followUpDate: input.followUpDate ?? null,
            }),
          ],
        );
      }

      return {
        id: interaction.id,
        studentId: interaction.student_id,
        channel: interaction.channel,
        followUpStatus: interaction.follow_up_status,
      };
    },
  );
}

export async function updateFollowUpWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  interactionId: string,
  rawInput: unknown,
) {
  if (
    actor.role !== 'admin' &&
    actor.role !== 'supervisor' &&
    actor.role !== 'counselor'
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_FOLLOWUP_UPDATE',
      'Only counselors, supervisors, or admins may update follow-up tasks',
      403,
    );
  }

  parseOrThrow(uuidSchema, interactionId);
  const input = parseOrThrow(updateFollowUpSchema, rawInput);
  const reminderAtIso = input.reminderAt
    ? normalizeTimestampInput(input.reminderAt)
    : undefined;

  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const existing = await tx.query<{
        id: string;
        student_id: string;
        follow_up_date: string | null;
        reminder_at: string | null;
      }>(
        'SELECT id, student_id, follow_up_date::text, reminder_at::text FROM interactions WHERE id = $1 LIMIT 1',
        [interactionId],
      );

      if (existing.rows.length === 0) {
        if (actor.role === 'counselor') {
          throw new DomainServiceError(
            'COUNSELOR_NOT_ASSIGNED',
            'Counselor is not actively assigned to this student',
            403,
          );
        }
        throw new DomainServiceError(
          'INTERACTION_NOT_FOUND',
          'Interaction not found',
          404,
        );
      }

      if (actor.role === 'counselor') {
        await resolveCounselingStudents(tx, actor, existing.rows[0].student_id);
      }

      const nextFollowUpDate =
        input.followUpDate !== undefined
          ? input.followUpDate
          : existing.rows[0].follow_up_date;
      const nextReminderAt =
        input.reminderAt === null
          ? null
          : reminderAtIso !== undefined
            ? reminderAtIso
            : existing.rows[0].reminder_at;

      const updated = await tx.query<{
        id: string;
        follow_up_status: string;
        follow_up_date: string | null;
      }>(
        `UPDATE interactions
         SET follow_up_status = $1,
             follow_up_date = $2::date,
             reminder_at = $3::timestamptz,
             updated_at = NOW()
         WHERE id = $4
         RETURNING id, follow_up_status, follow_up_date::text`,
        [input.followUpStatus, nextFollowUpDate, nextReminderAt, interactionId],
      );

      await emitCounselingAudit(
        tx,
        actor,
        'follow_up.updated',
        'interactions',
        interactionId,
        {
          studentId: existing.rows[0].student_id,
          followUpStatus: input.followUpStatus,
        },
      );

      return {
        id: updated.rows[0].id,
        followUpStatus: updated.rows[0].follow_up_status,
        followUpDate: updated.rows[0].follow_up_date,
      };
    },
  );
}

export async function listMyNotifications(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
) {
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const res = await tx.query<{
        id: string;
        category: string;
        title_key: string;
        message_payload: Record<string, unknown>;
        action_url: string | null;
        is_read: boolean;
        read_at: string | null;
        created_at: string;
      }>(
        `SELECT id, category, title_key, message_payload, action_url, is_read, read_at::text, created_at::text
         FROM notifications
         WHERE recipient_user_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [actor.userId],
      );

      const notifications = res.rows.map((r) => ({
        id: r.id,
        category: r.category as
          | 'follow_up'
          | 'study_plan'
          | 'payment_due'
          | 'announcement'
          | 'exam',
        titleKey: r.title_key,
        messagePayload: r.message_payload ?? {},
        actionUrl: r.action_url,
        isRead: r.is_read,
        readAt: r.read_at,
        createdAt: r.created_at,
      }));

      return {
        notifications,
        unreadCount: notifications.filter((n) => !n.isRead).length,
      };
    },
  );
}

export async function markNotificationReadWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  notificationId: string,
) {
  parseOrThrow(uuidSchema, notificationId);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const res = await tx.query<{id: string; is_read: boolean}>(
        `UPDATE notifications
         SET is_read = TRUE, read_at = NOW()
         WHERE id = $1 AND recipient_user_id = $2
         RETURNING id, is_read`,
        [notificationId, actor.userId],
      );

      if (res.rows.length === 0) {
        throw new DomainServiceError(
          'NOTIFICATION_NOT_FOUND',
          'Notification not found for current user',
          404,
        );
      }

      return {id: res.rows[0].id, isRead: res.rows[0].is_read};
    },
  );
}

export async function markAllNotificationsReadWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
) {
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const res = await tx.query<{id: string}>(
        `UPDATE notifications
         SET is_read = TRUE, read_at = NOW()
         WHERE recipient_user_id = $1 AND is_read = FALSE
         RETURNING id`,
        [actor.userId],
      );

      return {markedCount: res.rows.length};
    },
  );
}

export async function dispatchNotificationWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (
    actor.role !== 'admin' &&
    actor.role !== 'supervisor' &&
    actor.role !== 'counselor' &&
    actor.role !== 'finance'
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_NOTIFICATION_CREATE',
      'Role cannot dispatch notifications',
      403,
    );
  }

  const input = parseOrThrow(dispatchNotificationSchema, rawInput);

  if (
    actor.role === 'finance' &&
    input.category !== 'payment_due' &&
    input.category !== 'announcement'
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_NOTIFICATION_CATEGORY',
      'Finance role may only send payment or announcement notifications',
      403,
    );
  }

  if (
    (actor.role === 'counselor' || actor.role === 'supervisor') &&
    input.category === 'payment_due'
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_NOTIFICATION_CATEGORY',
      'Educational roles cannot dispatch financial payment notifications',
      403,
    );
  }

  await syncAuthUsersToPg(authStore, pgDb);
  const recipientUser = authStore
    .listUsersForPgSync()
    .find((u) => u.id === input.recipientUserId);
  if (!recipientUser) {
    throw new DomainServiceError(
      'RECIPIENT_NOT_FOUND',
      'Notification recipient not found',
      404,
    );
  }

  if (actor.role === 'counselor') {
    const permitted = await isCounselorAuthorizedRecipient(
      pgDb,
      actor.userId,
      input.recipientUserId,
    );
    if (!permitted) {
      throw new DomainServiceError(
        'COUNSELOR_NOT_ASSIGNED',
        'Counselor may only notify assigned students or their linked guardians',
        403,
      );
    }
  }

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {

      const id = crypto.randomUUID();
      await tx.query(
        `INSERT INTO notifications (
          id, recipient_user_id, category, title_key, message_payload, action_url
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          id,
          input.recipientUserId,
          input.category,
          input.titleKey,
          JSON.stringify(input.messagePayload),
          input.actionUrl ?? null,
        ],
      );

      await emitCounselingAudit(
        tx,
        actor,
        'notification.dispatched',
        'notifications',
        id,
        {recipientUserId: input.recipientUserId, category: input.category},
      );

      return {
        id,
        recipientUserId: input.recipientUserId,
        category: input.category,
        titleKey: input.titleKey,
        isRead: false,
      };
    },
  );
}
