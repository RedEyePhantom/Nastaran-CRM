import crypto from 'node:crypto';
import {z} from 'zod';
import {SECURITY_POLICY, type SystemRole} from '../../config/security.ts';
import type {AuthStore, UserRecord} from '../../db/authStore.ts';
import {ensureApplicationRole, runMigrations} from '../../db/migrator.ts';
import {withActorTransaction, type PgDatabaseHandle} from '../../db/pgClient.ts';
import {hashPassword, redactMetadata} from '../../utils/crypto.ts';
import {assignCounselor, DomainServiceError} from '../core/coreDataService.ts';

export interface AdminActor {
  userId: string;
  role: SystemRole;
  ipAddress?: string | null;
  correlationId?: string;
}

const phoneSchema = z
  .string()
  .trim()
  .regex(/^09\d{9}$/);

const usernameSchema = z
  .string()
  .trim()
  .min(4)
  .max(64)
  .regex(/^[a-zA-Z0-9._-]+$/);

const createStudentWorkflowSchema = z
  .object({
    firstName: z.string().trim().min(2).max(100),
    lastName: z.string().trim().min(2).max(100),
    username: usernameSchema,
    phone: phoneSchema,
    password: z.string().min(SECURITY_POLICY.minPasswordLength).max(128),
    studentCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{3,24}$/),
    academicYearId: z.string().uuid(),
    gradeLevelId: z.string().uuid(),
    schoolName: z.string().trim().max(150).nullable().optional(),
    targetMajor: z.string().trim().max(120).nullable().optional(),
    enrollmentStatus: z
      .enum(['active', 'paused', 'graduated', 'withdrawn'])
      .default('active'),
    dailyStudyGoalMinutes: z.number().int().min(0).max(960).default(360),
    counselorUserId: z.string().uuid().nullable().optional(),
    guardian: z
      .object({
        firstName: z.string().trim().min(2).max(100),
        lastName: z.string().trim().min(2).max(100),
        username: usernameSchema,
        phone: phoneSchema,
        password: z.string().min(SECURITY_POLICY.minPasswordLength).max(128),
        relationshipType: z.enum(['father', 'mother', 'legal_guardian']),
        canViewFinance: z.boolean().default(true),
        occupation: z.string().trim().max(120).nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();

const updateStudentWorkflowSchema = z
  .object({
    firstName: z.string().trim().min(2).max(100),
    lastName: z.string().trim().min(2).max(100),
    phone: phoneSchema,
    gradeLevelId: z.string().uuid(),
    schoolName: z.string().trim().max(150).nullable().optional(),
    targetMajor: z.string().trim().max(120).nullable().optional(),
    enrollmentStatus: z.enum(['active', 'paused', 'graduated', 'withdrawn']),
    dailyStudyGoalMinutes: z.number().int().min(0).max(960),
  })
  .strict();

const createCounselorWorkflowSchema = z
  .object({
    firstName: z.string().trim().min(2).max(100),
    lastName: z.string().trim().min(2).max(100),
    username: usernameSchema,
    phone: phoneSchema,
    password: z.string().min(SECURITY_POLICY.minPasswordLength).max(128),
    nationalId: z
      .string()
      .trim()
      .regex(/^[0-9]{10}$/)
      .nullable()
      .optional(),
    specialtyTrack: z.enum([
      'math_physics',
      'experimental_science',
      'humanities',
      'general',
    ]),
    maxCapacity: z.number().int().min(1).max(200).default(25),
    bio: z.string().trim().max(1500).nullable().optional(),
  })
  .strict();

const updateCounselorWorkflowSchema = z
  .object({
    firstName: z.string().trim().min(2).max(100),
    lastName: z.string().trim().min(2).max(100),
    phone: phoneSchema,
    nationalId: z
      .string()
      .trim()
      .regex(/^[0-9]{10}$/)
      .nullable()
      .optional(),
    specialtyTrack: z.enum([
      'math_physics',
      'experimental_science',
      'humanities',
      'general',
    ]),
    maxCapacity: z.number().int().min(1).max(200),
    bio: z.string().trim().max(1500).nullable().optional(),
  })
  .strict();

const assignCounselorBodySchema = z
  .object({
    studentId: z.string().uuid(),
    counselorUserId: z.string().uuid(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

const unassignCounselorBodySchema = z
  .object({
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

const updateStaffIdentitySchema = z
  .object({
    firstName: z.string().trim().min(2).max(100),
    lastName: z.string().trim().min(2).max(100),
    phone: phoneSchema,
  })
  .strict();

function assertAdminOrSupervisor(actor: AdminActor): void {
  if (actor.role !== 'admin' && actor.role !== 'supervisor') {
    throw new DomainServiceError(
      'FORBIDDEN_ADMIN_ACCESS',
      'Administrative privileges required',
      403,
    );
  }
}

export async function seedAcademicCatalogs(pgDb: PgDatabaseHandle): Promise<void> {
  await pgDb.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO academic_years (code, start_date, end_date, is_active)
       VALUES ('1405-1406', '2026-03-21', '2027-03-20', TRUE)
       ON CONFLICT (code) DO NOTHING`,
    );

    const activeYear = await tx.query<{id: string}>(
      'SELECT id FROM academic_years WHERE is_active = TRUE LIMIT 1',
    );
    const activeYearId = activeYear.rows[0]?.id ?? null;

    const grades: Array<[string, string, number]> = [
      ['grade_10_math', 'math_physics', 10],
      ['grade_10_exp', 'experimental_science', 11],
      ['grade_10_hum', 'humanities', 12],
      ['grade_11_math', 'math_physics', 20],
      ['grade_11_exp', 'experimental_science', 21],
      ['grade_11_hum', 'humanities', 22],
      ['grade_12_math', 'math_physics', 30],
      ['grade_12_exp', 'experimental_science', 31],
      ['grade_12_hum', 'humanities', 32],
      ['graduate_konkur', 'general', 40],
    ];

    for (const [code, track, sortOrder] of grades) {
      await tx.query(
        `INSERT INTO grade_levels (code, track, sort_order)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO NOTHING`,
        [code, track, sortOrder],
      );
    }

    const subjects: Array<[string, string, boolean]> = [
      ['calculus', 'math_physics', true],
      ['geometry_discrete', 'math_physics', true],
      ['physics', 'math_physics', true],
      ['chemistry', 'experimental_science', true],
      ['biology', 'experimental_science', true],
      ['philosophy_logic', 'humanities', true],
      ['social_economics', 'humanities', true],
      ['persian_lit', 'general', false],
      ['arabic', 'general', false],
      ['islamic_studies', 'general', false],
      ['english', 'general', false],
    ];

    for (const [code, track, isSpecialized] of subjects) {
      await tx.query(
        `INSERT INTO subjects (code, track, is_specialized, is_active)
         VALUES ($1, $2, $3, TRUE)
         ON CONFLICT (code) DO NOTHING`,
        [code, track, isSpecialized],
      );
    }

    const existingSettings = await tx.query<{id: string}>(
      'SELECT id FROM organization_settings LIMIT 1',
    );
    if (existingSettings.rows.length === 0) {
      await tx.query(
        `INSERT INTO organization_settings (brand_name, active_academic_year_id, default_currency)
         VALUES ('NASTARAN', $1, 'IRR')`,
        [activeYearId],
      );
    }
  });
}

export async function syncAuthUsersToPg(
  authStore: AuthStore,
  pgDb: PgDatabaseHandle,
): Promise<void> {
  const users = authStore.listUsersForPgSync();
  if (users.length === 0) {
    return;
  }

  await withActorTransaction(
    pgDb,
    {systemContext: 'auth', enforceAppRole: 'nastaran_app'},
    async (tx) => {
      for (const user of users) {
        await tx.query(
          `INSERT INTO users (
            id, username, phone, password_hash, first_name, last_name,
            role_code, status, failed_login_count, locked_until, last_login_at, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz, $12::timestamptz)
          ON CONFLICT (id) DO UPDATE SET
            username = EXCLUDED.username,
            phone = EXCLUDED.phone,
            password_hash = EXCLUDED.password_hash,
            first_name = EXCLUDED.first_name,
            last_name = EXCLUDED.last_name,
            role_code = EXCLUDED.role_code,
            status = EXCLUDED.status,
            failed_login_count = EXCLUDED.failed_login_count,
            locked_until = EXCLUDED.locked_until,
            last_login_at = EXCLUDED.last_login_at,
            updated_at = NOW()`,
          [
            user.id,
            user.username,
            user.phone,
            user.passwordHash,
            user.firstName,
            user.lastName,
            user.role,
            user.status,
            user.failedLoginCount,
            user.lockedUntil,
            user.lastLoginAt,
            user.createdAt,
          ],
        );
      }
    },
  );
}

export async function initializeAdminPostgres(
  authStore: AuthStore,
  pgDb: PgDatabaseHandle,
): Promise<void> {
  await runMigrations(pgDb);
  await ensureApplicationRole(pgDb, 'nastaran_app');
  await seedAcademicCatalogs(pgDb);
  await syncAuthUsersToPg(authStore, pgDb);
}

export async function getCatalogs(
  pgDb: PgDatabaseHandle,
  actor: AdminActor,
) {
  assertAdminOrSupervisor(actor);
  return withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const [years, grades] = await Promise.all([
        tx.query<{
          id: string;
          code: string;
          start_date: string;
          end_date: string;
          is_active: boolean;
        }>(
          `SELECT id, code, start_date::text, end_date::text, is_active
           FROM academic_years
           ORDER BY start_date DESC`,
        ),
        tx.query<{
          id: string;
          code: string;
          track: string;
          sort_order: number;
        }>(
          `SELECT id, code, track, sort_order
           FROM grade_levels
           ORDER BY sort_order ASC`,
        ),
      ]);

      return {
        academicYears: years.rows.map((y) => ({
          id: y.id,
          code: y.code,
          startDate: y.start_date,
          endDate: y.end_date,
          isActive: y.is_active,
        })),
        gradeLevels: grades.rows.map((g) => ({
          id: g.id,
          code: g.code,
          track: g.track,
          sortOrder: g.sort_order,
        })),
      };
    },
  );
}

export async function getManagementDashboard(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
) {
  assertAdminOrSupervisor(actor);
  await syncAuthUsersToPg(authStore, pgDb);

  const scopedUsers = authStore.listUsersScoped({
    userId: actor.userId,
    role: actor.role,
  });

  const pgStats = await withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const studentStats = await tx.query<{
        total: string;
        active: string;
        paused: string;
        graduated: string;
        withdrawn: string;
        unassigned: string;
      }>(
        `SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE s.enrollment_status = 'active')::text AS active,
          COUNT(*) FILTER (WHERE s.enrollment_status = 'paused')::text AS paused,
          COUNT(*) FILTER (WHERE s.enrollment_status = 'graduated')::text AS graduated,
          COUNT(*) FILTER (WHERE s.enrollment_status = 'withdrawn')::text AS withdrawn,
          COUNT(*) FILTER (
            WHERE s.enrollment_status = 'active' AND NOT EXISTS (
              SELECT 1 FROM counselor_assignments ca
              WHERE ca.student_id = s.id AND ca.is_active = TRUE
            )
          )::text AS unassigned
         FROM students s
         WHERE s.deleted_at IS NULL`,
      );

      const counselorWorkload = await tx.query<{
        user_id: string;
        first_name: string;
        last_name: string;
        status: string;
        specialty_track: string | null;
        max_capacity: number | null;
        active_count: string;
      }>(
        `SELECT
          u.id AS user_id,
          u.first_name,
          u.last_name,
          u.status,
          p.specialty_track,
          p.max_capacity,
          COUNT(ca.id)::text AS active_count
         FROM users u
         LEFT JOIN profiles p ON p.user_id = u.id AND p.deleted_at IS NULL
         LEFT JOIN counselor_assignments ca ON ca.counselor_user_id = u.id AND ca.is_active = TRUE
         WHERE u.role_code = 'counselor' AND u.deleted_at IS NULL
         GROUP BY u.id, u.first_name, u.last_name, u.status, p.specialty_track, p.max_capacity
         ORDER BY COUNT(ca.id) DESC, u.first_name ASC`,
      );

      const recentAssignments = await tx.query<{
        id: string;
        student_id: string;
        student_code: string;
        student_name: string;
        counselor_name: string;
        assigned_at: string;
        is_active: boolean;
      }>(
        `SELECT
          ca.id,
          s.id AS student_id,
          s.student_code,
          (su.first_name || ' ' || su.last_name) AS student_name,
          (cu.first_name || ' ' || cu.last_name) AS counselor_name,
          ca.assigned_at::text,
          ca.is_active
         FROM counselor_assignments ca
         INNER JOIN students s ON s.id = ca.student_id
         INNER JOIN users su ON su.id = s.user_id
         INNER JOIN users cu ON cu.id = ca.counselor_user_id
         ORDER BY ca.assigned_at DESC
         LIMIT 6`,
      );

      return {
        students: studentStats.rows[0],
        counselors: counselorWorkload.rows,
        recentAssignments: recentAssignments.rows,
      };
    },
  );

  const byRole: Record<string, number> = {
    admin: 0,
    supervisor: 0,
    counselor: 0,
    student: 0,
    parent: 0,
    finance: 0,
  };
  let staffActive = 0;
  let staffSuspended = 0;
  let staffLocked = 0;

  for (const u of scopedUsers) {
    byRole[u.role] = (byRole[u.role] ?? 0) + 1;
    if (u.status === 'active') staffActive += 1;
    else if (u.status === 'suspended') staffSuspended += 1;
    else if (u.status === 'locked') staffLocked += 1;
  }

  let totalCapacity = 0;
  let assignedCount = 0;
  let activeCounselors = 0;

  const counselorSummaries = pgStats.counselors.map((c) => {
    const cap = c.max_capacity ?? 25;
    const count = Number(c.active_count);
    if (c.status === 'active') {
      activeCounselors += 1;
      totalCapacity += cap;
    }
    assignedCount += count;
    return {
      userId: c.user_id,
      fullName: `${c.first_name} ${c.last_name}`,
      status: c.status,
      specialtyTrack: c.specialty_track ?? 'general',
      maxCapacity: cap,
      activeCount: count,
    };
  });

  const utilizationPercent =
    totalCapacity > 0
      ? Math.min(100, Math.round((assignedCount / totalCapacity) * 100))
      : 0;

  const recentActivity =
    actor.role === 'admin'
      ? await listAdminActivity(pgDb, authStore, actor, {limit: 8})
      : [];

  return {
    students: {
      total: Number(pgStats.students?.total ?? '0'),
      active: Number(pgStats.students?.active ?? '0'),
      paused: Number(pgStats.students?.paused ?? '0'),
      graduated: Number(pgStats.students?.graduated ?? '0'),
      withdrawn: Number(pgStats.students?.withdrawn ?? '0'),
      unassigned: Number(pgStats.students?.unassigned ?? '0'),
    },
    counselors: {
      total: counselorSummaries.length,
      active: activeCounselors,
      totalCapacity,
      assignedCount,
      utilizationPercent,
      items: counselorSummaries,
    },
    staff: {
      total: scopedUsers.length,
      active: staffActive,
      suspended: staffSuspended,
      locked: staffLocked,
      byRole,
    },
    recentAssignments: pgStats.recentAssignments.map((row) => ({
      id: row.id,
      studentId: row.student_id,
      studentCode: row.student_code,
      studentName: row.student_name,
      counselorName: row.counselor_name,
      assignedAt: row.assigned_at,
      isActive: row.is_active,
    })),
    recentActivity,
  };
}

export async function listStudentsAdmin(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  filters: {
    q?: string;
    status?: string;
    gradeLevelId?: string;
    assignmentState?: string;
  } = {},
) {
  assertAdminOrSupervisor(actor);
  await syncAuthUsersToPg(authStore, pgDb);

  const rows = await withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const conditions: string[] = ['s.deleted_at IS NULL'];
      const params: unknown[] = [];

      if (filters.status && filters.status !== 'all') {
        params.push(filters.status);
        conditions.push(`s.enrollment_status = $${params.length}`);
      }

      if (filters.gradeLevelId && filters.gradeLevelId !== 'all') {
        params.push(filters.gradeLevelId);
        conditions.push(`s.grade_level_id = $${params.length}`);
      }

      if (filters.assignmentState === 'assigned') {
        conditions.push('ca.id IS NOT NULL');
      } else if (filters.assignmentState === 'unassigned') {
        conditions.push('ca.id IS NULL');
      }

      if (filters.q && filters.q.trim()) {
        params.push(`%${filters.q.trim().toLowerCase()}%`);
        const p = `$${params.length}`;
        conditions.push(
          `(LOWER(u.first_name || ' ' || u.last_name) LIKE ${p}
            OR LOWER(u.username) LIKE ${p}
            OR LOWER(s.student_code) LIKE ${p}
            OR LOWER(COALESCE(s.school_name, '')) LIKE ${p}
            OR LOWER(COALESCE(s.target_major, '')) LIKE ${p}
            OR u.phone LIKE ${p})`,
        );
      }

      const res = await tx.query<{
        id: string;
        user_id: string;
        student_code: string;
        first_name: string;
        last_name: string;
        username: string;
        phone: string;
        account_status: string;
        academic_year_id: string;
        academic_year_code: string;
        grade_level_id: string;
        grade_level_code: string;
        track: string;
        school_name: string | null;
        target_major: string | null;
        enrollment_status: string;
        daily_study_goal_minutes: number;
        enrollment_date: string;
        counselor_user_id: string | null;
        counselor_name: string | null;
        guardian_name: string | null;
        guardian_phone: string | null;
        guardian_relationship: string | null;
      }>(
        `SELECT
          s.id,
          s.user_id,
          s.student_code,
          u.first_name,
          u.last_name,
          u.username,
          u.phone,
          u.status AS account_status,
          s.academic_year_id,
          ay.code AS academic_year_code,
          s.grade_level_id,
          gl.code AS grade_level_code,
          gl.track,
          s.school_name,
          s.target_major,
          s.enrollment_status,
          s.daily_study_goal_minutes,
          s.enrollment_date::text,
          ca.counselor_user_id,
          CASE WHEN cu.id IS NOT NULL THEN (cu.first_name || ' ' || cu.last_name) ELSE NULL END AS counselor_name,
          CASE WHEN gu.id IS NOT NULL THEN (gu.first_name || ' ' || gu.last_name) ELSE NULL END AS guardian_name,
          gu.phone AS guardian_phone,
          sg.relationship_type AS guardian_relationship
         FROM students s
         INNER JOIN users u ON u.id = s.user_id
         INNER JOIN academic_years ay ON ay.id = s.academic_year_id
         INNER JOIN grade_levels gl ON gl.id = s.grade_level_id
         LEFT JOIN counselor_assignments ca ON ca.student_id = s.id AND ca.is_active = TRUE
         LEFT JOIN users cu ON cu.id = ca.counselor_user_id
         LEFT JOIN LATERAL (
           SELECT sg2.guardian_id, sg2.relationship_type
           FROM student_guardians sg2
           WHERE sg2.student_id = s.id
           ORDER BY sg2.is_primary_contact DESC, sg2.created_at ASC
           LIMIT 1
         ) sg ON TRUE
         LEFT JOIN guardians g ON g.id = sg.guardian_id
         LEFT JOIN users gu ON gu.id = g.user_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY s.created_at DESC`,
        params,
      );

      return res.rows;
    },
  );

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    studentCode: r.student_code,
    firstName: r.first_name,
    lastName: r.last_name,
    username: r.username,
    phone: r.phone,
    accountStatus: r.account_status,
    academicYearId: r.academic_year_id,
    academicYearCode: r.academic_year_code,
    gradeLevelId: r.grade_level_id,
    gradeLevelCode: r.grade_level_code,
    track: r.track,
    schoolName: r.school_name,
    targetMajor: r.target_major,
    enrollmentStatus: r.enrollment_status,
    dailyStudyGoalMinutes: r.daily_study_goal_minutes,
    enrollmentDate: r.enrollment_date,
    counselorUserId: r.counselor_user_id,
    counselorName: r.counselor_name,
    guardianName: r.guardian_name,
    guardianPhone: r.guardian_phone,
    guardianRelationship: r.guardian_relationship,
  }));
}

export async function enrollStudentWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  rawInput: unknown,
) {
  assertAdminOrSupervisor(actor);
  const parsed = createStudentWorkflowSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid student payload',
      400,
    );
  }
  const input = parsed.data;

  if (
    input.guardian &&
    (input.guardian.username.toLowerCase() === input.username.toLowerCase() ||
      input.guardian.phone === input.phone)
  ) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      'Guardian username and phone must differ from student credentials',
      400,
    );
  }

  await syncAuthUsersToPg(authStore, pgDb);

  const codeCheck = await pgDb.query<{id: string}>(
    'SELECT id FROM students WHERE student_code = $1 LIMIT 1',
    [input.studentCode],
  );
  if (codeCheck.rows.length > 0) {
    throw new DomainServiceError(
      'STUDENT_CODE_CONFLICT',
      'Student code is already registered',
      409,
    );
  }

  const studentPassHash = await hashPassword(input.password);
  const guardianPassHash = input.guardian
    ? await hashPassword(input.guardian.password)
    : null;

  const createdUserIds: string[] = [];
  let createdStudentUser: UserRecord;
  let createdGuardianUser: UserRecord | null = null;

  try {
    createdStudentUser = authStore.createUserScoped(
      {userId: actor.userId, role: actor.role},
      {
        username: input.username,
        phone: input.phone,
        firstName: input.firstName,
        lastName: input.lastName,
        role: 'student',
        passwordHash: studentPassHash,
      },
    );
    createdUserIds.push(createdStudentUser.id);

    if (input.guardian && guardianPassHash) {
      createdGuardianUser = authStore.createUserScoped(
        {userId: actor.userId, role: actor.role},
        {
          username: input.guardian.username,
          phone: input.guardian.phone,
          firstName: input.guardian.firstName,
          lastName: input.guardian.lastName,
          role: 'parent',
          passwordHash: guardianPassHash,
        },
      );
      createdUserIds.push(createdGuardianUser.id);
    }

    await syncAuthUsersToPg(authStore, pgDb);

    const createdStudentId = await withActorTransaction(
      pgDb,
      {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
      async (tx) => {
        const studentRow = await tx.query<{id: string}>(
          `INSERT INTO students (
            user_id, student_code, academic_year_id, grade_level_id,
            school_name, target_major, enrollment_status, daily_study_goal_minutes
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          RETURNING id`,
          [
            createdStudentUser.id,
            input.studentCode,
            input.academicYearId,
            input.gradeLevelId,
            input.schoolName ?? null,
            input.targetMajor ?? null,
            input.enrollmentStatus,
            input.dailyStudyGoalMinutes,
          ],
        );

        const studentId = studentRow.rows[0].id;

        if (input.guardian && createdGuardianUser) {
          const guardianRow = await tx.query<{id: string}>(
            `INSERT INTO guardians (user_id, occupation)
             VALUES ($1, $2)
             RETURNING id`,
            [createdGuardianUser.id, input.guardian.occupation ?? null],
          );

          await tx.query(
            `INSERT INTO student_guardians (
              student_id, guardian_id, relationship_type, is_primary_contact, can_view_finance
            ) VALUES ($1, $2, $3, TRUE, $4)`,
            [
              studentId,
              guardianRow.rows[0].id,
              input.guardian.relationshipType,
              input.guardian.canViewFinance,
            ],
          );
        }

        if (input.counselorUserId) {
          const cnsCheck = await tx.query<{
            role_code: string;
            status: string;
            max_capacity: number | null;
            active_count: string;
          }>(
            `SELECT
              u.role_code,
              u.status,
              (SELECT p.max_capacity FROM profiles p WHERE p.user_id = u.id LIMIT 1) AS max_capacity,
              (SELECT COUNT(*)::text FROM counselor_assignments ca WHERE ca.counselor_user_id = u.id AND ca.is_active = TRUE) AS active_count
             FROM users u
             WHERE u.id = $1 AND u.deleted_at IS NULL
             LIMIT 1`,
            [input.counselorUserId],
          );

          if (
            cnsCheck.rows.length === 0 ||
            cnsCheck.rows[0].role_code !== 'counselor' ||
            cnsCheck.rows[0].status !== 'active'
          ) {
            throw new DomainServiceError(
              'INVALID_COUNSELOR',
              'Selected counselor is not active',
              400,
            );
          }

          const cap = cnsCheck.rows[0].max_capacity;
          if (cap !== null && Number(cnsCheck.rows[0].active_count) >= cap) {
            throw new DomainServiceError(
              'COUNSELOR_AT_CAPACITY',
              'Selected counselor has reached maximum capacity',
              409,
            );
          }

          await tx.query(
            `INSERT INTO counselor_assignments (
              student_id, counselor_user_id, assigned_by_user_id, is_active, notes
            ) VALUES ($1, $2, $3, TRUE, 'Initial enrollment assignment')`,
            [studentId, input.counselorUserId, actor.userId],
          );
        }

        const correlationId = actor.correlationId ?? crypto.randomUUID();
        await tx.query(
          `INSERT INTO audit_logs (
            actor_user_id, action, target_entity, target_record_id, correlation_id, ip_address, metadata
          ) VALUES ($1, 'student.enrolled', 'students', $2, $3, $4, $5::jsonb)`,
          [
            actor.userId,
            studentId,
            correlationId,
            actor.ipAddress ?? null,
            JSON.stringify(
              redactMetadata({
                studentCode: input.studentCode,
                studentUserId: createdStudentUser.id,
                hasGuardian: Boolean(createdGuardianUser),
                initialCounselorUserId: input.counselorUserId ?? null,
              }),
            ),
          ],
        );

        return studentId;
      },
    );

    const list = await listStudentsAdmin(pgDb, authStore, actor);
    const created = list.find((s) => s.id === createdStudentId);
    if (!created) {
      throw new Error('Enrolled student could not be reloaded');
    }
    return created;
  } catch (error) {
    for (const uid of createdUserIds) {
      authStore.rollbackCreatedUser(uid);
      await pgDb.query('DELETE FROM users WHERE id = $1', [uid]).catch(() => {});
    }
    throw error;
  }
}

export async function updateStudentWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  studentId: string,
  rawInput: unknown,
) {
  assertAdminOrSupervisor(actor);
  if (!z.string().uuid().safeParse(studentId).success) {
    throw new DomainServiceError('VALIDATION_ERROR', 'Invalid student ID', 400);
  }

  const parsed = updateStudentWorkflowSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid student update payload',
      400,
    );
  }
  const input = parsed.data;

  await syncAuthUsersToPg(authStore, pgDb);

  const studentLookup = await withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) =>
      tx.query<{id: string; user_id: string}>(
        'SELECT id, user_id FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
        [studentId],
      ),
  );

  if (studentLookup.rows.length === 0) {
    throw new DomainServiceError('STUDENT_NOT_FOUND', 'Student not found', 404);
  }

  const targetUserId = studentLookup.rows[0].user_id;
  authStore.updateUserIdentityScoped(
    {userId: actor.userId, role: actor.role},
    targetUserId,
    {
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
    },
  );

  await syncAuthUsersToPg(authStore, pgDb);

  await withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) => {
      await tx.query(
        `UPDATE students
         SET grade_level_id = $1,
             school_name = $2,
             target_major = $3,
             enrollment_status = $4,
             daily_study_goal_minutes = $5,
             updated_at = NOW()
         WHERE id = $6`,
        [
          input.gradeLevelId,
          input.schoolName ?? null,
          input.targetMajor ?? null,
          input.enrollmentStatus,
          input.dailyStudyGoalMinutes,
          studentId,
        ],
      );

      await tx.query(
        `INSERT INTO audit_logs (
          actor_user_id, action, target_entity, target_record_id, correlation_id, ip_address, metadata
        ) VALUES ($1, 'student.updated', 'students', $2, $3, $4, $5::jsonb)`,
        [
          actor.userId,
          studentId,
          actor.correlationId ?? crypto.randomUUID(),
          actor.ipAddress ?? null,
          JSON.stringify(
            redactMetadata({
              studentId,
              enrollmentStatus: input.enrollmentStatus,
              gradeLevelId: input.gradeLevelId,
              dailyStudyGoalMinutes: input.dailyStudyGoalMinutes,
            }),
          ),
        ],
      );
    },
  );

  const list = await listStudentsAdmin(pgDb, authStore, actor);
  return list.find((s) => s.id === studentId)!;
}

export async function getStudentProfileHistory(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  studentId: string,
) {
  assertAdminOrSupervisor(actor);
  if (!z.string().uuid().safeParse(studentId).success) {
    throw new DomainServiceError('VALIDATION_ERROR', 'Invalid student ID', 400);
  }

  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const studentRes = await tx.query<{
        id: string;
        user_id: string;
        student_code: string;
        first_name: string;
        last_name: string;
        username: string;
        phone: string;
        account_status: string;
        academic_year_code: string;
        grade_level_code: string;
        track: string;
        school_name: string | null;
        target_major: string | null;
        enrollment_status: string;
        daily_study_goal_minutes: number;
        enrollment_date: string;
        created_at: string;
      }>(
        `SELECT
          s.id, s.user_id, s.student_code,
          u.first_name, u.last_name, u.username, u.phone, u.status AS account_status,
          ay.code AS academic_year_code,
          gl.code AS grade_level_code, gl.track,
          s.school_name, s.target_major, s.enrollment_status,
          s.daily_study_goal_minutes, s.enrollment_date::text, s.created_at::text
         FROM students s
         INNER JOIN users u ON u.id = s.user_id
         INNER JOIN academic_years ay ON ay.id = s.academic_year_id
         INNER JOIN grade_levels gl ON gl.id = s.grade_level_id
         WHERE s.id = $1 AND s.deleted_at IS NULL
         LIMIT 1`,
        [studentId],
      );

      if (studentRes.rows.length === 0) {
        throw new DomainServiceError('STUDENT_NOT_FOUND', 'Student not found', 404);
      }

      const student = studentRes.rows[0];

      const [guardiansRes, assignmentsRes, countsRes] = await Promise.all([
        tx.query<{
          guardian_id: string;
          first_name: string;
          last_name: string;
          phone: string;
          relationship_type: string;
          can_view_finance: boolean;
          occupation: string | null;
        }>(
          `SELECT
            g.id AS guardian_id,
            u.first_name, u.last_name, u.phone,
            sg.relationship_type, sg.can_view_finance, g.occupation
           FROM student_guardians sg
           INNER JOIN guardians g ON g.id = sg.guardian_id
           INNER JOIN users u ON u.id = g.user_id
           WHERE sg.student_id = $1
           ORDER BY sg.is_primary_contact DESC, sg.created_at ASC`,
          [studentId],
        ),
        tx.query<{
          id: string;
          counselor_user_id: string;
          counselor_name: string;
          assigned_by_name: string;
          assigned_at: string;
          unassigned_at: string | null;
          is_active: boolean;
          notes: string | null;
        }>(
          `SELECT
            ca.id,
            ca.counselor_user_id,
            (cu.first_name || ' ' || cu.last_name) AS counselor_name,
            (au.first_name || ' ' || au.last_name) AS assigned_by_name,
            ca.assigned_at::text,
            ca.unassigned_at::text,
            ca.is_active,
            ca.notes
           FROM counselor_assignments ca
           INNER JOIN users cu ON cu.id = ca.counselor_user_id
           INNER JOIN users au ON au.id = ca.assigned_by_user_id
           WHERE ca.student_id = $1
           ORDER BY ca.assigned_at DESC`,
          [studentId],
        ),
        tx.query<{
          study_plans: string;
          study_logs: string;
          exam_scores: string;
          interactions: string;
        }>(
          `SELECT
            (SELECT COUNT(*)::text FROM study_plans WHERE student_id = $1) AS study_plans,
            (SELECT COUNT(*)::text FROM study_logs WHERE student_id = $1) AS study_logs,
            (SELECT COUNT(*)::text FROM exam_scores WHERE student_id = $1) AS exam_scores,
            (SELECT COUNT(*)::text FROM interactions WHERE student_id = $1) AS interactions`,
          [studentId],
        ),
      ]);

      /* Audit timeline is read by admin from PG audit_logs; supervisors receive student assignment lifecycle timeline */
      let timeline: Array<{
        id: string;
        action: string;
        actorName: string | null;
        createdAt: string;
        details: string | null;
      }> = [];

      if (actor.role === 'admin') {
        const auditRows = await tx.query<{
          id: string;
          action: string;
          actor_name: string | null;
          created_at: string;
          metadata: Record<string, unknown>;
        }>(
          `SELECT
            al.id,
            al.action,
            CASE WHEN au.id IS NOT NULL THEN (au.first_name || ' ' || au.last_name) ELSE NULL END AS actor_name,
            al.created_at::text,
            al.metadata
           FROM audit_logs al
           LEFT JOIN users au ON au.id = al.actor_user_id
           WHERE al.target_record_id = $1
              OR al.target_record_id = $2
              OR al.metadata->>'studentId' = $1
           ORDER BY al.created_at DESC
           LIMIT 50`,
          [studentId, student.user_id],
        );

        timeline = auditRows.rows.map((row) => ({
          id: row.id,
          action: row.action,
          actorName: row.actor_name,
          createdAt: row.created_at,
          details:
            typeof row.metadata?.notes === 'string'
              ? row.metadata.notes
              : typeof row.metadata?.enrollmentStatus === 'string'
                ? row.metadata.enrollmentStatus
                : null,
        }));
      } else {
        timeline = assignmentsRes.rows.map((row) => ({
          id: row.id,
          action: row.is_active ? 'counselor.assigned' : 'counselor.reassigned',
          actorName: row.assigned_by_name,
          createdAt: row.assigned_at,
          details: row.notes,
        }));
      }

      return {
        student: {
          id: student.id,
          userId: student.user_id,
          studentCode: student.student_code,
          firstName: student.first_name,
          lastName: student.last_name,
          username: student.username,
          phone: student.phone,
          accountStatus: student.account_status,
          academicYearCode: student.academic_year_code,
          gradeLevelCode: student.grade_level_code,
          track: student.track,
          schoolName: student.school_name,
          targetMajor: student.target_major,
          enrollmentStatus: student.enrollment_status,
          dailyStudyGoalMinutes: student.daily_study_goal_minutes,
          enrollmentDate: student.enrollment_date,
          createdAt: student.created_at,
        },
        guardians: guardiansRes.rows.map((g) => ({
          guardianId: g.guardian_id,
          fullName: `${g.first_name} ${g.last_name}`,
          phone: g.phone,
          relationshipType: g.relationship_type,
          canViewFinance: g.can_view_finance,
          occupation: g.occupation,
        })),
        assignments: assignmentsRes.rows.map((a) => ({
          id: a.id,
          counselorUserId: a.counselor_user_id,
          counselorName: a.counselor_name,
          assignedByName: a.assigned_by_name,
          assignedAt: a.assigned_at,
          unassignedAt: a.unassigned_at,
          isActive: a.is_active,
          notes: a.notes,
        })),
        metrics: {
          studyPlansCount: Number(countsRes.rows[0]?.study_plans ?? '0'),
          studyLogsCount: Number(countsRes.rows[0]?.study_logs ?? '0'),
          examScoresCount: Number(countsRes.rows[0]?.exam_scores ?? '0'),
          interactionsCount: Number(countsRes.rows[0]?.interactions ?? '0'),
        },
        timeline,
      };
    },
  );
}

export async function listCounselorsAdmin(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  filters: {
    q?: string;
    specialtyTrack?: string;
    status?: string;
  } = {},
) {
  assertAdminOrSupervisor(actor);
  await syncAuthUsersToPg(authStore, pgDb);

  const rows = await withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const conditions: string[] = ["u.role_code = 'counselor'", 'u.deleted_at IS NULL'];
      const params: unknown[] = [];

      if (filters.status && filters.status !== 'all') {
        params.push(filters.status);
        conditions.push(`u.status = $${params.length}`);
      }

      if (filters.specialtyTrack && filters.specialtyTrack !== 'all') {
        params.push(filters.specialtyTrack);
        conditions.push(
          `COALESCE(p.specialty_track, 'general') = $${params.length}`,
        );
      }

      if (filters.q && filters.q.trim()) {
        params.push(`%${filters.q.trim().toLowerCase()}%`);
        const p = `$${params.length}`;
        conditions.push(
          `(LOWER(u.first_name || ' ' || u.last_name) LIKE ${p}
            OR LOWER(u.username) LIKE ${p}
            OR u.phone LIKE ${p}
            OR COALESCE(p.national_id, '') LIKE ${p})`,
        );
      }

      const res = await tx.query<{
        user_id: string;
        first_name: string;
        last_name: string;
        username: string;
        phone: string;
        status: string;
        national_id: string | null;
        specialty_track: string | null;
        max_capacity: number | null;
        bio: string | null;
        active_student_count: string;
        created_at: string;
      }>(
        `SELECT
          u.id AS user_id,
          u.first_name,
          u.last_name,
          u.username,
          u.phone,
          u.status,
          p.national_id,
          p.specialty_track,
          p.max_capacity,
          p.bio,
          COUNT(ca.id)::text AS active_student_count,
          u.created_at::text
         FROM users u
         LEFT JOIN profiles p ON p.user_id = u.id AND p.deleted_at IS NULL
         LEFT JOIN counselor_assignments ca ON ca.counselor_user_id = u.id AND ca.is_active = TRUE
         WHERE ${conditions.join(' AND ')}
         GROUP BY u.id, u.first_name, u.last_name, u.username, u.phone, u.status,
                  p.national_id, p.specialty_track, p.max_capacity, p.bio, u.created_at
         ORDER BY u.first_name ASC, u.last_name ASC`,
        params,
      );

      return res.rows;
    },
  );

  return rows.map((r) => ({
    userId: r.user_id,
    firstName: r.first_name,
    lastName: r.last_name,
    username: r.username,
    phone: r.phone,
    status: r.status,
    nationalId: r.national_id,
    specialtyTrack: r.specialty_track ?? 'general',
    maxCapacity: r.max_capacity ?? 25,
    bio: r.bio,
    activeStudentCount: Number(r.active_student_count),
    createdAt: r.created_at,
  }));
}

export async function createCounselorWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  rawInput: unknown,
) {
  assertAdminOrSupervisor(actor);
  const parsed = createCounselorWorkflowSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid counselor payload',
      400,
    );
  }
  const input = parsed.data;

  await syncAuthUsersToPg(authStore, pgDb);

  if (input.nationalId) {
    const nidConflict = await pgDb.query<{id: string}>(
      'SELECT id FROM profiles WHERE national_id = $1 LIMIT 1',
      [input.nationalId],
    );
    if (nidConflict.rows.length > 0) {
      throw new DomainServiceError(
        'NATIONAL_ID_CONFLICT',
        'National ID is already assigned to another profile',
        409,
      );
    }
  }

  const passwordHash = await hashPassword(input.password);
  let createdUser: UserRecord | null = null;

  try {
    createdUser = authStore.createUserScoped(
      {userId: actor.userId, role: actor.role},
      {
        username: input.username,
        phone: input.phone,
        firstName: input.firstName,
        lastName: input.lastName,
        role: 'counselor',
        passwordHash,
      },
    );

    await syncAuthUsersToPg(authStore, pgDb);

    await withActorTransaction(
      pgDb,
      {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
      async (tx) => {
        const profileRes = await tx.query<{id: string}>(
          `INSERT INTO profiles (
            user_id, national_id, specialty_track, max_capacity, bio, preferred_currency
          ) VALUES ($1, $2, $3, $4, $5, 'IRT')
          RETURNING id`,
          [
            createdUser!.id,
            input.nationalId ?? null,
            input.specialtyTrack,
            input.maxCapacity,
            input.bio ?? null,
          ],
        );

        await tx.query(
          `INSERT INTO audit_logs (
            actor_user_id, action, target_entity, target_record_id, correlation_id, ip_address, metadata
          ) VALUES ($1, 'counselor.created', 'profiles', $2, $3, $4, $5::jsonb)`,
          [
            actor.userId,
            profileRes.rows[0].id,
            actor.correlationId ?? crypto.randomUUID(),
            actor.ipAddress ?? null,
            JSON.stringify(
              redactMetadata({
                counselorUserId: createdUser!.id,
                specialtyTrack: input.specialtyTrack,
                maxCapacity: input.maxCapacity,
              }),
            ),
          ],
        );
      },
    );

    const counselors = await listCounselorsAdmin(pgDb, authStore, actor);
    return counselors.find((c) => c.userId === createdUser!.id)!;
  } catch (error) {
    if (createdUser) {
      authStore.rollbackCreatedUser(createdUser.id);
      await pgDb
        .query('DELETE FROM users WHERE id = $1', [createdUser.id])
        .catch(() => {});
    }
    throw error;
  }
}

export async function updateCounselorWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  counselorUserId: string,
  rawInput: unknown,
) {
  assertAdminOrSupervisor(actor);
  if (!z.string().uuid().safeParse(counselorUserId).success) {
    throw new DomainServiceError('VALIDATION_ERROR', 'Invalid counselor user ID', 400);
  }

  const parsed = updateCounselorWorkflowSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid counselor update payload',
      400,
    );
  }
  const input = parsed.data;

  await syncAuthUsersToPg(authStore, pgDb);

  const checkRes = await withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) =>
      tx.query<{role_code: string; active_count: string}>(
        `SELECT
          u.role_code,
          (SELECT COUNT(*)::text FROM counselor_assignments ca WHERE ca.counselor_user_id = u.id AND ca.is_active = TRUE) AS active_count
         FROM users u
         WHERE u.id = $1 AND u.deleted_at IS NULL
         LIMIT 1`,
        [counselorUserId],
      ),
  );

  if (
    checkRes.rows.length === 0 ||
    checkRes.rows[0].role_code !== 'counselor'
  ) {
    throw new DomainServiceError('COUNSELOR_NOT_FOUND', 'Counselor not found', 404);
  }

  const activeCount = Number(checkRes.rows[0].active_count);
  if (input.maxCapacity < activeCount) {
    throw new DomainServiceError(
      'CAPACITY_BELOW_ACTIVE_CASELOAD',
      'Maximum capacity cannot be less than active assigned students',
      409,
    );
  }

  authStore.updateUserIdentityScoped(
    {userId: actor.userId, role: actor.role},
    counselorUserId,
    {
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
    },
  );

  await syncAuthUsersToPg(authStore, pgDb);

  await withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) => {
      if (input.nationalId) {
        const nidConflict = await tx.query<{user_id: string}>(
          'SELECT user_id FROM profiles WHERE national_id = $1 AND user_id <> $2 LIMIT 1',
          [input.nationalId, counselorUserId],
        );
        if (nidConflict.rows.length > 0) {
          throw new DomainServiceError(
            'NATIONAL_ID_CONFLICT',
            'National ID belongs to another user',
            409,
          );
        }
      }

      const profileRes = await tx.query<{id: string}>(
        `INSERT INTO profiles (
          user_id, national_id, specialty_track, max_capacity, bio, preferred_currency
        ) VALUES ($1, $2, $3, $4, $5, 'IRT')
        ON CONFLICT (user_id) DO UPDATE SET
          national_id = EXCLUDED.national_id,
          specialty_track = EXCLUDED.specialty_track,
          max_capacity = EXCLUDED.max_capacity,
          bio = EXCLUDED.bio,
          updated_at = NOW()
        RETURNING id`,
        [
          counselorUserId,
          input.nationalId ?? null,
          input.specialtyTrack,
          input.maxCapacity,
          input.bio ?? null,
        ],
      );

      await tx.query(
        `INSERT INTO audit_logs (
          actor_user_id, action, target_entity, target_record_id, correlation_id, ip_address, metadata
        ) VALUES ($1, 'counselor.profile_updated', 'profiles', $2, $3, $4, $5::jsonb)`,
        [
          actor.userId,
          profileRes.rows[0].id,
          actor.correlationId ?? crypto.randomUUID(),
          actor.ipAddress ?? null,
          JSON.stringify(
            redactMetadata({
              counselorUserId,
              specialtyTrack: input.specialtyTrack,
              maxCapacity: input.maxCapacity,
            }),
          ),
        ],
      );
    },
  );

  const list = await listCounselorsAdmin(pgDb, authStore, actor);
  return list.find((c) => c.userId === counselorUserId)!;
}

export async function listAssignmentsAdmin(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
) {
  assertAdminOrSupervisor(actor);
  await syncAuthUsersToPg(authStore, pgDb);

  const history = await withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) =>
      tx.query<{
        id: string;
        student_id: string;
        student_code: string;
        student_name: string;
        counselor_user_id: string;
        counselor_name: string;
        assigned_by_name: string;
        assigned_at: string;
        unassigned_at: string | null;
        is_active: boolean;
        notes: string | null;
      }>(
        `SELECT
          ca.id,
          ca.student_id,
          s.student_code,
          (su.first_name || ' ' || su.last_name) AS student_name,
          ca.counselor_user_id,
          (cu.first_name || ' ' || cu.last_name) AS counselor_name,
          (au.first_name || ' ' || au.last_name) AS assigned_by_name,
          ca.assigned_at::text,
          ca.unassigned_at::text,
          ca.is_active,
          ca.notes
         FROM counselor_assignments ca
         INNER JOIN students s ON s.id = ca.student_id
         INNER JOIN users su ON su.id = s.user_id
         INNER JOIN users cu ON cu.id = ca.counselor_user_id
         INNER JOIN users au ON au.id = ca.assigned_by_user_id
         ORDER BY ca.is_active DESC, ca.assigned_at DESC`,
      ),
  );

  return history.rows.map((row) => ({
    id: row.id,
    studentId: row.student_id,
    studentCode: row.student_code,
    studentName: row.student_name,
    counselorUserId: row.counselor_user_id,
    counselorName: row.counselor_name,
    assignedByName: row.assigned_by_name,
    assignedAt: row.assigned_at,
    unassignedAt: row.unassigned_at,
    isActive: row.is_active,
    notes: row.notes,
  }));
}

export async function assignStudentCounselorWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  rawInput: unknown,
) {
  assertAdminOrSupervisor(actor);
  const parsed = assignCounselorBodySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid assignment payload',
      400,
    );
  }

  await syncAuthUsersToPg(authStore, pgDb);
  return assignCounselor(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      ipAddress: actor.ipAddress,
      correlationId: actor.correlationId,
      enforceAppRole: 'nastaran_app',
    },
    parsed.data,
  );
}

export async function unassignStudentCounselorWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  studentId: string,
  rawInput: unknown = {},
) {
  assertAdminOrSupervisor(actor);
  if (!z.string().uuid().safeParse(studentId).success) {
    throw new DomainServiceError('VALIDATION_ERROR', 'Invalid student ID', 400);
  }
  const parsed = unassignCounselorBodySchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    throw new DomainServiceError('VALIDATION_ERROR', 'Invalid unassign payload', 400);
  }

  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const closed = await tx.query<{id: string; counselor_user_id: string}>(
        `UPDATE counselor_assignments
         SET is_active = FALSE, unassigned_at = NOW()
         WHERE student_id = $1 AND is_active = TRUE
         RETURNING id, counselor_user_id`,
        [studentId],
      );

      if (closed.rows.length === 0) {
        throw new DomainServiceError(
          'ACTIVE_ASSIGNMENT_NOT_FOUND',
          'Student does not currently have an active counselor assignment',
          404,
        );
      }

      await tx.query(
        `INSERT INTO audit_logs (
          actor_user_id, action, target_entity, target_record_id, correlation_id, ip_address, metadata
        ) VALUES ($1, 'counselor.unassigned', 'counselor_assignments', $2, $3, $4, $5::jsonb)`,
        [
          actor.userId,
          closed.rows[0].id,
          actor.correlationId ?? crypto.randomUUID(),
          actor.ipAddress ?? null,
          JSON.stringify(
            redactMetadata({
              studentId,
              previousCounselorUserId: closed.rows[0].counselor_user_id,
              notes: parsed.data.notes ?? null,
            }),
          ),
        ],
      );

      return {unassigned: true, assignmentId: closed.rows[0].id};
    },
  );
}

export async function updateStaffIdentityWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  targetUserId: string,
  rawInput: unknown,
) {
  assertAdminOrSupervisor(actor);
  if (!z.string().uuid().safeParse(targetUserId).success) {
    throw new DomainServiceError('VALIDATION_ERROR', 'Invalid user ID', 400);
  }

  const parsed = updateStaffIdentitySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid user profile payload',
      400,
    );
  }

  const updated = authStore.updateUserIdentityScoped(
    {userId: actor.userId, role: actor.role},
    targetUserId,
    parsed.data,
  );
  await syncAuthUsersToPg(authStore, pgDb);

  authStore.insertAuditEvent({
    actorUserId: actor.userId,
    action: 'user.profile_updated',
    targetEntity: 'users',
    targetRecordId: targetUserId,
    correlationId: actor.correlationId ?? crypto.randomUUID(),
    ipAddress: actor.ipAddress ?? null,
    metadata: {role: updated.role},
  });

  return updated;
}

export async function listAdminActivity(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: AdminActor,
  filters: {
    category?: string;
    q?: string;
    limit?: number;
  } = {},
) {
  if (actor.role !== 'admin') {
    throw new DomainServiceError(
      'DB_SCOPE_DENIED',
      'Only administrators may access administrative activity monitoring',
      403,
    );
  }

  await syncAuthUsersToPg(authStore, pgDb);

  const sqliteLogs = authStore.listAuditEventsScoped(
    {userId: actor.userId, role: actor.role},
    100,
  );
  const allUsers = authStore.listUsersScoped({
    userId: actor.userId,
    role: actor.role,
  });
  const userLookup = new Map<string, UserRecord>();
  for (const u of allUsers) {
    userLookup.set(u.id, u);
  }

  const pgRows = await withActorTransaction(
    pgDb,
    {userId: actor.userId, role: actor.role, enforceAppRole: 'nastaran_app'},
    async (tx) =>
      tx.query<{
        id: string;
        actor_user_id: string | null;
        action: string;
        target_entity: string;
        target_record_id: string | null;
        correlation_id: string;
        ip_address: string | null;
        metadata: Record<string, unknown>;
        created_at: string;
        actor_name: string | null;
        actor_role: string | null;
      }>(
        `SELECT
          al.id,
          al.actor_user_id,
          al.action,
          al.target_entity,
          al.target_record_id,
          al.correlation_id::text,
          al.ip_address,
          al.metadata,
          al.created_at::text,
          CASE WHEN u.id IS NOT NULL THEN (u.first_name || ' ' || u.last_name) ELSE NULL END AS actor_name,
          u.role_code AS actor_role
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_user_id
         ORDER BY al.created_at DESC
         LIMIT 150`,
      ),
  );

  const mergedMap = new Map<
    string,
    {
      id: string;
      actorUserId: string | null;
      actorName: string | null;
      actorRole: string | null;
      action: string;
      targetEntity: string;
      targetRecordId: string | null;
      correlationId: string;
      ipAddress: string | null;
      metadata: Record<string, unknown>;
      createdAt: string;
      source: 'postgres' | 'auth';
    }
  >();

  for (const row of pgRows.rows) {
    mergedMap.set(row.id, {
      id: row.id,
      actorUserId: row.actor_user_id,
      actorName: row.actor_name,
      actorRole: row.actor_role,
      action: row.action,
      targetEntity: row.target_entity,
      targetRecordId: row.target_record_id,
      correlationId: row.correlation_id,
      ipAddress: row.ip_address,
      metadata: row.metadata ?? {},
      createdAt: row.created_at,
      source: 'postgres',
    });
  }

  for (const log of sqliteLogs) {
    if (!mergedMap.has(log.id)) {
      const actorInfo = log.actorUserId ? userLookup.get(log.actorUserId) : undefined;
      mergedMap.set(log.id, {
        id: log.id,
        actorUserId: log.actorUserId,
        actorName: actorInfo ? `${actorInfo.firstName} ${actorInfo.lastName}` : null,
        actorRole: actorInfo?.role ?? null,
        action: log.action,
        targetEntity: log.targetEntity,
        targetRecordId: log.targetRecordId,
        correlationId: log.correlationId,
        ipAddress: log.ipAddress,
        metadata: log.metadata ?? {},
        createdAt: log.createdAt,
        source: 'auth',
      });
    }
  }

  let combined = Array.from(mergedMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  if (filters.category && filters.category !== 'all') {
    const cat = filters.category;
    combined = combined.filter((item) => {
      if (cat === 'auth') {
        return item.action.startsWith('auth.') || item.action.startsWith('authz.');
      }
      if (cat === 'user') {
        return item.action.startsWith('user.');
      }
      if (cat === 'student') {
        return item.action.startsWith('student.');
      }
      if (cat === 'counselor') {
        return item.action.startsWith('counselor.');
      }
      return true;
    });
  }

  if (filters.q && filters.q.trim()) {
    const needle = filters.q.trim().toLowerCase();
    combined = combined.filter(
      (item) =>
        item.action.toLowerCase().includes(needle) ||
        item.targetEntity.toLowerCase().includes(needle) ||
        (item.actorName ?? '').toLowerCase().includes(needle) ||
        item.correlationId.toLowerCase().includes(needle),
    );
  }

  const limit = Math.min(Math.max(1, filters.limit ?? 100), 200);
  return combined.slice(0, limit);
}
