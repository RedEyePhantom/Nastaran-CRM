import crypto from 'node:crypto';
import type {SystemRole} from '../../config/security.ts';
import {
  withActorTransaction,
  type PgDatabaseHandle,
  type PgSessionClient,
} from '../../db/pgClient.ts';
import {redactMetadata} from '../../utils/crypto.ts';
import {
  assignCounselorSchema,
  createContractSchema,
  createInvoiceSchema,
  createNotificationSchema,
  createStudentSchema,
  createStudyPlanSchema,
  logInteractionSchema,
  recordExamScoreSchema,
  recordPaymentSchema,
  submitStudyLogSchema,
  upsertProfileSchema,
} from './validationSchemas.ts';

export interface ServiceActor {
  userId: string;
  role: SystemRole;
  ipAddress?: string | null;
  correlationId?: string;
  enforceAppRole?: string | null;
}

export class DomainServiceError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

function parseOrThrow<T>(
  parser: {safeParse: (input: unknown) => {success: true; data: T} | {success: false; error: {issues: {message: string}[]}}},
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

async function emitAuditLog(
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

async function assertCounselorAssigned(
  tx: PgSessionClient,
  counselorUserId: string,
  studentId: string,
): Promise<void> {
  const res = await tx.query<{id: string}>(
    `SELECT id FROM counselor_assignments
     WHERE student_id = $1 AND counselor_user_id = $2 AND is_active = TRUE
     LIMIT 1`,
    [studentId, counselorUserId],
  );

  if (res.rows.length === 0) {
    throw new DomainServiceError(
      'COUNSELOR_NOT_ASSIGNED',
      'Counselor is not actively assigned to this student',
      403,
    );
  }
}

async function assertStudentOwner(
  tx: PgSessionClient,
  userId: string,
  studentId: string,
): Promise<void> {
  const res = await tx.query<{id: string}>(
    'SELECT id FROM students WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL LIMIT 1',
    [studentId, userId],
  );

  if (res.rows.length === 0) {
    throw new DomainServiceError(
      'STUDENT_OWNERSHIP_REQUIRED',
      'Students may only act on their own student record',
      403,
    );
  }
}

async function assertGuardianLinked(
  tx: PgSessionClient,
  guardianUserId: string,
  studentId: string,
  requireFinancePermission = false,
): Promise<void> {
  const res = await tx.query<{can_view_finance: boolean}>(
    `SELECT sg.can_view_finance
     FROM student_guardians sg
     INNER JOIN guardians g ON g.id = sg.guardian_id
     WHERE sg.student_id = $1 AND g.user_id = $2 AND g.deleted_at IS NULL
     LIMIT 1`,
    [studentId, guardianUserId],
  );

  if (res.rows.length === 0) {
    throw new DomainServiceError(
      'GUARDIAN_LINK_REQUIRED',
      'Guardian is not linked to this student',
      403,
    );
  }

  if (requireFinancePermission && !res.rows[0].can_view_finance) {
    throw new DomainServiceError(
      'GUARDIAN_FINANCE_RESTRICTED',
      'Financial visibility is disabled for this guardian link',
      403,
    );
  }
}

export async function upsertProfile(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  rawInput: unknown,
) {
  const input = parseOrThrow(upsertProfileSchema, rawInput);

  if (
    actor.role !== 'admin' &&
    actor.role !== 'supervisor' &&
    actor.userId !== input.userId
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_PROFILE_UPDATE',
      'Cannot modify another user profile',
      403,
    );
  }

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      if (actor.role === 'supervisor' && actor.userId !== input.userId) {
        const target = await tx.query<{role_code: SystemRole}>(
          'SELECT role_code FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
          [input.userId],
        );
        if (
          target.rows.length === 0 ||
          !['counselor', 'student', 'parent'].includes(target.rows[0].role_code)
        ) {
          throw new DomainServiceError(
            'FORBIDDEN_ROLE_SCOPE',
            'Supervisors may only manage counselor, student, or parent profiles',
            403,
          );
        }
      }

      const result = await tx.query<{
        id: string;
        user_id: string;
        national_id: string | null;
        specialty_track: string | null;
        max_capacity: number | null;
        preferred_currency: string;
      }>(
        `INSERT INTO profiles (
          user_id, national_id, avatar_path, specialty_track, max_capacity, bio, preferred_currency
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (user_id) DO UPDATE SET
          national_id = EXCLUDED.national_id,
          avatar_path = EXCLUDED.avatar_path,
          specialty_track = EXCLUDED.specialty_track,
          max_capacity = EXCLUDED.max_capacity,
          bio = EXCLUDED.bio,
          preferred_currency = EXCLUDED.preferred_currency,
          updated_at = NOW()
        RETURNING id, user_id, national_id, specialty_track, max_capacity, preferred_currency`,
        [
          input.userId,
          input.nationalId ?? null,
          input.avatarPath ?? null,
          input.specialtyTrack ?? null,
          input.maxCapacity ?? null,
          input.bio ?? null,
          input.preferredCurrency,
        ],
      );

      await emitAuditLog(
        tx,
        actor,
        'profile.upserted',
        'profiles',
        result.rows[0].id,
        {targetUserId: input.userId},
      );

      return result.rows[0];
    },
  );
}

