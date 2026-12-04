import crypto from 'node:crypto';
import {z} from 'zod';
import type {SystemRole} from '../../config/security.ts';
import type {AuthStore} from '../../db/authStore.ts';
import {
  withActorTransaction,
  type PgDatabaseHandle,
  type PgSessionClient,
} from '../../db/pgClient.ts';
import {redactMetadata} from '../../utils/crypto.ts';
import {syncAuthUsersToPg} from '../admin/adminService.ts';
import {DomainServiceError, type ServiceActor} from '../core/coreDataService.ts';
import {
  createStudyPlanSchema,
  recordExamScoreSchema,
  strictIsoDateSchema as isoDateSchema,
  submitStudyLogSchema,
} from '../core/validationSchemas.ts';

const uuidSchema = z.string().uuid();

const updateStudyPlanItemSchema = z
  .object({
    id: uuidSchema.optional(),
    subjectId: uuidSchema,
    scheduledDate: isoDateSchema,
    topic: z.string().trim().min(1).max(200),
    plannedMinutes: z.number().int().min(1).max(720),
    plannedTestCount: z.number().int().min(0).max(2000).default(0),
    priority: z.enum(['low', 'normal', 'high']).default('normal'),
    sortOrder: z.number().int().min(0).max(1000).default(0),
  })
  .strict();

const updateStudyPlanSchema = z
  .object({
    title: z.string().trim().min(2).max(140).optional(),
    weekStartDate: isoDateSchema.optional(),
    weekEndDate: isoDateSchema.optional(),
    status: z.enum(['draft', 'published', 'archived']).optional(),
    counselorNotes: z.string().trim().max(2000).nullable().optional(),
    items: z.array(updateStudyPlanItemSchema).min(1).max(100).optional(),
  })
  .strict()
  .refine(
    (val) => {
      if (val.weekStartDate && val.weekEndDate) {
        return val.weekEndDate >= val.weekStartDate;
      }
      return true;
    },
    {
      message: 'weekEndDate must be on or after weekStartDate',
      path: ['weekEndDate'],
    },
  );

const reviewStudyLogFeedbackSchema = z
  .object({
    counselorFeedback: z.string().trim().min(2).max(2000),
  })
  .strict();

const createExamSchema = z
  .object({
    academicYearId: uuidSchema,
    gradeLevelId: uuidSchema,
    title: z.string().trim().min(2).max(160),
    examProvider: z.string().trim().min(2).max(100),
    examDate: isoDateSchema,
    maxTScore: z.number().int().min(100).max(20000).default(10000),
  })
  .strict();

const updateExamSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    examProvider: z.string().trim().min(2).max(100).optional(),
    examDate: isoDateSchema.optional(),
    maxTScore: z.number().int().min(100).max(20000).optional(),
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

function assertEducationRole(actor: ServiceActor): void {
  if (actor.role === 'finance') {
    throw new DomainServiceError(
      'FORBIDDEN_EDUCATION_ACCESS',
      'Finance role is isolated from educational records',
      403,
    );
  }
}

function assertPlanManagerRole(actor: ServiceActor): void {
  if (
    actor.role !== 'admin' &&
    actor.role !== 'supervisor' &&
    actor.role !== 'counselor'
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_STUDY_PLAN_WRITE',
      'Only counselors, supervisors, or admins may manage study plans',
      403,
    );
  }
}

