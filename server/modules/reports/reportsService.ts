import crypto from 'node:crypto';
import {z} from 'zod';
import type {AuthStore} from '../../db/authStore.ts';
import {withActorTransaction, type PgDatabaseHandle} from '../../db/pgClient.ts';
import {redactMetadata} from '../../utils/crypto.ts';
import {
  getJalaliDatePresetRange,
  gregorianIsoToJalali,
  jalaliToGregorianIso,
  parseJalaliDateString,
  type JalaliDatePreset,
} from '../../utils/jalali.ts';
import {syncAuthUsersToPg} from '../admin/adminService.ts';
import type {SystemRole as UserRole} from '../../config/security.ts';
import {DomainServiceError, type ServiceActor} from '../core/coreDataService.ts';

export type ReportType =
  | 'management'
  | 'students'
  | 'counselors'
  | 'study'
  | 'exams'
  | 'finance';

export const ALL_REPORT_TYPES: ReportType[] = [
  'management',
  'students',
  'counselors',
  'study',
  'exams',
  'finance',
];

export const REPORT_PERMITTED_ROLES: Record<ReportType, UserRole[]> = {
  management: ['admin', 'supervisor'],
  students: ['admin', 'supervisor', 'counselor'],
  counselors: ['admin', 'supervisor', 'counselor'],
  study: ['admin', 'supervisor', 'counselor'],
  exams: ['admin', 'supervisor', 'counselor'],
  finance: ['admin', 'finance'],
};

const reportQuerySchema = z
  .object({
    preset: z
      .enum([
        'today',
        'current_month',
        'last_30_days',
        'last_90_days',
        'current_year',
      ])
      .optional(),
    jalaliFrom: z.string().trim().min(6).max(20).optional(),
    jalaliTo: z.string().trim().min(6).max(20).optional(),
    fromDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    toDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    studentId: z.string().uuid().optional(),
    counselorUserId: z.string().uuid().optional(),
    gradeLevelId: z.string().uuid().optional(),
    subjectId: z.string().uuid().optional(),
    invoiceStatus: z
      .enum(['unpaid', 'partial', 'paid', 'overdue', 'void'])
      .optional(),
  })
  .strict();

export type ReportFilterQuery = z.infer<typeof reportQuerySchema>;

export interface ResolvedDateRange {
  fromDate: string;
  toDate: string;
  jalaliFrom: string;
  jalaliTo: string;
  preset: JalaliDatePreset | 'custom';
}

export interface ReportDateFilterPayload {
  dateRange: ResolvedDateRange;
  generatedAt: string;
  generatedJalaliDate: string;
  actorName: string;
  actorRole: UserRole;
  appliedFilters: {
    studentId: string | null;
    counselorUserId: string | null;
    gradeLevelId: string | null;
    subjectId: string | null;
    invoiceStatus: string | null;
  };
}

export interface ManagementReportData extends ReportDateFilterPayload {
  reportType: 'management';
  kpis: {
    totalStudents: number;
    activeStudents: number;
    unassignedStudents: number;
    activeCounselors: number;
    counselorUtilizationPercentage: number;
    periodStudyHours: number;
    periodAdherencePercentage: number;
    periodAverageExamPercentage: number;
    periodInteractionsCount: number;
    overdueFollowUpsCount: number;
  };
  financeSnapshot: {
    totalInvoiced: number;
    totalCollected: number;
    totalOutstanding: number;
    overdueAmount: number;
    collectionRatePercentage: number;
  } | null;
  rows: Array<{
    gradeLevelId: string;
    gradeLevelCode: string;
    track: string;
    studentsCount: number;
    activeStudentsCount: number;
    periodStudyMinutes: number;
    periodStudyHours: number;
    averageCompletionPercentage: number;
    periodExamsTaken: number;
    averageExamPercentage: number;
    periodInteractionsCount: number;
  }>;
}

export interface StudentsReportData extends ReportDateFilterPayload {
  reportType: 'students';
  kpis: {
    totalStudents: number;
    activeStudents: number;
    averageStudyHours: number;
    averageCompletionPercentage: number;
    averageExamPercentage: number;
    totalInteractions: number;
  };
  rows: Array<{
    studentId: string;
    studentCode: string;
    studentName: string;
    gradeLevelCode: string;
    track: string;
    enrollmentStatus: string;
    counselorUserId: string | null;
    counselorName: string | null;
    studyMinutes: number;
    studyHours: number;
    studySessionsCount: number;
    averageCompletionPercentage: number;
    examsTakenCount: number;
    averageExamPercentage: number;
    bestTScore: number | null;
    interactionsCount: number;
  }>;
}

export interface CounselorsReportData extends ReportDateFilterPayload {
  reportType: 'counselors';
  kpis: {
    totalCounselors: number;
    totalActiveAssigned: number;
    totalCapacity: number;
    utilizationPercentage: number;
    totalInteractions: number;
    followUpCompletionPercentage: number;
  };
  rows: Array<{
    counselorUserId: string;
    counselorName: string;
    specialtyTrack: string;
    status: string;
    activeStudentsCount: number;
    maxCapacity: number;
    utilizationPercentage: number;
    studyPlansCount: number;
    reviewedLogsCount: number;
    totalInteractionsCount: number;
    parentMeetingsCount: number;
    completedFollowUpsCount: number;
    pendingFollowUpsCount: number;
    followUpCompletionPercentage: number;
  }>;
}

export interface StudyAnalyticsReportData extends ReportDateFilterPayload {
  reportType: 'study';
  kpis: {
    totalPlannedHours: number;
    totalActualHours: number;
    adherencePercentage: number;
    totalCompletedTests: number;
    averageCompletionPercentage: number;
    averageQualityScore: number;
  };
  subjectBreakdown: Array<{
    subjectId: string;
    subjectCode: string;
    plannedMinutes: number;
    actualMinutes: number;
    plannedHours: number;
    actualHours: number;
    adherencePercentage: number;
    completedTests: number;
  }>;
  rows: Array<{
    key: string;
    studentId: string;
    studentCode: string;
    studentName: string;
    subjectId: string;
    subjectCode: string;
    plannedMinutes: number;
    actualMinutes: number;
    plannedHours: number;
    actualHours: number;
    adherencePercentage: number;
    completedTests: number;
    logsCount: number;
    averageCompletionPercentage: number;
    averageQualityScore: number;
  }>;
}

export interface ExamAnalyticsReportData extends ReportDateFilterPayload {
  reportType: 'exams';
  kpis: {
    examsCount: number;
    totalScoresCount: number;
    averagePercentage: number;
    highestTScore: number | null;
    weakSubjectFlagsCount: number;
  };
  examBreakdown: Array<{
    examId: string;
    examTitle: string;
    examDate: string;
    scoresCount: number;
    averagePercentage: number;
    highestTScore: number | null;
  }>;
  rows: Array<{
    scoreId: string;
    examId: string;
    examTitle: string;
    examProvider: string | null;
    examDate: string;
    gradeLevelCode: string;
    studentId: string;
    studentCode: string;
    studentName: string;
    subjectId: string | null;
    subjectCode: string | null;
    percentage: number;
    tScore: number | null;
    cohortRank: number | null;
    isWeakSubject: boolean;
  }>;
}