export async function createStudentRecord(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (actor.role !== 'admin' && actor.role !== 'supervisor') {
    throw new DomainServiceError(
      'FORBIDDEN_STUDENT_CREATE',
      'Only admin or supervisor can enroll students',
      403,
    );
  }

  const input = parseOrThrow(createStudentSchema, rawInput);

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      const userCheck = await tx.query<{role_code: SystemRole}>(
        'SELECT role_code FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
        [input.userId],
      );
      if (
        userCheck.rows.length === 0 ||
        userCheck.rows[0].role_code !== 'student'
      ) {
        throw new DomainServiceError(
          'INVALID_STUDENT_USER',
          'Target user must exist with student role',
          400,
        );
      }

      const studentResult = await tx.query<{
        id: string;
        user_id: string;
        student_code: string;
        enrollment_status: string;
      }>(
        `INSERT INTO students (
          user_id, student_code, academic_year_id, grade_level_id,
          school_name, target_major, enrollment_status, daily_study_goal_minutes, enrollment_date
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::date, CURRENT_DATE))
        RETURNING id, user_id, student_code, enrollment_status`,
        [
          input.userId,
          input.studentCode,
          input.academicYearId,
          input.gradeLevelId,
          input.schoolName ?? null,
          input.targetMajor ?? null,
          input.enrollmentStatus,
          input.dailyStudyGoalMinutes,
          input.enrollmentDate ?? null,
        ],
      );

      const student = studentResult.rows[0];

      if (input.guardianLink) {
        const guardianUser = await tx.query<{role_code: SystemRole}>(
          'SELECT role_code FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
          [input.guardianLink.guardianUserId],
        );

        if (
          guardianUser.rows.length === 0 ||
          guardianUser.rows[0].role_code !== 'parent'
        ) {
          throw new DomainServiceError(
            'INVALID_GUARDIAN_USER',
            'Linked guardian user must exist with parent role',
            400,
          );
        }

        const guardianRow = await tx.query<{id: string}>(
          `INSERT INTO guardians (user_id, occupation, emergency_phone)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id) DO UPDATE SET
             occupation = COALESCE(EXCLUDED.occupation, guardians.occupation),
             emergency_phone = COALESCE(EXCLUDED.emergency_phone, guardians.emergency_phone),
             updated_at = NOW()
           RETURNING id`,
          [
            input.guardianLink.guardianUserId,
            input.guardianLink.occupation ?? null,
            input.guardianLink.emergencyPhone ?? null,
          ],
        );

        await tx.query(
          `INSERT INTO student_guardians (
            student_id, guardian_id, relationship_type, is_primary_contact, can_view_finance
          ) VALUES ($1, $2, $3, $4, $5)`,
          [
            student.id,
            guardianRow.rows[0].id,
            input.guardianLink.relationshipType,
            input.guardianLink.isPrimaryContact,
            input.guardianLink.canViewFinance,
          ],
        );
      }

      await emitAuditLog(
        tx,
        actor,
        'student.created',
        'students',
        student.id,
        {
          studentCode: student.student_code,
          linkedGuardian: Boolean(input.guardianLink),
        },
      );

      return student;
    },
  );
}