async function emitEducationAudit(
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

async function insertNotificationSafely(
  tx: PgSessionClient,
  recipientUserId: string,
  category: 'study_plan' | 'exam',
  titleKey: string,
  messagePayload: Record<string, unknown>,
  actionUrl: string,
): Promise<void> {
  await tx.query(
    `INSERT INTO notifications (
      id, recipient_user_id, category, title_key, message_payload, action_url
    ) VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      crypto.randomUUID(),
      recipientUserId,
      category,
      titleKey,
      JSON.stringify(messagePayload),
      actionUrl,
    ],
  );
}

async function resolvePermittedStudentIds(
  tx: PgSessionClient,
  actor: ServiceActor,
  requestedStudentId?: string,
): Promise<{
  studentIds: string[];
  targetStudentId: string | null;
}> {
  if (requestedStudentId) {
    parseOrThrow(uuidSchema, requestedStudentId);
  }

  if (actor.role === 'student') {
    const ownRes = await tx.query<{id: string}>(
      'SELECT id FROM students WHERE user_id = $1 AND deleted_at IS NULL LIMIT 1',
      [actor.userId],
    );
    const ownStudentId = ownRes.rows[0]?.id ?? null;

    if (requestedStudentId) {
      if (!ownStudentId || requestedStudentId !== ownStudentId) {
        throw new DomainServiceError(
          'STUDENT_OWNERSHIP_REQUIRED',
          'Students may only access their own educational records',
          403,
        );
      }
      return {studentIds: [ownStudentId], targetStudentId: ownStudentId};
    }

    return {
      studentIds: ownStudentId ? [ownStudentId] : [],
      targetStudentId: ownStudentId,
    };
  }

  if (actor.role === 'counselor') {
    if (requestedStudentId) {
      const assigned = await tx.query<{id: string}>(
        `SELECT s.id
         FROM students s
         INNER JOIN counselor_assignments ca ON ca.student_id = s.id
         WHERE s.id = $1 AND s.deleted_at IS NULL
           AND ca.counselor_user_id = $2 AND ca.is_active = TRUE
         LIMIT 1`,
        [requestedStudentId, actor.userId],
      );
      if (assigned.rows.length === 0) {
        throw new DomainServiceError(
          'COUNSELOR_NOT_ASSIGNED',
          'Counselor is not actively assigned to this student',
          403,
        );
      }
      return {studentIds: [requestedStudentId], targetStudentId: requestedStudentId};
    }

    const assignedList = await tx.query<{id: string}>(
      `SELECT s.id
       FROM students s
       INNER JOIN counselor_assignments ca ON ca.student_id = s.id
       WHERE s.deleted_at IS NULL AND ca.counselor_user_id = $1 AND ca.is_active = TRUE
       ORDER BY s.student_code ASC`,
      [actor.userId],
    );
    const ids = assignedList.rows.map((r) => r.id);
    return {studentIds: ids, targetStudentId: ids[0] ?? null};
  }

  if (actor.role === 'parent') {
    if (requestedStudentId) {
      const linked = await tx.query<{id: string}>(
        `SELECT s.id
         FROM students s
         INNER JOIN student_guardians sg ON sg.student_id = s.id
         INNER JOIN guardians g ON g.id = sg.guardian_id
         WHERE s.id = $1 AND s.deleted_at IS NULL
           AND g.user_id = $2 AND g.deleted_at IS NULL
         LIMIT 1`,
        [requestedStudentId, actor.userId],
      );
      if (linked.rows.length === 0) {
        throw new DomainServiceError(
          'GUARDIAN_LINK_REQUIRED',
          'Parent is not linked to this student',
          403,
        );
      }
      return {studentIds: [requestedStudentId], targetStudentId: requestedStudentId};
    }

    const linkedList = await tx.query<{id: string}>(
      `SELECT s.id
       FROM students s
       INNER JOIN student_guardians sg ON sg.student_id = s.id
       INNER JOIN guardians g ON g.id = sg.guardian_id
       WHERE s.deleted_at IS NULL AND g.user_id = $1 AND g.deleted_at IS NULL
       ORDER BY s.student_code ASC`,
      [actor.userId],
    );
    const ids = linkedList.rows.map((r) => r.id);
    return {studentIds: ids, targetStudentId: ids[0] ?? null};
  }

  // admin or supervisor
  if (requestedStudentId) {
    const exists = await tx.query<{id: string}>(
      'SELECT id FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
      [requestedStudentId],
    );
    if (exists.rows.length === 0) {
      throw new DomainServiceError('STUDENT_NOT_FOUND', 'Student not found', 404);
    }
    return {studentIds: [requestedStudentId], targetStudentId: requestedStudentId};
  }

  const allRes = await tx.query<{id: string}>(
    'SELECT id FROM students WHERE deleted_at IS NULL ORDER BY student_code ASC',
  );
  const ids = allRes.rows.map((r) => r.id);
  return {studentIds: ids, targetStudentId: ids[0] ?? null};
}

async function assertCounselorOrAdminCanWriteStudent(
  tx: PgSessionClient,
  actor: ServiceActor,
  studentId: string,
): Promise<{studentUserId: string}> {
  const studentRes = await tx.query<{id: string; user_id: string}>(
    'SELECT id, user_id FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
    [studentId],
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
    const assigned = await tx.query<{id: string}>(
      `SELECT id FROM counselor_assignments
       WHERE student_id = $1 AND counselor_user_id = $2 AND is_active = TRUE
       LIMIT 1`,
      [studentId, actor.userId],
    );
    if (assigned.rows.length === 0) {
      throw new DomainServiceError(
        'COUNSELOR_NOT_ASSIGNED',
        'Counselor is not actively assigned to this student',
        403,
      );
    }
  }

  return {studentUserId: studentRes.rows[0].user_id};
}

export async function getEducationContext(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
) {
  assertEducationRole(actor);
  await syncAuthUsersToPg(authStore, pgDb);
  const authUsers = authStore.listUsersForPgSync();
  const userById = new Map(authUsers.map((u) => [u.id, u]));

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const scope = await resolvePermittedStudentIds(tx, actor);

      const students =
        scope.studentIds.length === 0
          ? []
          : (
              await tx.query<{
                id: string;
                user_id: string;
                student_code: string;
                grade_level_id: string;
                grade_level_code: string;
                track: string;
                academic_year_id: string;
                academic_year_code: string;
                daily_study_goal_minutes: number;
                enrollment_status: string;
                counselor_user_id: string | null;
              }>(
                `SELECT
                   s.id,
                   s.user_id,
                   s.student_code,
                   s.grade_level_id,
                   gl.code AS grade_level_code,
                   gl.track,
                   s.academic_year_id,
                   ay.code AS academic_year_code,
                   s.daily_study_goal_minutes,
                   s.enrollment_status,
                   ca.counselor_user_id
                 FROM students s
                 INNER JOIN grade_levels gl ON gl.id = s.grade_level_id
                 INNER JOIN academic_years ay ON ay.id = s.academic_year_id
                 LEFT JOIN counselor_assignments ca
                   ON ca.student_id = s.id AND ca.is_active = TRUE
                 WHERE s.id = ANY($1::uuid[]) AND s.deleted_at IS NULL
                 ORDER BY s.student_code ASC`,
                [scope.studentIds],
              )
            ).rows
              .map((r) => {
                const stuUser = userById.get(r.user_id);
                const cnsUser = r.counselor_user_id
                  ? userById.get(r.counselor_user_id)
                  : undefined;
                return {
                  id: r.id,
                  userId: r.user_id,
                  studentCode: r.student_code,
                  firstName: stuUser?.firstName ?? r.student_code,
                  lastName: stuUser?.lastName ?? '',
                  gradeLevelId: r.grade_level_id,
                  gradeLevelCode: r.grade_level_code,
                  track: r.track,
                  academicYearId: r.academic_year_id,
                  academicYearCode: r.academic_year_code,
                  dailyStudyGoalMinutes: r.daily_study_goal_minutes,
                  enrollmentStatus: r.enrollment_status,
                  counselorName: cnsUser
                    ? `${cnsUser.firstName} ${cnsUser.lastName}`
                    : null,
                };
              })
              .sort((a, b) => a.lastName.localeCompare(b.lastName));

      const subjectsRes = await tx.query<{
        id: string;
        code: string;
        track: string;
        is_specialized: boolean;
      }>(
        `SELECT id, code, track, is_specialized
         FROM subjects
         WHERE is_active = TRUE
         ORDER BY is_specialized ASC, track ASC, code ASC`,
      );

      const yearsRes = await tx.query<{
        id: string;
        code: string;
        start_date: string;
        end_date: string;
        is_active: boolean;
      }>(
        `SELECT id, code, start_date::text, end_date::text, is_active
         FROM academic_years
         ORDER BY start_date DESC`,
      );

      const gradesRes = await tx.query<{
        id: string;
        code: string;
        track: string;
        sort_order: number;
      }>(
        `SELECT id, code, track, sort_order
         FROM grade_levels
         ORDER BY sort_order ASC`,
      );

      return {
        students,
        subjects: subjectsRes.rows.map((s) => ({
          id: s.id,
          code: s.code,
          track: s.track,
          isSpecialized: s.is_specialized,
        })),
        academicYears: yearsRes.rows.map((y) => ({
          id: y.id,
          code: y.code,
          startDate: y.start_date,
          endDate: y.end_date,
          isActive: y.is_active,
        })),
        gradeLevels: gradesRes.rows.map((g) => ({
          id: g.id,
          code: g.code,
          track: g.track,
          sortOrder: g.sort_order,
        })),
        capabilities: {
          canManagePlans:
            actor.role === 'admin' ||
            actor.role === 'supervisor' ||
            actor.role === 'counselor',
          canCreateExams: actor.role === 'admin' || actor.role === 'supervisor',
          canRecordScores:
            actor.role === 'admin' ||
            actor.role === 'supervisor' ||
            actor.role === 'counselor',
          canSubmitStudyLogs:
            actor.role === 'admin' ||
            actor.role === 'supervisor' ||
            actor.role === 'counselor' ||
            actor.role === 'student',
          canGiveFeedback:
            actor.role === 'admin' ||
            actor.role === 'supervisor' ||
            actor.role === 'counselor',
        },
      };
    },
  );
}

export async function listStudyPlans(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  filters: {studentId?: string; status?: string} = {},
) {
  assertEducationRole(actor);
  if (
    filters.status &&
    !['draft', 'published', 'archived'].includes(filters.status)
  ) {
    throw new DomainServiceError('VALIDATION_ERROR', 'Invalid plan status filter', 400);
  }

  await syncAuthUsersToPg(authStore, pgDb);
  const nameByUserId = new Map(
    authStore
      .listUsersForPgSync()
      .map((u) => [u.id, `${u.firstName} ${u.lastName}`]),
  );

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const scope = await resolvePermittedStudentIds(tx, actor, filters.studentId);
      if (scope.studentIds.length === 0) {
        return [];
      }

      const params: unknown[] = [scope.studentIds];
      const conditions = ['sp.student_id = ANY($1::uuid[])'];

      if (actor.role === 'student' || actor.role === 'parent') {
        conditions.push("sp.status <> 'draft'");
      }

      if (filters.status) {
        params.push(filters.status);
        conditions.push(`sp.status = $${params.length}`);
      }

      const plansRes = await tx.query<{
        id: string;
        student_id: string;
        student_user_id: string;
        student_code: string;
        counselor_user_id: string;
        title: string;
        week_start_date: string;
        week_end_date: string;
        revision_number: number;
        status: string;
        counselor_notes: string | null;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT
           sp.id,
           sp.student_id,
           s.user_id AS student_user_id,
           s.student_code,
           sp.counselor_user_id,
           sp.title,
           sp.week_start_date::text,
           sp.week_end_date::text,
           sp.revision_number,
           sp.status,
           sp.counselor_notes,
           sp.created_at::text,
           sp.updated_at::text
         FROM study_plans sp
         INNER JOIN students s ON s.id = sp.student_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY sp.week_start_date DESC, sp.created_at DESC`,
        params,
      );

      if (plansRes.rows.length === 0) {
        return [];
      }

      const planIds = plansRes.rows.map((p) => p.id);
      const itemsRes = await tx.query<{
        id: string;
        study_plan_id: string;
        subject_id: string;
        subject_code: string;
        subject_track: string;
        scheduled_date: string;
        topic: string;
        planned_minutes: number;
        planned_test_count: number;
        priority: string;
        sort_order: number;
        logged_minutes: string;
        logged_test_count: string;
        logs_count: string;
        max_completion: string | null;
      }>(
        `SELECT
           spi.id,
           spi.study_plan_id,
           spi.subject_id,
           sub.code AS subject_code,
           sub.track AS subject_track,
           spi.scheduled_date::text,
           spi.topic,
           spi.planned_minutes,
           spi.planned_test_count,
           spi.priority,
           spi.sort_order,
           COALESCE(SUM(sl.actual_minutes), 0)::text AS logged_minutes,
           COALESCE(SUM(sl.completed_test_count), 0)::text AS logged_test_count,
           COUNT(sl.id)::text AS logs_count,
           MAX(sl.completion_percentage)::text AS max_completion
         FROM study_plan_items spi
         INNER JOIN subjects sub ON sub.id = spi.subject_id
         LEFT JOIN study_logs sl ON sl.study_plan_item_id = spi.id
         WHERE spi.study_plan_id = ANY($1::uuid[])
         GROUP BY spi.id, sub.code, sub.track
         ORDER BY spi.scheduled_date ASC, spi.sort_order ASC`,
        [planIds],
      );

      const itemsByPlan = new Map<string, Array<{
        id: string;
        studyPlanId: string;
        subjectId: string;
        subjectCode: string;
        subjectTrack: string;
        scheduledDate: string;
        topic: string;
        plannedMinutes: number;
        plannedTestCount: number;
        priority: 'low' | 'normal' | 'high';
        sortOrder: number;
        loggedMinutes: number;
        loggedTestCount: number;
        logsCount: number;
        completionPercentage: number;
      }>>();

      for (const item of itemsRes.rows) {
        const loggedMinutes = Number(item.logged_minutes);
        const computedCompletion =
          item.max_completion !== null
            ? Number(item.max_completion)
            : item.planned_minutes > 0
              ? Math.min(100, Math.round((loggedMinutes / item.planned_minutes) * 100))
              : 0;

        const list = itemsByPlan.get(item.study_plan_id) ?? [];
        list.push({
          id: item.id,
          studyPlanId: item.study_plan_id,
          subjectId: item.subject_id,
          subjectCode: item.subject_code,
          subjectTrack: item.subject_track,
          scheduledDate: item.scheduled_date,
          topic: item.topic,
          plannedMinutes: item.planned_minutes,
          plannedTestCount: item.planned_test_count,
          priority: item.priority as 'low' | 'normal' | 'high',
          sortOrder: item.sort_order,
          loggedMinutes,
          loggedTestCount: Number(item.logged_test_count),
          logsCount: Number(item.logs_count),
          completionPercentage: computedCompletion,
        });
        itemsByPlan.set(item.study_plan_id, list);
      }

      return plansRes.rows.map((p) => {
        const items = itemsByPlan.get(p.id) ?? [];
        const totalPlannedMinutes = items.reduce((sum, i) => sum + i.plannedMinutes, 0);
        const totalLoggedMinutes = items.reduce((sum, i) => sum + i.loggedMinutes, 0);
        const totalPlannedTests = items.reduce((sum, i) => sum + i.plannedTestCount, 0);
        const completionPercentage =
          items.length > 0
            ? Math.round(
                items.reduce((sum, i) => sum + i.completionPercentage, 0) / items.length,
              )
            : 0;

        return {
          id: p.id,
          studentId: p.student_id,
          studentCode: p.student_code,
          studentName: nameByUserId.get(p.student_user_id) ?? p.student_code,
          counselorUserId: p.counselor_user_id,
          counselorName: nameByUserId.get(p.counselor_user_id) ?? '',
          title: p.title,
          weekStartDate: p.week_start_date,
          weekEndDate: p.week_end_date,
          revisionNumber: p.revision_number,
          status: p.status as 'draft' | 'published' | 'archived',
          counselorNotes: p.counselor_notes,
          totalPlannedMinutes,
          totalLoggedMinutes,
          totalPlannedTests,
          completionPercentage,
          items,
          createdAt: p.created_at,
          updatedAt: p.updated_at,
        };
      });
    },
  );
}