export interface FinanceReportData extends ReportDateFilterPayload {
  reportType: 'finance';
  kpis: {
    totalContractedNet: number;
    totalInvoiced: number;
    totalCollected: number;
    totalOutstanding: number;
    overdueAmount: number;
    collectionRatePercentage: number;
  };
  paymentMethodBreakdown: Array<{
    paymentMethod: string;
    paymentsCount: number;
    totalAmount: number;
  }>;
  rows: Array<{
    invoiceId: string;
    invoiceNumber: string;
    contractNumber: string | null;
    studentId: string;
    studentCode: string;
    studentName: string;
    issuedDate: string;
    dueDate: string;
    effectiveStatus: string;
    totalDue: number;
    paidAmount: number;
    remainingBalance: number;
    isOverdue: boolean;
  }>;
}

export type AnyReportData =
  | ManagementReportData
  | StudentsReportData
  | CounselorsReportData
  | StudyAnalyticsReportData
  | ExamAnalyticsReportData
  | FinanceReportData;

export function getPermittedReportTypesForRole(role: UserRole): ReportType[] {
  return ALL_REPORT_TYPES.filter((rt) => REPORT_PERMITTED_ROLES[rt].includes(role));
}

export function assertReportAccess(actor: ServiceActor, reportType: ReportType): void {
  const allowed = REPORT_PERMITTED_ROLES[reportType];
  if (!allowed || !allowed.includes(actor.role)) {
    throw new DomainServiceError(
      'FORBIDDEN_REPORT_ACCESS',
      `Role '${actor.role}' is not authorized to access '${reportType}' reports`,
      403,
    );
  }
}

export function parseReportType(raw: string): ReportType {
  if ((ALL_REPORT_TYPES as string[]).includes(raw)) {
    return raw as ReportType;
  }
  throw new DomainServiceError(
    'UNKNOWN_REPORT_TYPE',
    `Unknown report type: ${raw}`,
    400,
  );
}

function isValidIsoDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return false;
  }
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function resolveReportDateRange(rawQuery: Record<string, unknown>): {
  range: ResolvedDateRange;
  filters: ReportFilterQuery;
} {
  const parsed = reportQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((i) => i.message).join('; ') ||
        'Invalid report filter parameters',
      400,
    );
  }

  const filters = parsed.data;
  const defaults = getJalaliDatePresetRange(filters.preset ?? 'current_year');

  let fromDate = defaults.fromDate;
  let toDate = defaults.toDate;
  let jalaliFrom = defaults.jalaliFrom;
  let jalaliTo = defaults.jalaliTo;
  let preset: JalaliDatePreset | 'custom' = filters.preset ?? 'current_year';

  if (filters.jalaliFrom || filters.jalaliTo) {
    preset = 'custom';
    if (filters.jalaliFrom) {
      const pFrom = parseJalaliDateString(filters.jalaliFrom);
      if (!pFrom) {
        throw new DomainServiceError(
          'INVALID_JALALI_DATE',
          'Invalid Jalali start date (jalaliFrom)',
          400,
        );
      }
      fromDate = jalaliToGregorianIso(filters.jalaliFrom);
      jalaliFrom = gregorianIsoToJalali(fromDate, '-');
    }
    if (filters.jalaliTo) {
      const pTo = parseJalaliDateString(filters.jalaliTo);
      if (!pTo) {
        throw new DomainServiceError(
          'INVALID_JALALI_DATE',
          'Invalid Jalali end date (jalaliTo)',
          400,
        );
      }
      toDate = jalaliToGregorianIso(filters.jalaliTo);
      jalaliTo = gregorianIsoToJalali(toDate, '-');
    }
  } else if (filters.fromDate || filters.toDate) {
    preset = 'custom';
    if (filters.fromDate) {
      if (!isValidIsoDate(filters.fromDate)) {
        throw new DomainServiceError('INVALID_DATE', 'Invalid fromDate', 400);
      }
      fromDate = filters.fromDate;
      jalaliFrom = gregorianIsoToJalali(fromDate, '-');
    }
    if (filters.toDate) {
      if (!isValidIsoDate(filters.toDate)) {
        throw new DomainServiceError('INVALID_DATE', 'Invalid toDate', 400);
      }
      toDate = filters.toDate;
      jalaliTo = gregorianIsoToJalali(toDate, '-');
    }
  }

  if (fromDate > toDate) {
    throw new DomainServiceError(
      'INVALID_DATE_RANGE',
      'End date must be on or after start date',
      400,
    );
  }

  return {
    range: {
      fromDate,
      toDate,
      jalaliFrom,
      jalaliTo,
      preset,
    },
    filters,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export async function getReportsMetadata(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
) {
  const permittedReports = getPermittedReportTypesForRole(actor.role);
  if (permittedReports.length === 0) {
    throw new DomainServiceError(
      'FORBIDDEN_REPORT_ACCESS',
      'Your role does not have access to staff reporting modules',
      403,
    );
  }

  await syncAuthUsersToPg(authStore, pgDb);
  const allUsers = authStore.listUsersForPgSync();
  const userById = new Map(allUsers.map((u) => [u.id, u]));

  const defaultRange = getJalaliDatePresetRange('current_year');
  const includeEducationalCatalogs = actor.role !== 'finance';

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const studentsRes = await tx.query<{
        id: string;
        user_id: string;
        student_code: string;
        grade_level_id: string;
        grade_level_code: string;
      }>(
        `SELECT s.id, s.user_id, s.student_code, s.grade_level_id, gl.code AS grade_level_code
         FROM students s
         INNER JOIN grade_levels gl ON gl.id = s.grade_level_id
         WHERE s.deleted_at IS NULL
         ORDER BY s.created_at DESC`,
      );

      const students = studentsRes.rows.map((r) => {
        const u = userById.get(r.user_id);
        return {
          id: r.id,
          studentCode: r.student_code,
          fullName: u ? `${u.firstName} ${u.lastName}` : r.student_code,
          gradeLevelId: r.grade_level_id,
          gradeLevelCode: r.grade_level_code,
        };
      });

      const counselors =
        actor.role === 'finance'
          ? []
          : allUsers
              .filter((u) => u.role === 'counselor')
              .filter((u) => actor.role !== 'counselor' || u.id === actor.userId)
              .map((u) => ({
                userId: u.id,
                fullName: `${u.firstName} ${u.lastName}`,
                status: u.status,
              }));

      let gradeLevels: Array<{id: string; code: string; track: string}> = [];
      let subjects: Array<{id: string; code: string; track: string}> = [];

      if (includeEducationalCatalogs) {
        const glRes = await tx.query<{id: string; code: string; track: string}>(
          'SELECT id, code, track FROM grade_levels ORDER BY sort_order ASC',
        );
        gradeLevels = glRes.rows;

        const subRes = await tx.query<{id: string; code: string; track: string}>(
          'SELECT id, code, track FROM subjects WHERE is_active = TRUE ORDER BY code ASC',
        );
        subjects = subRes.rows;
      }

      return {
        permittedReports,
        defaultRange,
        filters: {
          students,
          counselors,
          gradeLevels,
          subjects,
        },
      };
    },
  );
}