export async function assignCounselor(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (actor.role !== 'admin' && actor.role !== 'supervisor') {
    throw new DomainServiceError(
      'FORBIDDEN_COUNSELOR_ASSIGN',
      'Only admin or supervisor may assign counselors',
      403,
    );
  }

  const input = parseOrThrow(assignCounselorSchema, rawInput);

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      const counselorCheck = await tx.query<{
        role_code: SystemRole;
        status: string;
      }>(
        'SELECT role_code, status FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
        [input.counselorUserId],
      );

      if (
        counselorCheck.rows.length === 0 ||
        counselorCheck.rows[0].role_code !== 'counselor' ||
        counselorCheck.rows[0].status !== 'active'
      ) {
        throw new DomainServiceError(
          'INVALID_COUNSELOR',
          'Target counselor must be an active counselor user',
          400,
        );
      }

      const capacityRes = await tx.query<{
        max_capacity: number | null;
        active_count: string;
      }>(
        `SELECT
          (SELECT p.max_capacity FROM profiles p WHERE p.user_id = $1 LIMIT 1) AS max_capacity,
          (SELECT COUNT(*)::text FROM counselor_assignments ca
           WHERE ca.counselor_user_id = $1 AND ca.is_active = TRUE AND ca.student_id <> $2) AS active_count`,
        [input.counselorUserId, input.studentId],
      );

      const maxCapacity = capacityRes.rows[0]?.max_capacity ?? null;
      const activeCount = Number(capacityRes.rows[0]?.active_count ?? '0');
      if (maxCapacity !== null && activeCount >= maxCapacity) {
        throw new DomainServiceError(
          'COUNSELOR_AT_CAPACITY',
          'Counselor has reached maximum student capacity',
          409,
        );
      }

      await tx.query(
        `UPDATE counselor_assignments
         SET is_active = FALSE, unassigned_at = NOW()
         WHERE student_id = $1 AND is_active = TRUE`,
        [input.studentId],
      );

      const created = await tx.query<{
        id: string;
        student_id: string;
        counselor_user_id: string;
        is_active: boolean;
      }>(
        `INSERT INTO counselor_assignments (
          student_id, counselor_user_id, assigned_by_user_id, is_active, notes
        ) VALUES ($1, $2, $3, TRUE, $4)
        RETURNING id, student_id, counselor_user_id, is_active`,
        [
          input.studentId,
          input.counselorUserId,
          actor.userId,
          input.notes ?? null,
        ],
      );

      await emitAuditLog(
        tx,
        actor,
        'counselor.assigned',
        'counselor_assignments',
        created.rows[0].id,
        {
          studentId: input.studentId,
          counselorUserId: input.counselorUserId,
        },
      );

      return created.rows[0];
    },
  );
}

export async function createStudyPlanWithItems(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (
    actor.role !== 'admin' &&
    actor.role !== 'supervisor' &&
    actor.role !== 'counselor'
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_STUDY_PLAN_CREATE',
      'Only counselors, supervisors, or admins may create study plans',
      403,
    );
  }

  const input = parseOrThrow(createStudyPlanSchema, rawInput);

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      if (actor.role === 'counselor') {
        await assertCounselorAssigned(tx, actor.userId, input.studentId);
      }

      const planResult = await tx.query<{
        id: string;
        student_id: string;
        title: string;
        status: string;
      }>(
        `INSERT INTO study_plans (
          student_id, counselor_user_id, title, week_start_date, week_end_date, status, counselor_notes
        ) VALUES ($1, $2, $3, $4::date, $5::date, $6, $7)
        RETURNING id, student_id, title, status`,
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

      const plan = planResult.rows[0];
      const itemIds: string[] = [];

      for (const item of input.items) {
        const itemRes = await tx.query<{id: string}>(
          `INSERT INTO study_plan_items (
            study_plan_id, subject_id, scheduled_date, topic,
            planned_minutes, planned_test_count, priority, sort_order
          ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)
          RETURNING id`,
          [
            plan.id,
            item.subjectId,
            item.scheduledDate,
            item.topic,
            item.plannedMinutes,
            item.plannedTestCount,
            item.priority,
            item.sortOrder,
          ],
        );
        itemIds.push(itemRes.rows[0].id);
      }

      await emitAuditLog(
        tx,
        actor,
        'study_plan.created',
        'study_plans',
        plan.id,
        {studentId: input.studentId, itemCount: itemIds.length},
      );

      return {...plan, itemIds};
    },
  );
}