export async function createStudyPlanWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  rawInput: unknown,
) {
  assertPlanManagerRole(actor);
  const input = parseOrThrow(createStudyPlanSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const {studentUserId} = await assertCounselorOrAdminCanWriteStudent(
        tx,
        actor,
        input.studentId,
      );

      for (const item of input.items) {
        if (
          item.scheduledDate < input.weekStartDate ||
          item.scheduledDate > input.weekEndDate
        ) {
          throw new DomainServiceError(
            'VALIDATION_ERROR',
            'Each plan item date must fall within weekStartDate and weekEndDate',
            400,
          );
        }
      }

      const planResult = await tx.query<{id: string}>(
        `INSERT INTO study_plans (
          student_id, counselor_user_id, title, week_start_date, week_end_date, status, counselor_notes
        ) VALUES ($1, $2, $3, $4::date, $5::date, $6, $7)
        RETURNING id`,
        [
          input.studentId,
          actor.userId,
          input.title,
          input.weekStartDate,
          input.weekEndDate,
          input.status,
          input.counselorNotes ?? null,
        ],
      );

      const planId = planResult.rows[0].id;
      const itemIds: string[] = [];

      for (let idx = 0; idx < input.items.length; idx += 1) {
        const item = input.items[idx];
        const subExists = await tx.query<{id: string}>(
          'SELECT id FROM subjects WHERE id = $1 AND is_active = TRUE LIMIT 1',
          [item.subjectId],
        );
        if (subExists.rows.length === 0) {
          throw new DomainServiceError(
            'INVALID_SUBJECT',
            'Referenced subject does not exist or is inactive',
            400,
          );
        }

        const itemRes = await tx.query<{id: string}>(
          `INSERT INTO study_plan_items (
            study_plan_id, subject_id, scheduled_date, topic,
            planned_minutes, planned_test_count, priority, sort_order
          ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)
          RETURNING id`,
          [
            planId,
            item.subjectId,
            item.scheduledDate,
            item.topic,
            item.plannedMinutes,
            item.plannedTestCount,
            item.priority,
            item.sortOrder ?? idx,
          ],
        );
        itemIds.push(itemRes.rows[0].id);
      }

      await emitEducationAudit(
        tx,
        actor,
        'study_plan.created',
        'study_plans',
        planId,
        {studentId: input.studentId, status: input.status, itemCount: itemIds.length},
      );

      if (input.status === 'published') {
        await insertNotificationSafely(
          tx,
          studentUserId,
          'study_plan',
          'education.notifications.planPublished',
          {planTitle: input.title},
          '/planning',
        );
      }

      return {id: planId, itemIds};
    },
  );
}