export async function generateReportData(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  reportTypeRaw: string,
  rawQuery: Record<string, unknown>,
): Promise<AnyReportData> {
  const reportType = parseReportType(reportTypeRaw);
  assertReportAccess(actor, reportType);

  const {range, filters} = resolveReportDateRange(rawQuery);

  await syncAuthUsersToPg(authStore, pgDb);
  const allUsers = authStore.listUsersForPgSync();
  const userById = new Map(allUsers.map((u) => [u.id, u]));
  const actorUser = userById.get(actor.userId);
  const actorName = actorUser
    ? `${actorUser.firstName} ${actorUser.lastName}`
    : actor.role;

  const basePayload: ReportDateFilterPayload = {
    dateRange: range,
    generatedAt: new Date().toISOString(),
    generatedJalaliDate: gregorianIsoToJalali(new Date().toISOString().slice(0, 10), '/'),
    actorName,
    actorRole: actor.role,
    appliedFilters: {
      studentId: filters.studentId ?? null,
      counselorUserId:
        actor.role === 'counselor'
          ? actor.userId
          : (filters.counselorUserId ?? null),
      gradeLevelId: filters.gradeLevelId ?? null,
      subjectId: filters.subjectId ?? null,
      invoiceStatus: filters.invoiceStatus ?? null,
    },
  };

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx): Promise<AnyReportData> => {
      if (reportType === 'students') {
        const res = await tx.query<{
          student_id: string;
          user_id: string;
          student_code: string;
          grade_level_code: string;
          track: string;
          enrollment_status: string;
          counselor_user_id: string | null;
          study_minutes: string;
          study_sessions: string;
          avg_completion: string;
          exams_taken: string;
          avg_exam_pct: string;
          best_t_score: string | null;
          interactions_count: string;
        }>(
          `SELECT
             s.id AS student_id,
             s.user_id,
             s.student_code,
             gl.code AS grade_level_code,
             gl.track,
             s.enrollment_status,
             ca.counselor_user_id,
             COALESCE(sl.study_minutes, 0)::text AS study_minutes,
             COALESCE(sl.study_sessions, 0)::text AS study_sessions,
             COALESCE(sl.avg_completion, 0)::text AS avg_completion,
             COALESCE(ex.exams_taken, 0)::text AS exams_taken,
             COALESCE(ex.avg_exam_pct, 0)::text AS avg_exam_pct,
             ex.best_t_score::text AS best_t_score,
             COALESCE(itr.interactions_count, 0)::text AS interactions_count
           FROM students s
           INNER JOIN grade_levels gl ON gl.id = s.grade_level_id
           LEFT JOIN counselor_assignments ca
             ON ca.student_id = s.id AND ca.is_active = TRUE
           LEFT JOIN (
             SELECT
               student_id,
               SUM(actual_minutes) AS study_minutes,
               COUNT(*) AS study_sessions,
               ROUND(AVG(completion_percentage)::numeric, 1) AS avg_completion
             FROM study_logs
             WHERE study_date BETWEEN $1::date AND $2::date
             GROUP BY student_id
           ) sl ON sl.student_id = s.id
           LEFT JOIN (
             SELECT
               es.student_id,
               COUNT(DISTINCT es.exam_id) AS exams_taken,
               ROUND(AVG(es.percentage)::numeric, 1) AS avg_exam_pct,
               MAX(es.t_score) AS best_t_score
             FROM exam_scores es
             INNER JOIN exams e ON e.id = es.exam_id
             WHERE e.exam_date BETWEEN $1::date AND $2::date
             GROUP BY es.student_id
           ) ex ON ex.student_id = s.id
           LEFT JOIN (
             SELECT
               student_id,
               COUNT(*) AS interactions_count
             FROM interactions
             WHERE (occurred_at AT TIME ZONE 'UTC')::date BETWEEN $1::date AND $2::date
             GROUP BY student_id
           ) itr ON itr.student_id = s.id
           WHERE s.deleted_at IS NULL
             AND ($3::uuid IS NULL OR s.id = $3)
             AND ($4::uuid IS NULL OR ca.counselor_user_id = $4)
             AND ($5::uuid IS NULL OR s.grade_level_id = $5)
           ORDER BY s.student_code ASC`,
          [
            range.fromDate,
            range.toDate,
            filters.studentId ?? null,
            actor.role === 'counselor'
              ? actor.userId
              : (filters.counselorUserId ?? null),
            filters.gradeLevelId ?? null,
          ],
        );

        const rows = res.rows.map((r) => {
          const stUser = userById.get(r.user_id);
          const coUser = r.counselor_user_id
            ? userById.get(r.counselor_user_id)
            : undefined;
          const studyMinutes = Number(r.study_minutes);
          return {
            studentId: r.student_id,
            studentCode: r.student_code,
            studentName: stUser
              ? `${stUser.firstName} ${stUser.lastName}`
              : r.student_code,
            gradeLevelCode: r.grade_level_code,
            track: r.track,
            enrollmentStatus: r.enrollment_status,
            counselorUserId: r.counselor_user_id,
            counselorName: coUser
              ? `${coUser.firstName} ${coUser.lastName}`
              : null,
            studyMinutes,
            studyHours: round1(studyMinutes / 60),
            studySessionsCount: Number(r.study_sessions),
            averageCompletionPercentage: Number(r.avg_completion),
            examsTakenCount: Number(r.exams_taken),
            averageExamPercentage: Number(r.avg_exam_pct),
            bestTScore:
              r.best_t_score !== null ? Number(r.best_t_score) : null,
            interactionsCount: Number(r.interactions_count),
          };
        });

        const totalStudents = rows.length;
        const activeStudents = rows.filter(
          (r) => r.enrollmentStatus === 'active',
        ).length;
        const avgStudyMinutes =
          totalStudents > 0
            ? rows.reduce((sum, r) => sum + r.studyMinutes, 0) / totalStudents
            : 0;
        const rowsWithStudy = rows.filter((r) => r.studySessionsCount > 0);
        const avgCompletion =
          rowsWithStudy.length > 0
            ? rowsWithStudy.reduce(
                (sum, r) => sum + r.averageCompletionPercentage,
                0,
              ) / rowsWithStudy.length
            : 0;
        const rowsWithExams = rows.filter((r) => r.examsTakenCount > 0);
        const avgExamPct =
          rowsWithExams.length > 0
            ? rowsWithExams.reduce(
                (sum, r) => sum + r.averageExamPercentage,
                0,
              ) / rowsWithExams.length
            : 0;
        const totalInteractions = rows.reduce(
          (sum, r) => sum + r.interactionsCount,
          0,
        );

        return {
          ...basePayload,
          reportType: 'students',
          kpis: {
            totalStudents,
            activeStudents,
            averageStudyHours: round1(avgStudyMinutes / 60),
            averageCompletionPercentage: round1(avgCompletion),
            averageExamPercentage: round1(avgExamPct),
            totalInteractions,
          },
          rows,
        };
      }

      if (reportType === 'counselors') {
        const targetCounselors = allUsers
          .filter((u) => u.role === 'counselor')
          .filter((u) =>
            actor.role === 'counselor'
              ? u.id === actor.userId
              : !filters.counselorUserId || u.id === filters.counselorUserId,
          );

        const counselorIds = targetCounselors.map((c) => c.id);
        if (counselorIds.length === 0) {
          return {
            ...basePayload,
            reportType: 'counselors',
            kpis: {
              totalCounselors: 0,
              totalActiveAssigned: 0,
              totalCapacity: 0,
              utilizationPercentage: 0,
              totalInteractions: 0,
              followUpCompletionPercentage: 0,
            },
            rows: [],
          };
        }

        const profileRes = await tx.query<{
          user_id: string;
          specialty_track: string | null;
          max_capacity: number | null;
        }>(
          `SELECT user_id, specialty_track, max_capacity
           FROM profiles
           WHERE user_id = ANY($1::uuid[]) AND deleted_at IS NULL`,
          [counselorIds],
        );
        const profileMap = new Map(profileRes.rows.map((p) => [p.user_id, p]));

        const assignRes = await tx.query<{
          counselor_user_id: string;
          active_count: string;
        }>(
          `SELECT counselor_user_id, COUNT(*)::text AS active_count
           FROM counselor_assignments
           WHERE is_active = TRUE AND counselor_user_id = ANY($1::uuid[])
           GROUP BY counselor_user_id`,
          [counselorIds],
        );
        const assignMap = new Map(
          assignRes.rows.map((a) => [a.counselor_user_id, Number(a.active_count)]),
        );

        const plansRes = await tx.query<{
          counselor_user_id: string;
          plans_count: string;
        }>(
          `SELECT counselor_user_id, COUNT(*)::text AS plans_count
           FROM study_plans
           WHERE counselor_user_id = ANY($1::uuid[])
             AND week_start_date <= $3::date
             AND week_end_date >= $2::date
           GROUP BY counselor_user_id`,
          [counselorIds, range.fromDate, range.toDate],
        );
        const plansMap = new Map(
          plansRes.rows.map((p) => [p.counselor_user_id, Number(p.plans_count)]),
        );

        const reviewsRes = await tx.query<{
          reviewed_by_user_id: string;
          reviewed_count: string;
        }>(
          `SELECT reviewed_by_user_id, COUNT(*)::text AS reviewed_count
           FROM study_logs
           WHERE reviewed_by_user_id = ANY($1::uuid[])
             AND study_date BETWEEN $2::date AND $3::date
           GROUP BY reviewed_by_user_id`,
          [counselorIds, range.fromDate, range.toDate],
        );
        const reviewsMap = new Map(
          reviewsRes.rows.map((r) => [
            r.reviewed_by_user_id,
            Number(r.reviewed_count),
          ]),
        );

        const interactionsRes = await tx.query<{
          counselor_user_id: string;
          total_count: string;
          parent_meetings_count: string;
          completed_followups: string;
          pending_followups: string;
        }>(
          `SELECT
             counselor_user_id,
             COUNT(*)::text AS total_count,
             COUNT(*) FILTER (WHERE channel = 'parent_meeting')::text AS parent_meetings_count,
             COUNT(*) FILTER (WHERE follow_up_status = 'completed')::text AS completed_followups,
             COUNT(*) FILTER (WHERE follow_up_status = 'pending')::text AS pending_followups
           FROM interactions
           WHERE counselor_user_id = ANY($1::uuid[])
             AND (occurred_at AT TIME ZONE 'UTC')::date BETWEEN $2::date AND $3::date
           GROUP BY counselor_user_id`,
          [counselorIds, range.fromDate, range.toDate],
        );
        const interactionsMap = new Map(
          interactionsRes.rows.map((i) => [i.counselor_user_id, i]),
        );

        const rows = targetCounselors.map((c) => {
          const prof = profileMap.get(c.id);
          const maxCapacity = prof?.max_capacity ?? 25;
          const activeStudentsCount = assignMap.get(c.id) ?? 0;
          const utilizationPercentage =
            maxCapacity > 0
              ? Math.round((activeStudentsCount / maxCapacity) * 100)
              : 0;
          const itr = interactionsMap.get(c.id);
          const totalInteractionsCount = Number(itr?.total_count ?? 0);
          const parentMeetingsCount = Number(itr?.parent_meetings_count ?? 0);
          const completedFollowUpsCount = Number(itr?.completed_followups ?? 0);
          const pendingFollowUpsCount = Number(itr?.pending_followups ?? 0);
          const totalTrackedFollowUps =
            completedFollowUpsCount + pendingFollowUpsCount;
          const followUpCompletionPercentage =
            totalTrackedFollowUps > 0
              ? Math.round(
                  (completedFollowUpsCount / totalTrackedFollowUps) * 100,
                )
              : 100;

          return {
            counselorUserId: c.id,
            counselorName: `${c.firstName} ${c.lastName}`,
            specialtyTrack: prof?.specialty_track ?? 'general',
            status: c.status,
            activeStudentsCount,
            maxCapacity,
            utilizationPercentage,
            studyPlansCount: plansMap.get(c.id) ?? 0,
            reviewedLogsCount: reviewsMap.get(c.id) ?? 0,
            totalInteractionsCount,
            parentMeetingsCount,
            completedFollowUpsCount,
            pendingFollowUpsCount,
            followUpCompletionPercentage,
          };
        });

        const totalActiveAssigned = rows.reduce(
          (s, r) => s + r.activeStudentsCount,
          0,
        );
        const totalCapacity = rows.reduce((s, r) => s + r.maxCapacity, 0);
        const totalInteractions = rows.reduce(
          (s, r) => s + r.totalInteractionsCount,
          0,
        );
        const totalCompletedF = rows.reduce(
          (s, r) => s + r.completedFollowUpsCount,
          0,
        );
        const totalPendingF = rows.reduce(
          (s, r) => s + r.pendingFollowUpsCount,
          0,
        );
        const followUpDenom = totalCompletedF + totalPendingF;

        return {
          ...basePayload,
          reportType: 'counselors',
          kpis: {
            totalCounselors: rows.length,
            totalActiveAssigned,
            totalCapacity,
            utilizationPercentage:
              totalCapacity > 0
                ? Math.round((totalActiveAssigned / totalCapacity) * 100)
                : 0,
            totalInteractions,
            followUpCompletionPercentage:
              followUpDenom > 0
                ? Math.round((totalCompletedF / followUpDenom) * 100)
                : 100,
          },
          rows,
        };
      }

      if (reportType === 'study') {
        const plannedRes = await tx.query<{
          student_id: string;
          user_id: string;
          student_code: string;
          subject_id: string;
          subject_code: string;
          planned_minutes: string;
        }>(
          `SELECT
             sp.student_id,
             s.user_id,
             s.student_code,
             spi.subject_id,
             sub.code AS subject_code,
             SUM(spi.planned_minutes)::text AS planned_minutes
           FROM study_plan_items spi
           INNER JOIN study_plans sp ON sp.id = spi.study_plan_id
           INNER JOIN students s ON s.id = sp.student_id
           INNER JOIN subjects sub ON sub.id = spi.subject_id
           LEFT JOIN counselor_assignments ca ON ca.student_id = s.id AND ca.is_active = TRUE
           WHERE s.deleted_at IS NULL
             AND sp.status <> 'archived'
             AND spi.scheduled_date BETWEEN $1::date AND $2::date
             AND ($3::uuid IS NULL OR s.id = $3)
             AND ($4::uuid IS NULL OR spi.subject_id = $4)
             AND ($5::uuid IS NULL OR ca.counselor_user_id = $5)
           GROUP BY sp.student_id, s.user_id, s.student_code, spi.subject_id, sub.code`,
          [
            range.fromDate,
            range.toDate,
            filters.studentId ?? null,
            filters.subjectId ?? null,
            actor.role === 'counselor'
              ? actor.userId
              : (filters.counselorUserId ?? null),
          ],
        );

        const actualRes = await tx.query<{
          student_id: string;
          user_id: string;
          student_code: string;
          subject_id: string;
          subject_code: string;
          actual_minutes: string;
          completed_tests: string;
          logs_count: string;
          avg_completion: string;
          avg_quality: string;
        }>(
          `SELECT
             sl.student_id,
             s.user_id,
             s.student_code,
             sl.subject_id,
             sub.code AS subject_code,
             SUM(sl.actual_minutes)::text AS actual_minutes,
             SUM(sl.completed_test_count)::text AS completed_tests,
             COUNT(*)::text AS logs_count,
             ROUND(AVG(sl.completion_percentage)::numeric, 1) AS avg_completion,
             ROUND(AVG(sl.quality_score)::numeric, 1) AS avg_quality
           FROM study_logs sl
           INNER JOIN students s ON s.id = sl.student_id
           INNER JOIN subjects sub ON sub.id = sl.subject_id
           LEFT JOIN counselor_assignments ca ON ca.student_id = s.id AND ca.is_active = TRUE
           WHERE s.deleted_at IS NULL
             AND sl.study_date BETWEEN $1::date AND $2::date
             AND ($3::uuid IS NULL OR s.id = $3)
             AND ($4::uuid IS NULL OR sl.subject_id = $4)
             AND ($5::uuid IS NULL OR ca.counselor_user_id = $5)
           GROUP BY sl.student_id, s.user_id, s.student_code, sl.subject_id, sub.code`,
          [
            range.fromDate,
            range.toDate,
            filters.studentId ?? null,
            filters.subjectId ?? null,
            actor.role === 'counselor'
              ? actor.userId
              : (filters.counselorUserId ?? null),
          ],
        );

        const merged = new Map<
          string,
          {
            key: string;
            studentId: string;
            studentCode: string;
            studentName: string;
            subjectId: string;
            subjectCode: string;
            plannedMinutes: number;
            actualMinutes: number;
            completedTests: number;
            logsCount: number;
            averageCompletionPercentage: number;
            averageQualityScore: number;
          }
        >();

        for (const p of plannedRes.rows) {
          const key = `${p.student_id}:${p.subject_id}`;
          const stUser = userById.get(p.user_id);
          merged.set(key, {
            key,
            studentId: p.student_id,
            studentCode: p.student_code,
            studentName: stUser
              ? `${stUser.firstName} ${stUser.lastName}`
              : p.student_code,
            subjectId: p.subject_id,
            subjectCode: p.subject_code,
            plannedMinutes: Number(p.planned_minutes),
            actualMinutes: 0,
            completedTests: 0,
            logsCount: 0,
            averageCompletionPercentage: 0,
            averageQualityScore: 0,
          });
        }

        for (const a of actualRes.rows) {
          const key = `${a.student_id}:${a.subject_id}`;
          const existing = merged.get(key);
          const stUser = userById.get(a.user_id);
          if (existing) {
            existing.actualMinutes = Number(a.actual_minutes);
            existing.completedTests = Number(a.completed_tests);
            existing.logsCount = Number(a.logs_count);
            existing.averageCompletionPercentage = Number(a.avg_completion);
            existing.averageQualityScore = Number(a.avg_quality);
          } else {
            merged.set(key, {
              key,
              studentId: a.student_id,
              studentCode: a.student_code,
              studentName: stUser
                ? `${stUser.firstName} ${stUser.lastName}`
                : a.student_code,
              subjectId: a.subject_id,
              subjectCode: a.subject_code,
              plannedMinutes: 0,
              actualMinutes: Number(a.actual_minutes),
              completedTests: Number(a.completed_tests),
              logsCount: Number(a.logs_count),
              averageCompletionPercentage: Number(a.avg_completion),
              averageQualityScore: Number(a.avg_quality),
            });
          }
        }

        const rows = Array.from(merged.values())
          .map((item) => ({
            ...item,
            plannedHours: round1(item.plannedMinutes / 60),
            actualHours: round1(item.actualMinutes / 60),
            adherencePercentage:
              item.plannedMinutes > 0
                ? Math.round((item.actualMinutes / item.plannedMinutes) * 100)
                : item.actualMinutes > 0
                  ? 100
                  : 0,
          }))
          .sort((a, b) => b.actualMinutes - a.actualMinutes);

        const subjectAcc = new Map<
          string,
          {
            subjectId: string;
            subjectCode: string;
            plannedMinutes: number;
            actualMinutes: number;
            completedTests: number;
          }
        >();
        for (const row of rows) {
          const curr = subjectAcc.get(row.subjectId) ?? {
            subjectId: row.subjectId,
            subjectCode: row.subjectCode,
            plannedMinutes: 0,
            actualMinutes: 0,
            completedTests: 0,
          };
          curr.plannedMinutes += row.plannedMinutes;
          curr.actualMinutes += row.actualMinutes;
          curr.completedTests += row.completedTests;
          subjectAcc.set(row.subjectId, curr);
        }

        const subjectBreakdown = Array.from(subjectAcc.values())
          .map((s) => ({
            ...s,
            plannedHours: round1(s.plannedMinutes / 60),
            actualHours: round1(s.actualMinutes / 60),
            adherencePercentage:
              s.plannedMinutes > 0
                ? Math.round((s.actualMinutes / s.plannedMinutes) * 100)
                : s.actualMinutes > 0
                  ? 100
                  : 0,
          }))
          .sort((a, b) => b.actualMinutes - a.actualMinutes);

        const totalPlannedMin = rows.reduce((s, r) => s + r.plannedMinutes, 0);
        const totalActualMin = rows.reduce((s, r) => s + r.actualMinutes, 0);
        const totalCompletedTests = rows.reduce((s, r) => s + r.completedTests, 0);
        const loggedRows = rows.filter((r) => r.logsCount > 0);
        const avgComp =
          loggedRows.length > 0
            ? loggedRows.reduce(
                (s, r) => s + r.averageCompletionPercentage * r.logsCount,
                0,
              ) / loggedRows.reduce((s, r) => s + r.logsCount, 0)
            : 0;
        const avgQual =
          loggedRows.length > 0
            ? loggedRows.reduce(
                (s, r) => s + r.averageQualityScore * r.logsCount,
                0,
              ) / loggedRows.reduce((s, r) => s + r.logsCount, 0)
            : 0;

        return {
          ...basePayload,
          reportType: 'study',
          kpis: {
            totalPlannedHours: round1(totalPlannedMin / 60),
            totalActualHours: round1(totalActualMin / 60),
            adherencePercentage:
              totalPlannedMin > 0
                ? Math.round((totalActualMin / totalPlannedMin) * 100)
                : 0,
            totalCompletedTests,
            averageCompletionPercentage: round1(avgComp),
            averageQualityScore: round1(avgQual),
          },
          subjectBreakdown,
          rows,
        };
      }

      if (reportType === 'exams') {
        const res = await tx.query<{
          score_id: string;
          exam_id: string;
          exam_title: string;
          exam_provider: string | null;
          exam_date: string;
          grade_level_code: string;
          student_id: string;
          user_id: string;
          student_code: string;
          subject_id: string | null;
          subject_code: string | null;
          percentage: string;
          t_score: number | null;
          cohort_rank: number | null;
          is_weak_subject: boolean;
        }>(
          `SELECT
             es.id AS score_id,
             e.id AS exam_id,
             e.title AS exam_title,
             e.exam_provider,
             e.exam_date::text,
             gl.code AS grade_level_code,
             es.student_id,
             s.user_id,
             s.student_code,
             es.subject_id,
             sub.code AS subject_code,
             es.percentage::text,
             es.t_score,
             es.cohort_rank,
             es.is_weak_subject
           FROM exam_scores es
           INNER JOIN exams e ON e.id = es.exam_id
           INNER JOIN students s ON s.id = es.student_id
           INNER JOIN grade_levels gl ON gl.id = e.grade_level_id
           LEFT JOIN subjects sub ON sub.id = es.subject_id
           LEFT JOIN counselor_assignments ca ON ca.student_id = s.id AND ca.is_active = TRUE
           WHERE s.deleted_at IS NULL
             AND e.exam_date BETWEEN $1::date AND $2::date
             AND ($3::uuid IS NULL OR es.student_id = $3)
             AND ($4::uuid IS NULL OR e.grade_level_id = $4)
             AND ($5::uuid IS NULL OR es.subject_id = $5)
             AND ($6::uuid IS NULL OR ca.counselor_user_id = $6)
           ORDER BY e.exam_date DESC, es.percentage DESC`,
          [
            range.fromDate,
            range.toDate,
            filters.studentId ?? null,
            filters.gradeLevelId ?? null,
            filters.subjectId ?? null,
            actor.role === 'counselor'
              ? actor.userId
              : (filters.counselorUserId ?? null),
          ],
        );

        const rows = res.rows.map((r) => {
          const stUser = userById.get(r.user_id);
          return {
            scoreId: r.score_id,
            examId: r.exam_id,
            examTitle: r.exam_title,
            examProvider: r.exam_provider,
            examDate: r.exam_date,
            gradeLevelCode: r.grade_level_code,
            studentId: r.student_id,
            studentCode: r.student_code,
            studentName: stUser
              ? `${stUser.firstName} ${stUser.lastName}`
              : r.student_code,
            subjectId: r.subject_id,
            subjectCode: r.subject_code,
            percentage: Number(r.percentage),
            tScore: r.t_score,
            cohortRank: r.cohort_rank,
            isWeakSubject: r.is_weak_subject,
          };
        });

        const examAcc = new Map<
          string,
          {
            examId: string;
            examTitle: string;
            examDate: string;
            sumPct: number;
            count: number;
            highestTScore: number | null;
          }
        >();
        for (const r of rows) {
          const cur = examAcc.get(r.examId) ?? {
            examId: r.examId,
            examTitle: r.examTitle,
            examDate: r.examDate,
            sumPct: 0,
            count: 0,
            highestTScore: null,
          };
          cur.sumPct += r.percentage;
          cur.count += 1;
          if (
            r.tScore !== null &&
            (cur.highestTScore === null || r.tScore > cur.highestTScore)
          ) {
            cur.highestTScore = r.tScore;
          }
          examAcc.set(r.examId, cur);
        }

        const examBreakdown = Array.from(examAcc.values())
          .map((e) => ({
            examId: e.examId,
            examTitle: e.examTitle,
            examDate: e.examDate,
            scoresCount: e.count,
            averagePercentage: round1(e.sumPct / e.count),
            highestTScore: e.highestTScore,
          }))
          .sort((a, b) => a.examDate.localeCompare(b.examDate));

        const tScores = rows
          .map((r) => r.tScore)
          .filter((v): v is number => v !== null);

        return {
          ...basePayload,
          reportType: 'exams',
          kpis: {
            examsCount: examBreakdown.length,
            totalScoresCount: rows.length,
            averagePercentage:
              rows.length > 0
                ? round1(
                    rows.reduce((s, r) => s + r.percentage, 0) / rows.length,
                  )
                : 0,
            highestTScore: tScores.length > 0 ? Math.max(...tScores) : null,
            weakSubjectFlagsCount: rows.filter((r) => r.isWeakSubject).length,
          },
          examBreakdown,
          rows,
        };
      }

      if (reportType === 'finance') {
        const contractsRes = await tx.query<{net_sum: string}>(
          `SELECT COALESCE(SUM(total_amount - discount_amount), 0)::text AS net_sum
           FROM tuition_contracts
           WHERE status <> 'cancelled'
             AND signed_date BETWEEN $1::date AND $2::date
             AND ($3::uuid IS NULL OR student_id = $3)`,
          [range.fromDate, range.toDate, filters.studentId ?? null],
        );

        const invoicesRes = await tx.query<{
          id: string;
          invoice_number: string;
          contract_number: string | null;
          student_id: string;
          user_id: string;
          student_code: string;
          total_due: string;
          issued_date: string;
          due_date: string;
          status: string;
          paid_amount: string;
        }>(
          `SELECT
             i.id,
             i.invoice_number,
             tc.contract_number,
             i.student_id,
             s.user_id,
             s.student_code,
             i.total_due::text,
             i.issued_date::text,
             i.due_date::text,
             i.status,
             COALESCE(SUM(CASE WHEN p.status = 'confirmed' THEN p.amount_paid ELSE 0 END), 0)::text AS paid_amount
           FROM invoices i
           INNER JOIN students s ON s.id = i.student_id
           LEFT JOIN tuition_contracts tc ON tc.id = i.contract_id
           LEFT JOIN payments p ON p.invoice_id = i.id
           WHERE i.issued_date BETWEEN $1::date AND $2::date
             AND ($3::uuid IS NULL OR i.student_id = $3)
           GROUP BY i.id, tc.contract_number, s.user_id, s.student_code
           ORDER BY i.issued_date DESC, i.invoice_number ASC`,
          [range.fromDate, range.toDate, filters.studentId ?? null],
        );

        const todayIso = new Date().toISOString().slice(0, 10);
        const mappedInvoices = invoicesRes.rows.map((r) => {
          const stUser = userById.get(r.user_id);
          const totalDue = Number(r.total_due);
          const paidAmount = Number(r.paid_amount);
          const remainingBalance =
            r.status === 'void' ? 0 : Math.max(0, totalDue - paidAmount);
          const isOverdue =
            (r.status === 'unpaid' ||
              r.status === 'partial' ||
              r.status === 'overdue') &&
            r.due_date < todayIso &&
            remainingBalance > 0;
          const effectiveStatus = isOverdue ? 'overdue' : r.status;
          return {
            invoiceId: r.id,
            invoiceNumber: r.invoice_number,
            contractNumber: r.contract_number,
            studentId: r.student_id,
            studentCode: r.student_code,
            studentName: stUser
              ? `${stUser.firstName} ${stUser.lastName}`
              : r.student_code,
            issuedDate: r.issued_date,
            dueDate: r.due_date,
            effectiveStatus,
            totalDue,
            paidAmount,
            remainingBalance,
            isOverdue,
          };
        });

        const rows = filters.invoiceStatus
          ? mappedInvoices.filter(
              (inv) => inv.effectiveStatus === filters.invoiceStatus,
            )
          : mappedInvoices;

        const paymentsByMethodRes = await tx.query<{
          payment_method: string;
          payments_count: string;
          total_amount: string;
        }>(
          `SELECT
             p.payment_method,
             COUNT(*)::text AS payments_count,
             COALESCE(SUM(p.amount_paid), 0)::text AS total_amount
           FROM payments p
           INNER JOIN invoices i ON i.id = p.invoice_id
           WHERE p.status = 'confirmed'
             AND (p.paid_at AT TIME ZONE 'UTC')::date BETWEEN $1::date AND $2::date
             AND ($3::uuid IS NULL OR i.student_id = $3)
           GROUP BY p.payment_method
           ORDER BY SUM(p.amount_paid) DESC`,
          [range.fromDate, range.toDate, filters.studentId ?? null],
        );

        const paymentMethodBreakdown = paymentsByMethodRes.rows.map((m) => ({
          paymentMethod: m.payment_method,
          paymentsCount: Number(m.payments_count),
          totalAmount: Number(m.total_amount),
        }));

        const nonVoidInvoices = rows.filter((r) => r.effectiveStatus !== 'void');
        const totalInvoiced = nonVoidInvoices.reduce(
          (s, r) => s + r.totalDue,
          0,
        );
        const totalCollected = paymentMethodBreakdown.reduce(
          (s, m) => s + m.totalAmount,
          0,
        );
        const totalOutstanding = nonVoidInvoices.reduce(
          (s, r) => s + r.remainingBalance,
          0,
        );
        const overdueAmount = nonVoidInvoices
          .filter((r) => r.isOverdue)
          .reduce((s, r) => s + r.remainingBalance, 0);

        return {
          ...basePayload,
          reportType: 'finance',
          kpis: {
            totalContractedNet: Number(contractsRes.rows[0]?.net_sum ?? 0),
            totalInvoiced,
            totalCollected,
            totalOutstanding,
            overdueAmount,
            collectionRatePercentage:
              totalInvoiced > 0
                ? Math.round(
                    (nonVoidInvoices.reduce((s, r) => s + r.paidAmount, 0) /
                      totalInvoiced) *
                      100,
                  )
                : 0,
          },
          paymentMethodBreakdown,
          rows,
        };
      }

      // management report (admin & supervisor)
      const gradeSummaryRes = await tx.query<{
        grade_level_id: string;
        grade_level_code: string;
        track: string;
        students_count: string;
        active_students_count: string;
        study_minutes: string;
        avg_completion: string;
        exams_taken: string;
        avg_exam_pct: string;
        interactions_count: string;
      }>(
        `SELECT
           gl.id AS grade_level_id,
           gl.code AS grade_level_code,
           gl.track,
           COUNT(DISTINCT s.id)::text AS students_count,
           COUNT(DISTINCT s.id) FILTER (WHERE s.enrollment_status = 'active')::text AS active_students_count,
           COALESCE(SUM(sl.study_minutes), 0)::text AS study_minutes,
           COALESCE(ROUND(AVG(sl.avg_completion)::numeric, 1), 0)::text AS avg_completion,
           COALESCE(SUM(ex.exams_taken), 0)::text AS exams_taken,
           COALESCE(ROUND(AVG(ex.avg_exam_pct)::numeric, 1), 0)::text AS avg_exam_pct,
           COALESCE(SUM(itr.interactions_count), 0)::text AS interactions_count
         FROM grade_levels gl
         LEFT JOIN students s
           ON s.grade_level_id = gl.id
           AND s.deleted_at IS NULL
           AND ($3::uuid IS NULL OR gl.id = $3)
         LEFT JOIN (
           SELECT
             student_id,
             SUM(actual_minutes) AS study_minutes,
             AVG(completion_percentage) AS avg_completion
           FROM study_logs
           WHERE study_date BETWEEN $1::date AND $2::date
           GROUP BY student_id
         ) sl ON sl.student_id = s.id
         LEFT JOIN (
           SELECT
             es.student_id,
             COUNT(DISTINCT es.exam_id) AS exams_taken,
             AVG(es.percentage) AS avg_exam_pct
           FROM exam_scores es
           INNER JOIN exams e ON e.id = es.exam_id
           WHERE e.exam_date BETWEEN $1::date AND $2::date
           GROUP BY es.student_id
         ) ex ON ex.student_id = s.id
         LEFT JOIN (
           SELECT
             student_id,
             COUNT(*) AS interactions_count
           FROM interactions
           WHERE (occurred_at AT TIME ZONE 'UTC')::date BETWEEN $1::date AND $2::date
           GROUP BY student_id
         ) itr ON itr.student_id = s.id
         WHERE ($3::uuid IS NULL OR gl.id = $3)
         GROUP BY gl.id, gl.code, gl.track, gl.sort_order
         HAVING COUNT(DISTINCT s.id) > 0
         ORDER BY gl.sort_order ASC`,
        [range.fromDate, range.toDate, filters.gradeLevelId ?? null],
      );

      const rows = gradeSummaryRes.rows.map((r) => {
        const mins = Number(r.study_minutes);
        return {
          gradeLevelId: r.grade_level_id,
          gradeLevelCode: r.grade_level_code,
          track: r.track,
          studentsCount: Number(r.students_count),
          activeStudentsCount: Number(r.active_students_count),
          periodStudyMinutes: mins,
          periodStudyHours: round1(mins / 60),
          averageCompletionPercentage: Number(r.avg_completion),
          periodExamsTaken: Number(r.exams_taken),
          averageExamPercentage: Number(r.avg_exam_pct),
          periodInteractionsCount: Number(r.interactions_count),
        };
      });

      const unassignedRes = await tx.query<{unassigned_count: string}>(
        `SELECT COUNT(*)::text AS unassigned_count
         FROM students s
         LEFT JOIN counselor_assignments ca ON ca.student_id = s.id AND ca.is_active = TRUE
         WHERE s.deleted_at IS NULL
           AND s.enrollment_status = 'active'
           AND ca.id IS NULL`,
      );

      const counselorUsers = allUsers.filter(
        (u) => u.role === 'counselor' && u.status === 'active',
      );
      const counselorIds = counselorUsers.map((c) => c.id);

      let totalCapacity = 0;
      let totalAssigned = 0;
      if (counselorIds.length > 0) {
        const capRes = await tx.query<{
          user_id: string;
          max_capacity: number | null;
        }>(
          `SELECT user_id, max_capacity
           FROM profiles
           WHERE user_id = ANY($1::uuid[]) AND deleted_at IS NULL`,
          [counselorIds],
        );
        const capMap = new Map(
          capRes.rows.map((p) => [p.user_id, p.max_capacity ?? 25]),
        );
        totalCapacity = counselorIds.reduce(
          (sum, cid) => sum + (capMap.get(cid) ?? 25),
          0,
        );

        const assignedRes = await tx.query<{assigned_count: string}>(
          `SELECT COUNT(*)::text AS assigned_count
           FROM counselor_assignments
           WHERE is_active = TRUE AND counselor_user_id = ANY($1::uuid[])`,
          [counselorIds],
        );
        totalAssigned = Number(assignedRes.rows[0]?.assigned_count ?? 0);
      }

      const studyAggRes = await tx.query<{
        planned_min: string;
        actual_min: string;
      }>(
        `SELECT
           COALESCE((
             SELECT SUM(spi.planned_minutes)
             FROM study_plan_items spi
             INNER JOIN study_plans sp ON sp.id = spi.study_plan_id
             WHERE sp.status <> 'archived'
               AND spi.scheduled_date BETWEEN $1::date AND $2::date
           ), 0)::text AS planned_min,
           COALESCE((
             SELECT SUM(actual_minutes)
             FROM study_logs
             WHERE study_date BETWEEN $1::date AND $2::date
           ), 0)::text AS actual_min`,
        [range.fromDate, range.toDate],
      );

      const overdueFollowUpsRes = await tx.query<{overdue_count: string}>(
        `SELECT COUNT(*)::text AS overdue_count
         FROM interactions
         WHERE follow_up_status = 'pending'
           AND follow_up_date IS NOT NULL
           AND follow_up_date < CURRENT_DATE`,
      );

      let financeSnapshot: ManagementReportData['financeSnapshot'] = null;
      if (actor.role === 'admin') {
        const finRes = await tx.query<{
          total_invoiced: string;
          paid_on_invoices: string;
          overdue_amount: string;
        }>(
          `SELECT
             COALESCE(SUM(CASE WHEN i.status <> 'void' THEN i.total_due ELSE 0 END), 0)::text AS total_invoiced,
             COALESCE(SUM(CASE WHEN i.status <> 'void' THEN COALESCE(p.paid_sum, 0) ELSE 0 END), 0)::text AS paid_on_invoices,
             COALESCE(SUM(
               CASE
                 WHEN i.status IN ('unpaid', 'partial', 'overdue')
                   AND i.due_date < CURRENT_DATE
                   AND (i.total_due - COALESCE(p.paid_sum, 0)) > 0
                 THEN (i.total_due - COALESCE(p.paid_sum, 0))
                 ELSE 0
               END
             ), 0)::text AS overdue_amount
           FROM invoices i
           LEFT JOIN (
             SELECT invoice_id, SUM(amount_paid) AS paid_sum
             FROM payments
             WHERE status = 'confirmed'
             GROUP BY invoice_id
           ) p ON p.invoice_id = i.id
           WHERE i.issued_date BETWEEN $1::date AND $2::date`,
          [range.fromDate, range.toDate],
        );

        const invTotal = Number(finRes.rows[0]?.total_invoiced ?? 0);
        const collectedOnInvoices = Number(
          finRes.rows[0]?.paid_on_invoices ?? 0,
        );
        const outstanding = Math.max(0, invTotal - collectedOnInvoices);
        const overdue = Number(finRes.rows[0]?.overdue_amount ?? 0);

        const periodPayRes = await tx.query<{collected_period: string}>(
          `SELECT COALESCE(SUM(amount_paid), 0)::text AS collected_period
           FROM payments
           WHERE status = 'confirmed'
             AND (paid_at AT TIME ZONE 'UTC')::date BETWEEN $1::date AND $2::date`,
          [range.fromDate, range.toDate],
        );

        financeSnapshot = {
          totalInvoiced: invTotal,
          totalCollected: Number(periodPayRes.rows[0]?.collected_period ?? 0),
          totalOutstanding: outstanding,
          overdueAmount: overdue,
          collectionRatePercentage:
            invTotal > 0 ? Math.round((collectedOnInvoices / invTotal) * 100) : 0,
        };
      }

      const totalStudents = rows.reduce((s, r) => s + r.studentsCount, 0);
      const activeStudents = rows.reduce(
        (s, r) => s + r.activeStudentsCount,
        0,
      );
      const totalStudyMin = rows.reduce((s, r) => s + r.periodStudyMinutes, 0);
      const plannedMin = Number(studyAggRes.rows[0]?.planned_min ?? 0);
      const actualMin = Number(studyAggRes.rows[0]?.actual_min ?? 0);
      const rowsWithExams = rows.filter((r) => r.periodExamsTaken > 0);
      const avgExamPct =
        rowsWithExams.length > 0
          ? rowsWithExams.reduce((s, r) => s + r.averageExamPercentage, 0) /
            rowsWithExams.length
          : 0;

      return {
        ...basePayload,
        reportType: 'management',
        kpis: {
          totalStudents,
          activeStudents,
          unassignedStudents: Number(
            unassignedRes.rows[0]?.unassigned_count ?? 0,
          ),
          activeCounselors: counselorUsers.length,
          counselorUtilizationPercentage:
            totalCapacity > 0
              ? Math.round((totalAssigned / totalCapacity) * 100)
              : 0,
          periodStudyHours: round1(totalStudyMin / 60),
          periodAdherencePercentage:
            plannedMin > 0 ? Math.round((actualMin / plannedMin) * 100) : 0,
          periodAverageExamPercentage: round1(avgExamPct),
          periodInteractionsCount: rows.reduce(
            (s, r) => s + r.periodInteractionsCount,
            0,
          ),
          overdueFollowUpsCount: Number(
            overdueFollowUpsRes.rows[0]?.overdue_count ?? 0,
          ),
        },
        financeSnapshot,
        rows,
      };
    },
  );
}

export async function recordReportExportAudit(
  pgDb: PgDatabaseHandle,
  actor: ServiceActor,
  report: AnyReportData,
  format: 'xlsx' | 'pdf',
): Promise<void> {
  await withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: 'admin',
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const correlationId = actor.correlationId ?? crypto.randomUUID();
      const safeMetadata = JSON.stringify(
        redactMetadata({
          reportType: report.reportType,
          format,
          jalaliFrom: report.dateRange.jalaliFrom,
          jalaliTo: report.dateRange.jalaliTo,
          rowCount: report.rows.length,
          actorRole: actor.role,
        }),
      );
      await tx.query(
        `INSERT INTO audit_logs (
           actor_user_id, action, target_entity, target_record_id,
           ip_address, correlation_id, metadata
         ) VALUES ($1, 'report.exported', 'reports', NULL, $2::inet, $3, $4::jsonb)`,
        [actor.userId, actor.ipAddress ?? null, correlationId, safeMetadata],
      );
    },
  );
}