export async function submitStudyLog(
  db: PgDatabaseHandle,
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

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      if (actor.role === 'student') {
        await assertStudentOwner(tx, actor.userId, input.studentId);
      } else if (actor.role === 'counselor') {
        await assertCounselorAssigned(tx, actor.userId, input.studentId);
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

      await emitAuditLog(
        tx,
        actor,
        'study_log.submitted',
        'study_logs',
        logRes.rows[0].id,
        {studentId: input.studentId},
      );

      return logRes.rows[0];
    },
  );
}

export async function recordExamScore(
  db: PgDatabaseHandle,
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

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      if (actor.role === 'counselor') {
        await assertCounselorAssigned(tx, actor.userId, input.studentId);
      }

      const scoreRes = await tx.query<{
        id: string;
        exam_id: string;
        student_id: string;
        percentage: string;
        t_score: number | null;
      }>(
        `INSERT INTO exam_scores (
          exam_id, student_id, subject_id, correct_count, wrong_count, blank_count,
          percentage, t_score, cohort_rank, national_rank, is_weak_subject,
          counselor_analysis, recorded_by_user_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING id, exam_id, student_id, percentage::text, t_score`,
        [
          input.examId,
          input.studentId,
          input.subjectId ?? null,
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

      await emitAuditLog(
        tx,
        actor,
        'exam_score.recorded',
        'exam_scores',
        scoreRes.rows[0].id,
        {examId: input.examId, studentId: input.studentId},
      );

      return scoreRes.rows[0];
    },
  );
}

export async function logInteraction(
  db: PgDatabaseHandle,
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

  const input = parseOrThrow(logInteractionSchema, rawInput);

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      if (actor.role === 'counselor') {
        await assertCounselorAssigned(tx, actor.userId, input.studentId);
      }

      if (input.guardianId) {
        const link = await tx.query<{guardian_id: string}>(
          'SELECT guardian_id FROM student_guardians WHERE student_id = $1 AND guardian_id = $2 LIMIT 1',
          [input.studentId, input.guardianId],
        );
        if (link.rows.length === 0) {
          throw new DomainServiceError(
            'INVALID_GUARDIAN_LINK',
            'Guardian is not linked to this student',
            400,
          );
        }
      }

      const res = await tx.query<{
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
          input.occurredAt,
          input.durationMinutes,
          input.summary,
          input.privateNotes ?? null,
          input.followUpDate ?? null,
          input.reminderAt ?? null,
          input.followUpStatus,
        ],
      );

      await emitAuditLog(
        tx,
        actor,
        'interaction.logged',
        'interactions',
        res.rows[0].id,
        {studentId: input.studentId, channel: input.channel},
      );

      return res.rows[0];
    },
  );
}

export async function listStudentInteractions(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  studentId: string,
) {
  if (actor.role === 'finance') {
    throw new DomainServiceError(
      'FORBIDDEN_INTERACTION_READ',
      'Finance role cannot access counseling interactions',
      403,
    );
  }

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      if (actor.role === 'counselor') {
        await assertCounselorAssigned(tx, actor.userId, studentId);
      } else if (actor.role === 'student') {
        await assertStudentOwner(tx, actor.userId, studentId);
      } else if (actor.role === 'parent') {
        await assertGuardianLinked(tx, actor.userId, studentId, false);
      }

      const rows = await tx.query<{
        id: string;
        student_id: string;
        counselor_user_id: string;
        channel: string;
        occurred_at: string;
        duration_minutes: number;
        summary: string;
        private_notes: string | null;
        follow_up_status: string;
      }>(
        `SELECT id, student_id, counselor_user_id, channel, occurred_at::text,
                duration_minutes, summary, private_notes, follow_up_status
         FROM interactions
         WHERE student_id = $1
         ORDER BY occurred_at DESC`,
        [studentId],
      );

      return rows.rows.map((row) => {
        const canSeePrivateNotes =
          actor.role === 'admin' ||
          actor.role === 'supervisor' ||
          (actor.role === 'counselor' && row.counselor_user_id === actor.userId);

        return {
          ...row,
          private_notes: canSeePrivateNotes ? row.private_notes : null,
        };
      });
    },
  );
}