export async function updateStudyPlanWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  planId: string,
  rawInput: unknown,
) {
  assertPlanManagerRole(actor);
  parseOrThrow(uuidSchema, planId);
  const input = parseOrThrow(updateStudyPlanSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const existingRes = await tx.query<{
        id: string;
        student_id: string;
        title: string;
        week_start_date: string;
        week_end_date: string;
        status: string;
        counselor_notes: string | null;
      }>(
        `SELECT id, student_id, title, week_start_date::text, week_end_date::text, status, counselor_notes
         FROM study_plans
         WHERE id = $1
         LIMIT 1`,
        [planId],
      );

      if (existingRes.rows.length === 0) {
        throw new DomainServiceError('STUDY_PLAN_NOT_FOUND', 'Study plan not found', 404);
      }

      const existing = existingRes.rows[0];
      const {studentUserId} = await assertCounselorOrAdminCanWriteStudent(
        tx,
        actor,
        existing.student_id,
      );

      const nextStart = input.weekStartDate ?? existing.week_start_date;
      const nextEnd = input.weekEndDate ?? existing.week_end_date;
      if (nextEnd < nextStart) {
        throw new DomainServiceError(
          'VALIDATION_ERROR',
          'weekEndDate must be on or after weekStartDate',
          400,
        );
      }

      const nextStatus = input.status ?? existing.status;
      const nextTitle = input.title ?? existing.title;

      await tx.query(
        `UPDATE study_plans
         SET title = $1,
             week_start_date = $2::date,
             week_end_date = $3::date,
             status = $4,
             counselor_notes = $5,
             revision_number = revision_number + 1,
             updated_at = NOW()
         WHERE id = $6`,
        [
          nextTitle,
          nextStart,
          nextEnd,
          nextStatus,
          input.counselorNotes !== undefined
            ? input.counselorNotes
            : existing.counselor_notes,
          planId,
        ],
      );

      if (input.items) {
        const existingItems = await tx.query<{id: string}>(
          'SELECT id FROM study_plan_items WHERE study_plan_id = $1',
          [planId],
        );
        const existingIds = new Set(existingItems.rows.map((r) => r.id));
        const retainedIds = new Set<string>();

        for (let idx = 0; idx < input.items.length; idx += 1) {
          const item = input.items[idx];
          if (item.scheduledDate < nextStart || item.scheduledDate > nextEnd) {
            throw new DomainServiceError(
              'VALIDATION_ERROR',
              'Each plan item date must fall within weekStartDate and weekEndDate',
              400,
            );
          }

          if (item.id && existingIds.has(item.id)) {
            retainedIds.add(item.id);
            await tx.query(
              `UPDATE study_plan_items
               SET subject_id = $1,
                   scheduled_date = $2::date,
                   topic = $3,
                   planned_minutes = $4,
                   planned_test_count = $5,
                   priority = $6,
                   sort_order = $7
               WHERE id = $8 AND study_plan_id = $9`,
              [
                item.subjectId,
                item.scheduledDate,
                item.topic,
                item.plannedMinutes,
                item.plannedTestCount,
                item.priority,
                item.sortOrder ?? idx,
                item.id,
                planId,
              ],
            );
          } else {
            const inserted = await tx.query<{id: string}>(
              `INSERT INTO study_plan_items (
                study_plan_id, subject_id, scheduled_date, topic,
                planned_minutes, planned_test_count, priority, sort_order
              ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)
              RETURNING id`,
              [
                planId,
                item.subjectId,
                item.scheduledDate,
                item.topic,
                item.plannedMinutes,
                item.plannedTestCount,
                item.priority,
                item.sortOrder ?? idx,
              ],
            );
            retainedIds.add(inserted.rows[0].id);
          }
        }

        const removedIds = [...existingIds].filter((id) => !retainedIds.has(id));
        if (removedIds.length > 0) {
          await tx.query(
            'UPDATE study_logs SET study_plan_item_id = NULL WHERE study_plan_item_id = ANY($1::uuid[])',
            [removedIds],
          );
          await tx.query(
            'DELETE FROM study_plan_items WHERE id = ANY($1::uuid[]) AND study_plan_id = $2',
            [removedIds, planId],
          );
        }
      }

      await emitEducationAudit(
        tx,
        actor,
        'study_plan.updated',
        'study_plans',
        planId,
        {studentId: existing.student_id, status: nextStatus},
      );

      if (existing.status !== 'published' && nextStatus === 'published') {
        await insertNotificationSafely(
          tx,
          studentUserId,
          'study_plan',
          'education.notifications.planPublished',
          {planTitle: nextTitle},
          '/planning',
        );
      }

      return {id: planId, status: nextStatus};
    },
  );
}