export async function createTuitionContract(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (actor.role !== 'admin' && actor.role !== 'finance') {
    throw new DomainServiceError(
      'FORBIDDEN_FINANCE_WRITE',
      'Financial isolation policy permits only admin or finance roles',
      403,
    );
  }

  const input = parseOrThrow(createContractSchema, rawInput);

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      const res = await tx.query<{
        id: string;
        contract_number: string;
        total_amount: string;
        discount_amount: string;
        currency_code: string;
      }>(
        `INSERT INTO tuition_contracts (
          contract_number, student_id, academic_year_id,
          total_amount, discount_amount, currency_code, signed_date, created_by_user_id
        ) VALUES ($1, $2, $3, $4, $5, 'IRR', $6::date, $7)
        RETURNING id, contract_number, total_amount::text, discount_amount::text, currency_code`,
        [
          input.contractNumber,
          input.studentId,
          input.academicYearId,
          input.totalAmount,
          input.discountAmount,
          input.signedDate,
          actor.userId,
        ],
      );

      await emitAuditLog(
        tx,
        actor,
        'contract.created',
        'tuition_contracts',
        res.rows[0].id,
        {studentId: input.studentId, contractNumber: input.contractNumber},
      );

      return res.rows[0];
    },
  );
}

export async function createInvoice(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (actor.role !== 'admin' && actor.role !== 'finance') {
    throw new DomainServiceError(
      'FORBIDDEN_FINANCE_WRITE',
      'Financial isolation policy permits only admin or finance roles',
      403,
    );
  }

  const input = parseOrThrow(createInvoiceSchema, rawInput);

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      const res = await tx.query<{
        id: string;
        invoice_number: string;
        student_id: string;
        total_due: string;
        status: string;
        currency_code: string;
      }>(
        `INSERT INTO invoices (
          invoice_number, contract_id, student_id, total_due, currency_code,
          issued_date, due_date, status, created_by_user_id
        ) VALUES ($1, $2, $3, $4, 'IRR', $5::date, $6::date, 'unpaid', $7)
        RETURNING id, invoice_number, student_id, total_due::text, status, currency_code`,
        [
          input.invoiceNumber,
          input.contractId ?? null,
          input.studentId,
          input.totalDue,
          input.issuedDate,
          input.dueDate,
          actor.userId,
        ],
      );

      await emitAuditLog(
        tx,
        actor,
        'invoice.created',
        'invoices',
        res.rows[0].id,
        {studentId: input.studentId, totalDue: input.totalDue},
      );

      return res.rows[0];
    },
  );
}