export async function listStudyLogs(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  filters: {
    studentId?: string;
    subjectId?: string;
    reviewStatus?: string;
    fromDate?: string;
    toDate?: string;
  } = {},
) {
  assertEducationRole(actor);
  if (filters.subjectId) {
    parseOrThrow(uuidSchema, filters.subjectId);
  }
  if (filters.fromDate) {
    parseOrThrow(isoDateSchema, filters.fromDate);
  }
  if (filters.toDate) {
    parseOrThrow(isoDateSchema, filters.toDate);
  }

  await syncAuthUsersToPg(authStore, pgDb);
  const nameByUserId = new Map(
    authStore
      .listUsersForPgSync()
      .map((u) => [u.id, `${u.firstName} ${u.lastName}`]),
  );

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const scope = await resolvePermittedStudentIds(tx, actor, filters.studentId);
      if (scope.studentIds.length === 0) {
        return {
          logs: [],
          summary: {
            totalLogs: 0,
            totalMinutes: 0,
            totalPlannedMinutes: 0,
            averageCompletionPercentage: 0,
            averageQualityScore: 0,
            pendingFeedbackCount: 0,
            adherencePercentage: 0,
          },
          progressSeries: [],
        };
      }

      const params: unknown[] = [scope.studentIds];
      const conditions = ['sl.student_id = ANY($1::uuid[])'];

      if (filters.subjectId) {
        params.push(filters.subjectId);
        conditions.push(`sl.subject_id = $${params.length}`);
      }
      if (filters.fromDate) {
        params.push(filters.fromDate);
        conditions.push(`sl.study_date >= $${params.length}::date`);
      }
      if (filters.toDate) {
        params.push(filters.toDate);
        conditions.push(`sl.study_date <= $${params.length}::date`);
      }
      if (filters.reviewStatus === 'reviewed') {
        conditions.push('sl.reviewed_at IS NOT NULL');
      } else if (filters.reviewStatus === 'pending') {
        conditions.push('sl.reviewed_at IS NULL');
      }

      const logsRes = await tx.query<{
        id: string;
        student_id: string;
        student_user_id: string;
        student_code: string;
        study_plan_item_id: string | null;
        plan_item_topic: string | null;
        planned_minutes: number | null;
        subject_id: string;
        subject_code: string;
        study_date: string;
        actual_minutes: number;
        completed_test_count: number;
        completion_percentage: number;
        quality_score: number;
        student_note: string | null;
        counselor_feedback: string | null;
        reviewed_by_user_id: string | null;
        reviewed_at: string | null;
        created_at: string;
      }>(
        `SELECT
           sl.id,
           sl.student_id,
           s.user_id AS student_user_id,
           s.student_code,
           sl.study_plan_item_id,
           spi.topic AS plan_item_topic,
           spi.planned_minutes,
           sl.subject_id,
           sub.code AS subject_code,
           sl.study_date::text,
           sl.actual_minutes,
           sl.completed_test_count,
           sl.completion_percentage,
           sl.quality_score,
           sl.student_note,
           sl.counselor_feedback,
           sl.reviewed_by_user_id,
           sl.reviewed_at::text,
           sl.created_at::text
         FROM study_logs sl
         INNER JOIN students s ON s.id = sl.student_id
         INNER JOIN subjects sub ON sub.id = sl.subject_id
         LEFT JOIN study_plan_items spi ON spi.id = sl.study_plan_item_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY sl.study_date DESC, sl.created_at DESC`,
        params,
      );

      const logs = logsRes.rows.map((r) => ({
        id: r.id,
        studentId: r.student_id,
        studentCode: r.student_code,
        studentName: nameByUserId.get(r.student_user_id) ?? r.student_code,
        studyPlanItemId: r.study_plan_item_id,
        planItemTopic: r.plan_item_topic,
        plannedMinutes: r.planned_minutes,
        subjectId: r.subject_id,
        subjectCode: r.subject_code,
        studyDate: r.study_date,
        actualMinutes: r.actual_minutes,
        completedTestCount: r.completed_test_count,
        completionPercentage: r.completion_percentage,
        qualityScore: r.quality_score,
        studentNote: r.student_note,
        counselorFeedback: r.counselor_feedback,
        reviewedByUserId: r.reviewed_by_user_id,
        reviewedByName: r.reviewed_by_user_id
          ? (nameByUserId.get(r.reviewed_by_user_id) ?? null)
          : null,
        reviewedAt: r.reviewed_at,
        createdAt: r.created_at,
      }));

      // Daily planned minutes across permitted plans for adherence tracking
      const plannedRows = await tx.query<{
        scheduled_date: string;
        planned_minutes: string;
      }>(
        `SELECT spi.scheduled_date::text, COALESCE(SUM(spi.planned_minutes), 0)::text AS planned_minutes
         FROM study_plan_items spi
         INNER JOIN study_plans sp ON sp.id = spi.study_plan_id
         WHERE sp.student_id = ANY($1::uuid[]) AND sp.status <> 'draft'
         GROUP BY spi.scheduled_date`,
        [scope.studentIds],
      );

      const plannedByDate = new Map<string, number>();
      let totalPlannedMinutes = 0;
      for (const row of plannedRows.rows) {
        const mins = Number(row.planned_minutes);
        plannedByDate.set(row.scheduled_date, mins);
        totalPlannedMinutes += mins;
      }

      const seriesMap = new Map<
        string,
        {
          date: string;
          actualMinutes: number;
          plannedMinutes: number;
          completionSum: number;
          logCount: number;
          completedTestCount: number;
        }
      >();

      for (const [date, mins] of plannedByDate.entries()) {
        seriesMap.set(date, {
          date,
          actualMinutes: 0,
          plannedMinutes: mins,
          completionSum: 0,
          logCount: 0,
          completedTestCount: 0,
        });
      }

      let totalMinutes = 0;
      let completionSum = 0;
      let qualitySum = 0;
      let pendingFeedbackCount = 0;

      for (const log of logs) {
        totalMinutes += log.actualMinutes;
        completionSum += log.completionPercentage;
        qualitySum += log.qualityScore;
        if (!log.reviewedAt) {
          pendingFeedbackCount += 1;
        }

        const bucket = seriesMap.get(log.studyDate) ?? {
          date: log.studyDate,
          actualMinutes: 0,
          plannedMinutes: plannedByDate.get(log.studyDate) ?? 0,
          completionSum: 0,
          logCount: 0,
          completedTestCount: 0,
        };
        bucket.actualMinutes += log.actualMinutes;
        bucket.completionSum += log.completionPercentage;
        bucket.logCount += 1;
        bucket.completedTestCount += log.completedTestCount;
        seriesMap.set(log.studyDate, bucket);
      }

      const progressSeries = [...seriesMap.values()]
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-14)
        .map((point) => ({
          date: point.date,
          actualMinutes: point.actualMinutes,
          plannedMinutes: point.plannedMinutes,
          averageCompletionPercentage:
            point.logCount > 0
              ? Math.round(point.completionSum / point.logCount)
              : 0,
          completedTestCount: point.completedTestCount,
        }));

      const averageCompletionPercentage =
        logs.length > 0 ? Math.round(completionSum / logs.length) : 0;
      const averageQualityScore =
        logs.length > 0 ? Number((qualitySum / logs.length).toFixed(1)) : 0;
      const adherencePercentage =
        totalPlannedMinutes > 0
          ? Math.min(100, Math.round((totalMinutes / totalPlannedMinutes) * 100))
          : averageCompletionPercentage;

      return {
        logs,
        summary: {
          totalLogs: logs.length,
          totalMinutes,
          totalPlannedMinutes,
          averageCompletionPercentage,
          averageQualityScore,
          pendingFeedbackCount,
          adherencePercentage,
        },
        progressSeries,
      };
    },
  );
}

export async function submitStudyLogWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (actor.role === 'parent' || actor.role === 'finance') {
    throw new DomainServiceError(
      'FORBIDDEN_STUDY_LOG_WRITE',
      'Role cannot submit study logs',
      403,
    );
  }

  const input = parseOrThrow(submitStudyLogSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      await resolvePermittedStudentIds(tx, actor, input.studentId);

      const subExists = await tx.query<{id: string}>(
        'SELECT id FROM subjects WHERE id = $1 AND is_active = TRUE LIMIT 1',
        [input.subjectId],
      );
      if (subExists.rows.length === 0) {
        throw new DomainServiceError(
          'INVALID_SUBJECT',
          'Referenced subject does not exist or is inactive',
          400,
        );
      }

      if (input.studyPlanItemId) {
        const planCheck = await tx.query<{id: string}>(
          `SELECT spi.id
           FROM study_plan_items spi
           INNER JOIN study_plans sp ON sp.id = spi.study_plan_id
           WHERE spi.id = $1 AND sp.student_id = $2
           LIMIT 1`,
          [input.studyPlanItemId, input.studentId],
        );
        if (planCheck.rows.length === 0) {
          throw new DomainServiceError(
            'INVALID_PLAN_ITEM_LINK',
            'Referenced study plan item does not belong to this student',
            400,
          );
        }
      }

      const logRes = await tx.query<{
        id: string;
        student_id: string;
        actual_minutes: number;
        completion_percentage: number;
      }>(
        `INSERT INTO study_logs (
          student_id, study_plan_item_id, subject_id, study_date,
          actual_minutes, completed_test_count, completion_percentage, quality_score, student_note
        ) VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9)
        RETURNING id, student_id, actual_minutes, completion_percentage`,
        [
          input.studentId,
          input.studyPlanItemId ?? null,
          input.subjectId,
          input.studyDate,
          input.actualMinutes,
          input.completedTestCount,
          input.completionPercentage,
          input.qualityScore,
          input.studentNote ?? null,
        ],
      );

      await emitEducationAudit(
        tx,
        actor,
        'study_log.submitted',
        'study_logs',
        logRes.rows[0].id,
        {
          studentId: input.studentId,
          actualMinutes: input.actualMinutes,
          completionPercentage: input.completionPercentage,
        },
      );

      return {
        id: logRes.rows[0].id,
        studentId: logRes.rows[0].student_id,
        actualMinutes: logRes.rows[0].actual_minutes,
        completionPercentage: logRes.rows[0].completion_percentage,
      };
    },
  );
}

export async function reviewStudyLogFeedbackWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  logId: string,
  rawInput: unknown,
) {
  if (
    actor.role !== 'admin' &&
    actor.role !== 'supervisor' &&
    actor.role !== 'counselor'
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_STUDY_LOG_REVIEW',
      'Only counselors, supervisors, or admins may review study logs',
      403,
    );
  }

  parseOrThrow(uuidSchema, logId);
  const input = parseOrThrow(reviewStudyLogFeedbackSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const logRes = await tx.query<{
        id: string;
        student_id: string;
        study_date: string;
      }>(
        'SELECT id, student_id, study_date::text FROM study_logs WHERE id = $1 LIMIT 1',
        [logId],
      );

      if (logRes.rows.length === 0) {
        if (actor.role === 'counselor') {
          throw new DomainServiceError(
            'COUNSELOR_NOT_ASSIGNED',
            'Counselor is not actively assigned to this student',
            403,
          );
        }
        throw new DomainServiceError('STUDY_LOG_NOT_FOUND', 'Study log not found', 404);
      }

      const log = logRes.rows[0];
      const {studentUserId} = await assertCounselorOrAdminCanWriteStudent(
        tx,
        actor,
        log.student_id,
      );

      const updated = await tx.query<{
        id: string;
        counselor_feedback: string;
        reviewed_by_user_id: string;
        reviewed_at: string;
      }>(
        `UPDATE study_logs
         SET counselor_feedback = $1,
             reviewed_by_user_id = $2,
             reviewed_at = NOW()
         WHERE id = $3
         RETURNING id, counselor_feedback, reviewed_by_user_id, reviewed_at::text`,
        [input.counselorFeedback, actor.userId, logId],
      );

      await emitEducationAudit(
        tx,
        actor,
        'study_log.reviewed',
        'study_logs',
        logId,
        {studentId: log.student_id},
      );

      await insertNotificationSafely(
        tx,
        studentUserId,
        'study_plan',
        'education.notifications.feedbackAdded',
        {studyDate: log.study_date},
        '/studyReports',
      );

      return {
        id: updated.rows[0].id,
        counselorFeedback: updated.rows[0].counselor_feedback,
        reviewedByUserId: updated.rows[0].reviewed_by_user_id,
        reviewedAt: updated.rows[0].reviewed_at,
      };
    },
  );
}

export async function listExams(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  filters: {academicYearId?: string; gradeLevelId?: string} = {},
) {
  assertEducationRole(actor);
  if (filters.academicYearId) {
    parseOrThrow(uuidSchema, filters.academicYearId);
  }
  if (filters.gradeLevelId) {
    parseOrThrow(uuidSchema, filters.gradeLevelId);
  }

  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const scope = await resolvePermittedStudentIds(tx, actor);

      const params: unknown[] = [scope.studentIds];
      const conditions: string[] = [];

      if (filters.academicYearId) {
        params.push(filters.academicYearId);
        conditions.push(`e.academic_year_id = $${params.length}`);
      }
      if (filters.gradeLevelId) {
        params.push(filters.gradeLevelId);
        conditions.push(`e.grade_level_id = $${params.length}`);
      }

      const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const res = await tx.query<{
        id: string;
        academic_year_id: string;
        academic_year_code: string;
        grade_level_id: string;
        grade_level_code: string;
        track: string;
        title: string;
        exam_provider: string;
        exam_date: string;
        max_t_score: number;
        recorded_score_count: string;
        created_at: string;
      }>(
        `SELECT
           e.id,
           e.academic_year_id,
           ay.code AS academic_year_code,
           e.grade_level_id,
           gl.code AS grade_level_code,
           gl.track,
           e.title,
           e.exam_provider,
           e.exam_date::text,
           e.max_t_score,
           COALESCE(COUNT(es.id) FILTER (WHERE es.student_id = ANY($1::uuid[])), 0)::text AS recorded_score_count,
           e.created_at::text
         FROM exams e
         INNER JOIN academic_years ay ON ay.id = e.academic_year_id
         INNER JOIN grade_levels gl ON gl.id = e.grade_level_id
         LEFT JOIN exam_scores es ON es.exam_id = e.id
         ${whereClause}
         GROUP BY e.id, ay.code, gl.code, gl.track
         ORDER BY e.exam_date DESC, e.created_at DESC`,
        params,
      );

      return res.rows.map((r) => ({
        id: r.id,
        academicYearId: r.academic_year_id,
        academicYearCode: r.academic_year_code,
        gradeLevelId: r.grade_level_id,
        gradeLevelCode: r.grade_level_code,
        track: r.track,
        title: r.title,
        examProvider: r.exam_provider,
        examDate: r.exam_date,
        maxTScore: r.max_t_score,
        recordedScoreCount: Number(r.recorded_score_count),
        createdAt: r.created_at,
      }));
    },
  );
}

export async function createExamWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (actor.role !== 'admin' && actor.role !== 'supervisor') {
    throw new DomainServiceError(
      'FORBIDDEN_EXAM_WRITE',
      'Only admins or supervisors may create institutional exams',
      403,
    );
  }

  const input = parseOrThrow(createExamSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const yearCheck = await tx.query<{id: string}>(
        'SELECT id FROM academic_years WHERE id = $1 LIMIT 1',
        [input.academicYearId],
      );
      if (yearCheck.rows.length === 0) {
        throw new DomainServiceError('INVALID_ACADEMIC_YEAR', 'Academic year not found', 400);
      }

      const gradeCheck = await tx.query<{id: string}>(
        'SELECT id FROM grade_levels WHERE id = $1 LIMIT 1',
        [input.gradeLevelId],
      );
      if (gradeCheck.rows.length === 0) {
        throw new DomainServiceError('INVALID_GRADE_LEVEL', 'Grade level not found', 400);
      }

      const created = await tx.query<{
        id: string;
        title: string;
        exam_provider: string;
        exam_date: string;
        max_t_score: number;
      }>(
        `INSERT INTO exams (
          academic_year_id, grade_level_id, title, exam_provider, exam_date, max_t_score, created_by_user_id
        ) VALUES ($1, $2, $3, $4, $5::date, $6, $7)
        RETURNING id, title, exam_provider, exam_date::text, max_t_score`,
        [
          input.academicYearId,
          input.gradeLevelId,
          input.title,
          input.examProvider,
          input.examDate,
          input.maxTScore,
          actor.userId,
        ],
      );

      await emitEducationAudit(
        tx,
        actor,
        'exam.created',
        'exams',
        created.rows[0].id,
        {title: input.title, examProvider: input.examProvider},
      );

      return {
        id: created.rows[0].id,
        title: created.rows[0].title,
        examProvider: created.rows[0].exam_provider,
        examDate: created.rows[0].exam_date,
        maxTScore: created.rows[0].max_t_score,
      };
    },
  );
}

export async function updateExamWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  examId: string,
  rawInput: unknown,
) {
  if (actor.role !== 'admin' && actor.role !== 'supervisor') {
    throw new DomainServiceError(
      'FORBIDDEN_EXAM_WRITE',
      'Only admins or supervisors may update institutional exams',
      403,
    );
  }

  parseOrThrow(uuidSchema, examId);
  const input = parseOrThrow(updateExamSchema, rawInput);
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
        title: string;
        exam_provider: string;
        exam_date: string;
        max_t_score: number;
      }>(
        'SELECT id, title, exam_provider, exam_date::text, max_t_score FROM exams WHERE id = $1 LIMIT 1',
        [examId],
      );

      if (existing.rows.length === 0) {
        throw new DomainServiceError('EXAM_NOT_FOUND', 'Exam not found', 404);
      }

      const row = existing.rows[0];
      const updated = await tx.query<{
        id: string;
        title: string;
        exam_provider: string;
        exam_date: string;
        max_t_score: number;
      }>(
        `UPDATE exams
         SET title = $1,
             exam_provider = $2,
             exam_date = $3::date,
             max_t_score = $4
         WHERE id = $5
         RETURNING id, title, exam_provider, exam_date::text, max_t_score`,
        [
          input.title ?? row.title,
          input.examProvider ?? row.exam_provider,
          input.examDate ?? row.exam_date,
          input.maxTScore ?? row.max_t_score,
          examId,
        ],
      );

      await emitEducationAudit(tx, actor, 'exam.updated', 'exams', examId, {
        title: updated.rows[0].title,
      });

      return {
        id: updated.rows[0].id,
        title: updated.rows[0].title,
        examProvider: updated.rows[0].exam_provider,
        examDate: updated.rows[0].exam_date,
        maxTScore: updated.rows[0].max_t_score,
      };
    },
  );
}

export async function recordExamScoreWorkflow(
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
      'FORBIDDEN_EXAM_SCORE_WRITE',
      'Only counselors, supervisors, or admins may record exam scores',
      403,
    );
  }

  const input = parseOrThrow(recordExamScoreSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const {studentUserId} = await assertCounselorOrAdminCanWriteStudent(
        tx,
        actor,
        input.studentId,
      );

      const examCheck = await tx.query<{id: string; title: string; max_t_score: number}>(
        'SELECT id, title, max_t_score FROM exams WHERE id = $1 LIMIT 1',
        [input.examId],
      );
      if (examCheck.rows.length === 0) {
        throw new DomainServiceError('EXAM_NOT_FOUND', 'Exam not found', 404);
      }

      if (
        input.tScore !== null &&
        input.tScore !== undefined &&
        input.tScore > examCheck.rows[0].max_t_score
      ) {
        throw new DomainServiceError(
          'VALIDATION_ERROR',
          'tScore cannot exceed the exam maxTScore',
          400,
        );
      }

      const subjectId = input.subjectId ?? null;
      if (subjectId) {
        const subExists = await tx.query<{id: string}>(
          'SELECT id FROM subjects WHERE id = $1 AND is_active = TRUE LIMIT 1',
          [subjectId],
        );
        if (subExists.rows.length === 0) {
          throw new DomainServiceError(
            'INVALID_SUBJECT',
            'Referenced subject does not exist or is inactive',
            400,
          );
        }
      }

      const existingScore = subjectId
        ? await tx.query<{id: string}>(
            `SELECT id FROM exam_scores
             WHERE exam_id = $1 AND student_id = $2 AND subject_id = $3
             LIMIT 1`,
            [input.examId, input.studentId, subjectId],
          )
        : await tx.query<{id: string}>(
            `SELECT id FROM exam_scores
             WHERE exam_id = $1 AND student_id = $2 AND subject_id IS NULL
             LIMIT 1`,
            [input.examId, input.studentId],
          );

      let scoreId: string;
      if (existingScore.rows.length > 0) {
        scoreId = existingScore.rows[0].id;
        await tx.query(
          `UPDATE exam_scores
           SET correct_count = $1,
               wrong_count = $2,
               blank_count = $3,
               percentage = $4,
               t_score = $5,
               cohort_rank = $6,
               national_rank = $7,
               is_weak_subject = $8,
               counselor_analysis = $9,
               recorded_by_user_id = $10
           WHERE id = $11`,
          [
            input.correctCount,
            input.wrongCount,
            input.blankCount,
            input.percentage.toFixed(2),
            input.tScore ?? null,
            input.cohortRank ?? null,
            input.nationalRank ?? null,
            input.isWeakSubject,
            input.counselorAnalysis ?? null,
            actor.userId,
            scoreId,
          ],
        );
      } else {
        const inserted = await tx.query<{id: string}>(
          `INSERT INTO exam_scores (
            exam_id, student_id, subject_id, correct_count, wrong_count, blank_count,
            percentage, t_score, cohort_rank, national_rank, is_weak_subject,
            counselor_analysis, recorded_by_user_id
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          RETURNING id`,
          [
            input.examId,
            input.studentId,
            subjectId,
            input.correctCount,
            input.wrongCount,
            input.blankCount,
            input.percentage.toFixed(2),
            input.tScore ?? null,
            input.cohortRank ?? null,
            input.nationalRank ?? null,
            input.isWeakSubject,
            input.counselorAnalysis ?? null,
            actor.userId,
          ],
        );
        scoreId = inserted.rows[0].id;
      }

      await emitEducationAudit(
        tx,
        actor,
        'exam_score.recorded',
        'exam_scores',
        scoreId,
        {
          examId: input.examId,
          studentId: input.studentId,
          subjectId,
          percentage: input.percentage,
        },
      );

      await insertNotificationSafely(
        tx,
        studentUserId,
        'exam',
        'education.notifications.examScoreRecorded',
        {examTitle: examCheck.rows[0].title},
        '/exams',
      );

      return {
        id: scoreId,
        examId: input.examId,
        studentId: input.studentId,
        subjectId,
        percentage: Number(input.percentage.toFixed(2)),
        tScore: input.tScore ?? null,
      };
    },
  );
}