export async function recordPayment(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  rawInput: unknown,
) {
  if (actor.role !== 'admin' && actor.role !== 'finance') {
    throw new DomainServiceError(
      'FORBIDDEN_FINANCE_WRITE',
      'Financial isolation policy permits only admin or finance roles',
      403,
    );
  }

  const input = parseOrThrow(recordPaymentSchema, rawInput);

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      const invoiceRes = await tx.query<{
        id: string;
        total_due: string;
        status: string;
      }>(
        'SELECT id, total_due::text, status FROM invoices WHERE id = $1 FOR UPDATE',
        [input.invoiceId],
      );

      if (invoiceRes.rows.length === 0) {
        throw new DomainServiceError('INVOICE_NOT_FOUND', 'Invoice not found', 404);
      }

      const invoice = invoiceRes.rows[0];
      if (invoice.status === 'void') {
        throw new DomainServiceError(
          'INVOICE_VOID',
          'Cannot record payment against a void invoice',
          409,
        );
      }

      const paidSumRes = await tx.query<{paid_total: string}>(
        `SELECT COALESCE(SUM(amount_paid), 0)::text AS paid_total
         FROM payments
         WHERE invoice_id = $1 AND status = 'confirmed'`,
        [input.invoiceId],
      );

      const totalDue = BigInt(invoice.total_due);
      const alreadyPaid = BigInt(paidSumRes.rows[0].paid_total);
      const paymentAmount = BigInt(input.amountPaid);

      if (alreadyPaid + paymentAmount > totalDue) {
        throw new DomainServiceError(
          'PAYMENT_EXCEEDS_BALANCE',
          'Payment amount exceeds remaining invoice balance',
          400,
        );
      }

      const paymentRes = await tx.query<{
        id: string;
        invoice_id: string;
        amount_paid: string;
        tracking_code: string;
        status: string;
      }>(
        `INSERT INTO payments (
          invoice_id, amount_paid, currency_code, payment_method,
          tracking_code, status, paid_at, recorded_by_user_id, notes
        ) VALUES ($1, $2, 'IRR', $3, $4, 'confirmed', COALESCE($5::timestamptz, NOW()), $6, $7)
        RETURNING id, invoice_id, amount_paid::text, tracking_code, status`,
        [
          input.invoiceId,
          input.amountPaid,
          input.paymentMethod,
          input.trackingCode,
          input.paidAt ?? null,
          actor.userId,
          input.notes ?? null,
        ],
      );

      const newPaidTotal = alreadyPaid + paymentAmount;
      const nextInvoiceStatus = newPaidTotal === totalDue ? 'paid' : 'partial';

      await tx.query(
        'UPDATE invoices SET status = $1, updated_at = NOW() WHERE id = $2',
        [nextInvoiceStatus, input.invoiceId],
      );

      await emitAuditLog(
        tx,
        actor,
        'payment.recorded',
        'payments',
        paymentRes.rows[0].id,
        {
          invoiceId: input.invoiceId,
          amountPaid: input.amountPaid,
          nextInvoiceStatus,
        },
      );

      return {
        ...paymentRes.rows[0],
        invoiceStatus: nextInvoiceStatus,
      };
    },
  );
}

export async function listStudentInvoices(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  studentId: string,
) {
  if (
    actor.role !== 'admin' &&
    actor.role !== 'finance' &&
    actor.role !== 'parent'
  ) {
    throw new DomainServiceError(
      'FORBIDDEN_FINANCE_READ',
      'Role is isolated from financial records',
      403,
    );
  }

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      if (actor.role === 'parent') {
        await assertGuardianLinked(tx, actor.userId, studentId, true);
      }

      const res = await tx.query<{
        id: string;
        invoice_number: string;
        student_id: string;
        total_due: string;
        currency_code: string;
        status: string;
        due_date: string;
      }>(
        `SELECT id, invoice_number, student_id, total_due::text, currency_code, status, due_date::text
         FROM invoices
         WHERE student_id = $1
         ORDER BY due_date ASC`,
        [studentId],
      );

      return res.rows;
    },
  );
}

export async function createNotification(
  db: PgDatabaseHandle,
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

  const input = parseOrThrow(createNotificationSchema, rawInput);

  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
    },
    async (tx) => {
      const notificationId = crypto.randomUUID();
      await tx.query(
        `INSERT INTO notifications (
          id, recipient_user_id, category, title_key, message_payload, action_url
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          notificationId,
          input.recipientUserId,
          input.category,
          input.titleKey,
          JSON.stringify(input.messagePayload),
          input.actionUrl ?? null,
        ],
      );

      return {
        id: notificationId,
        recipient_user_id: input.recipientUserId,
        category: input.category,
        title_key: input.titleKey,
        is_read: false,
      };
    },
  );
}

export async function markNotificationRead(
  db: PgDatabaseHandle,
  actor: ServiceActor,
  notificationId: string,
) {
  return withActorTransaction(
    db,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: actor.enforceAppRole ?? null,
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
          'Notification does not exist for current user',
          404,
        );
      }

      return res.rows[0];
    },
  );
}