export async function getExamAnalytics(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  filters: {studentId?: string; examId?: string} = {},
) {
  assertEducationRole(actor);
  if (filters.examId) {
    parseOrThrow(uuidSchema, filters.examId);
  }
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const scope = await resolvePermittedStudentIds(tx, actor, filters.studentId);
      const targetStudentId = scope.targetStudentId;

      if (!targetStudentId) {
        return {
          studentId: null,
          scores: [],
          examTrend: [],
          subjectBreakdown: [],
          summary: {
            examsTakenCount: 0,
            latestOverallPercentage: null,
            bestTScore: null,
            averagePercentage: null,
            weakSubjectsCount: 0,
          },
        };
      }

      const params: unknown[] = [targetStudentId];
      const examFilter = filters.examId
        ? (() => {
            params.push(filters.examId);
            return `AND es.exam_id = $${params.length}`;
          })()
        : '';

      const scoresRes = await tx.query<{
        id: string;
        exam_id: string;
        exam_title: string;
        exam_provider: string;
        exam_date: string;
        max_t_score: number;
        student_id: string;
        subject_id: string | null;
        subject_code: string | null;
        correct_count: number;
        wrong_count: number;
        blank_count: number;
        percentage: string;
        t_score: number | null;
        cohort_rank: number | null;
        national_rank: number | null;
        is_weak_subject: boolean;
        counselor_analysis: string | null;
      }>(
        `SELECT
           es.id,
           es.exam_id,
           e.title AS exam_title,
           e.exam_provider,
           e.exam_date::text,
           e.max_t_score,
           es.student_id,
           es.subject_id,
           sub.code AS subject_code,
           es.correct_count,
           es.wrong_count,
           es.blank_count,
           es.percentage::text,
           es.t_score,
           es.cohort_rank,
           es.national_rank,
           es.is_weak_subject,
           es.counselor_analysis
         FROM exam_scores es
         INNER JOIN exams e ON e.id = es.exam_id
         LEFT JOIN subjects sub ON sub.id = es.subject_id
         WHERE es.student_id = $1 ${examFilter}
         ORDER BY e.exam_date ASC, sub.code ASC NULLS FIRST`,
        params,
      );

      const scores = scoresRes.rows.map((r) => ({
        id: r.id,
        examId: r.exam_id,
        examTitle: r.exam_title,
        examProvider: r.exam_provider,
        examDate: r.exam_date,
        maxTScore: r.max_t_score,
        studentId: r.student_id,
        subjectId: r.subject_id,
        subjectCode: r.subject_code,
        correctCount: r.correct_count,
        wrongCount: r.wrong_count,
        blankCount: r.blank_count,
        percentage: Number(r.percentage),
        tScore: r.t_score,
        cohortRank: r.cohort_rank,
        nationalRank: r.national_rank,
        isWeakSubject: r.is_weak_subject,
        counselorAnalysis: r.counselor_analysis,
      }));

      // Study minutes per subject for cross-referencing performance vs study effort
      const studyBySubjectRes = await tx.query<{
        subject_id: string;
        total_minutes: string;
      }>(
        `SELECT subject_id, COALESCE(SUM(actual_minutes), 0)::text AS total_minutes
         FROM study_logs
         WHERE student_id = $1
         GROUP BY subject_id`,
        [targetStudentId],
      );
      const studyMinutesMap = new Map<string, number>();
      for (const row of studyBySubjectRes.rows) {
        studyMinutesMap.set(row.subject_id, Number(row.total_minutes));
      }

      // Build chronological exam trend
      const examGroups = new Map<
        string,
        {
          examId: string;
          examTitle: string;
          examProvider: string;
          examDate: string;
          overallRow: (typeof scores)[number] | null;
          subjectRows: Array<(typeof scores)[number]>;
        }
      >();

      for (const score of scores) {
        const group = examGroups.get(score.examId) ?? {
          examId: score.examId,
          examTitle: score.examTitle,
          examProvider: score.examProvider,
          examDate: score.examDate,
          overallRow: null,
          subjectRows: [],
        };
        if (score.subjectId === null) {
          group.overallRow = score;
        } else {
          group.subjectRows.push(score);
        }
        examGroups.set(score.examId, group);
      }

      const examTrend = [...examGroups.values()]
        .sort((a, b) => a.examDate.localeCompare(b.examDate))
        .map((g) => {
          const subjectAvg =
            g.subjectRows.length > 0
              ? Number(
                  (
                    g.subjectRows.reduce((sum, s) => sum + s.percentage, 0) /
                    g.subjectRows.length
                  ).toFixed(2),
                )
              : 0;
          const tScoreList = g.subjectRows
            .map((s) => s.tScore)
            .filter((v): v is number => v !== null);
          const subjectAvgT =
            tScoreList.length > 0
              ? Math.round(
                  tScoreList.reduce((sum, v) => sum + v, 0) / tScoreList.length,
                )
              : null;

          return {
            examId: g.examId,
            examTitle: g.examTitle,
            examProvider: g.examProvider,
            examDate: g.examDate,
            overallPercentage: g.overallRow ? g.overallRow.percentage : subjectAvg,
            tScore: g.overallRow?.tScore ?? subjectAvgT,
            cohortRank: g.overallRow?.cohortRank ?? null,
            nationalRank: g.overallRow?.nationalRank ?? null,
            subjectCount: g.subjectRows.length,
            weakSubjectCount: g.subjectRows.filter((s) => s.isWeakSubject).length,
          };
        });

      // Build subject mastery breakdown
      const subjectGroups = new Map<
        string,
        {
          subjectId: string;
          subjectCode: string;
          rows: Array<(typeof scores)[number]>;
        }
      >();

      for (const score of scores) {
        if (!score.subjectId || !score.subjectCode) {
          continue;
        }
        const entry = subjectGroups.get(score.subjectId) ?? {
          subjectId: score.subjectId,
          subjectCode: score.subjectCode,
          rows: [],
        };
        entry.rows.push(score);
        subjectGroups.set(score.subjectId, entry);
      }

      const subjectBreakdown = [...subjectGroups.values()]
        .map((group) => {
          const sorted = [...group.rows].sort((a, b) =>
            a.examDate.localeCompare(b.examDate),
          );
          const latest = sorted[sorted.length - 1];
          const previous = sorted.length >= 2 ? sorted[sorted.length - 2] : null;
          const averagePercentage = Number(
            (
              sorted.reduce((sum, r) => sum + r.percentage, 0) / sorted.length
            ).toFixed(2),
          );
          const bestPercentage = Math.max(...sorted.map((r) => r.percentage));
          const deltaPercentage = previous
            ? Number((latest.percentage - previous.percentage).toFixed(2))
            : null;

          return {
            subjectId: group.subjectId,
            subjectCode: group.subjectCode,
            latestPercentage: latest.percentage,
            previousPercentage: previous ? previous.percentage : null,
            deltaPercentage,
            averagePercentage,
            bestPercentage,
            latestTScore: latest.tScore,
            examCount: sorted.length,
            isWeakLatest: latest.isWeakSubject,
            totalStudyMinutes: studyMinutesMap.get(group.subjectId) ?? 0,
          };
        })
        .sort((a, b) => a.latestPercentage - b.latestPercentage);

      const tScores = examTrend
        .map((e) => e.tScore)
        .filter((v): v is number => v !== null);
      const latestExam =
        examTrend.length > 0 ? examTrend[examTrend.length - 1] : null;
      const averagePercentage =
        examTrend.length > 0
          ? Number(
              (
                examTrend.reduce((sum, e) => sum + e.overallPercentage, 0) /
                examTrend.length
              ).toFixed(2),
            )
          : null;

      return {
        studentId: targetStudentId,
        scores,
        examTrend,
        subjectBreakdown,
        summary: {
          examsTakenCount: examTrend.length,
          latestOverallPercentage: latestExam ? latestExam.overallPercentage : null,
          bestTScore: tScores.length > 0 ? Math.max(...tScores) : null,
          averagePercentage,
          weakSubjectsCount: subjectBreakdown.filter((s) => s.isWeakLatest).length,
        },
      };
    },
  );
}
