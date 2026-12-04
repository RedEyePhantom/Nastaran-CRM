import {z} from 'zod';
import type {AuthStore} from '../../db/authStore.ts';
import {
  withActorTransaction,
  type PgDatabaseHandle,
  type PgSessionClient,
} from '../../db/pgClient.ts';
import {syncAuthUsersToPg} from '../admin/adminService.ts';
import {DomainServiceError, type ServiceActor} from '../core/coreDataService.ts';

const uuidSchema = z.string().uuid();

type RawExamScoreRow = {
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
}

function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function computeStudyStreakDays(loggedDates: Set<string>, todayIso: string): number {
  if (loggedDates.size === 0) {
    return 0;
  }
  const yesterdayIso = addDaysToIsoDate(todayIso, -1);
  let cursor = loggedDates.has(todayIso)
    ? todayIso
    : loggedDates.has(yesterdayIso)
      ? yesterdayIso
      : null;

  if (!cursor) {
    return 0;
  }

  let streak = 0;
  while (loggedDates.has(cursor)) {
    streak += 1;
    cursor = addDaysToIsoDate(cursor, -1);
  }
  return streak;
}

async function buildStudySummaryAndSeries(
  tx: PgSessionClient,
  studentId: string,
  todayIso: string,
  nameByUserId: Map<string, string>,
) {
  const logsRes = await tx.query<{
    id: string;
    student_id: string;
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
     INNER JOIN subjects sub ON sub.id = sl.subject_id
     LEFT JOIN study_plan_items spi ON spi.id = sl.study_plan_item_id
     WHERE sl.student_id = $1
     ORDER BY sl.study_date DESC, sl.created_at DESC`,
    [studentId],
  );

  const plannedRows = await tx.query<{
    scheduled_date: string;
    planned_minutes: string;
  }>(
    `SELECT spi.scheduled_date::text, COALESCE(SUM(spi.planned_minutes), 0)::text AS planned_minutes
     FROM study_plan_items spi
     INNER JOIN study_plans sp ON sp.id = spi.study_plan_id
     WHERE sp.student_id = $1 AND sp.status <> 'draft'
     GROUP BY spi.scheduled_date`,
    [studentId],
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

  const fourteenDaysAgoIso = addDaysToIsoDate(todayIso, -13);
  const loggedDateSet = new Set<string>();
  let totalMinutesAllTime = 0;
  let totalMinutesLast14Days = 0;
  let todayMinutes = 0;
  let totalTestsLast14Days = 0;
  let completionSum = 0;
  let qualitySum = 0;
  let reviewedCount = 0;

  const recentLogs = logsRes.rows.slice(0, 8).map((r) => ({
    id: r.id,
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
    reviewedByName: r.reviewed_by_user_id
      ? (nameByUserId.get(r.reviewed_by_user_id) ?? null)
      : null,
    reviewedAt: r.reviewed_at,
  }));

  for (const row of logsRes.rows) {
    loggedDateSet.add(row.study_date);
    totalMinutesAllTime += row.actual_minutes;
    completionSum += row.completion_percentage;
    qualitySum += row.quality_score;
    if (row.reviewed_at) {
      reviewedCount += 1;
    }
    if (row.study_date === todayIso) {
      todayMinutes += row.actual_minutes;
    }
    if (row.study_date >= fourteenDaysAgoIso && row.study_date <= todayIso) {
      totalMinutesLast14Days += row.actual_minutes;
      totalTestsLast14Days += row.completed_test_count;
    }

    const bucket = seriesMap.get(row.study_date) ?? {
      date: row.study_date,
      actualMinutes: 0,
      plannedMinutes: plannedByDate.get(row.study_date) ?? 0,
      completionSum: 0,
      logCount: 0,
      completedTestCount: 0,
    };
    bucket.actualMinutes += row.actual_minutes;
    bucket.completionSum += row.completion_percentage;
    bucket.logCount += 1;
    bucket.completedTestCount += row.completed_test_count;
    seriesMap.set(row.study_date, bucket);
  }

  const series = [...seriesMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14)
    .map((pt) => ({
      date: pt.date,
      actualMinutes: pt.actualMinutes,
      plannedMinutes: pt.plannedMinutes,
      averageCompletionPercentage:
        pt.logCount > 0 ? Math.round(pt.completionSum / pt.logCount) : 0,
      completedTestCount: pt.completedTestCount,
    }));

  const totalLogs = logsRes.rows.length;
  const averageCompletionPercentage =
    totalLogs > 0 ? Math.round(completionSum / totalLogs) : 0;
  const averageQualityScore =
    totalLogs > 0 ? Number((qualitySum / totalLogs).toFixed(1)) : 0;
  const adherencePercentage =
    totalPlannedMinutes > 0
      ? Math.min(100, Math.round((totalMinutesAllTime / totalPlannedMinutes) * 100))
      : averageCompletionPercentage;

  return {
    summary: {
      totalLogs,
      todayMinutes,
      totalMinutesLast14Days,
      totalMinutesAllTime,
      totalPlannedMinutes,
      totalTestsLast14Days,
      averageCompletionPercentage,
      averageQualityScore,
      adherencePercentage,
      reviewedCount,
      studyStreakDays: computeStudyStreakDays(loggedDateSet, todayIso),
    },
    series,
    recentLogs,
  };
}

async function buildExamProgress(tx: PgSessionClient, studentId: string) {
  const scoresRes = await tx.query<RawExamScoreRow>(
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
     WHERE es.student_id = $1
     ORDER BY e.exam_date ASC, sub.code ASC NULLS FIRST`,
    [studentId],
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

  const studyBySubjectRes = await tx.query<{
    subject_id: string;
    total_minutes: string;
  }>(
    `SELECT subject_id, COALESCE(SUM(actual_minutes), 0)::text AS total_minutes
     FROM study_logs
     WHERE student_id = $1
     GROUP BY subject_id`,
    [studentId],
  );
  const studyMinutesMap = new Map<string, number>();
  for (const row of studyBySubjectRes.rows) {
    studyMinutesMap.set(row.subject_id, Number(row.total_minutes));
  }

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
          ? Math.round(tScoreList.reduce((sum, v) => sum + v, 0) / tScoreList.length)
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
        (sorted.reduce((sum, r) => sum + r.percentage, 0) / sorted.length).toFixed(2),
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
  const latestExam = examTrend.length > 0 ? examTrend[examTrend.length - 1] : null;
  const averagePercentage =
    examTrend.length > 0
      ? Number(
          (
            examTrend.reduce((sum, e) => sum + e.overallPercentage, 0) / examTrend.length
          ).toFixed(2),
        )
      : null;

  return {
    summary: {
      examsTakenCount: examTrend.length,
      latestOverallPercentage: latestExam ? latestExam.overallPercentage : null,
      bestTScore: tScores.length > 0 ? Math.max(...tScores) : null,
      averagePercentage,
      weakSubjectsCount: subjectBreakdown.filter((s) => s.isWeakLatest).length,
    },
    examTrend,
    subjectBreakdown,
    recentScores: [...scores].reverse().slice(0, 10),
  };
}

async function fetchUserNotifications(tx: PgSessionClient, userId: string) {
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
     LIMIT 20`,
    [userId],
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
}

function buildStudentAchievements(params: {
  totalLogs: number;
  studyStreakDays: number;
  todayMinutes: number;
  dailyStudyGoalMinutes: number;
  averageCompletionPercentage: number;
  examsTakenCount: number;
  latestOverallPercentage: number | null;
}) {
  const items = [
    {
      code: 'firstStudyLog',
      category: 'consistency' as const,
      currentValue: Math.min(1, params.totalLogs),
      targetValue: 1,
      unlocked: params.totalLogs >= 1,
    },
    {
      code: 'dailyGoalMaster',
      category: 'goal' as const,
      currentValue:
        params.dailyStudyGoalMinutes > 0
          ? Math.min(params.dailyStudyGoalMinutes, params.todayMinutes)
          : 0,
      targetValue: Math.max(1, params.dailyStudyGoalMinutes),
      unlocked:
        params.dailyStudyGoalMinutes > 0 &&
        params.todayMinutes >= params.dailyStudyGoalMinutes,
    },
    {
      code: 'threeDayStreak',
      category: 'consistency' as const,
      currentValue: Math.min(3, params.studyStreakDays),
      targetValue: 3,
      unlocked: params.studyStreakDays >= 3,
    },
    {
      code: 'planAdherenceStar',
      category: 'goal' as const,
      currentValue:
        params.totalLogs >= 3
          ? Math.min(80, params.averageCompletionPercentage)
          : 0,
      targetValue: 80,
      unlocked: params.totalLogs >= 3 && params.averageCompletionPercentage >= 80,
    },
    {
      code: 'sevenDayStreak',
      category: 'consistency' as const,
      currentValue: Math.min(7, params.studyStreakDays),
      targetValue: 7,
      unlocked: params.studyStreakDays >= 7,
    },
    {
      code: 'examAchiever',
      category: 'exam' as const,
      currentValue:
        params.examsTakenCount >= 1
          ? Math.max(0, Math.min(70, Math.round(params.latestOverallPercentage ?? 0)))
          : 0,
      targetValue: 70,
      unlocked:
        params.examsTakenCount >= 1 && (params.latestOverallPercentage ?? 0) >= 70,
    },
  ];

  return items.map((item) => ({
    ...item,
    progressPercentage: Math.min(
      100,
      Math.max(0, Math.round((item.currentValue / item.targetValue) * 100)),
    ),
  }));
}

async function loadParentMetadataHelpers(
  pgDb: PgDatabaseHandle,
  studentIds: string[],
): Promise<{
  counselorByStudentId: Map<string, string>;
  guardianById: Map<string, string>;
}> {
  if (studentIds.length === 0) {
    return {
      counselorByStudentId: new Map(),
      guardianById: new Map(),
    };
  }

  return withActorTransaction(
    pgDb,
    {systemContext: 'auth', role: 'admin', enforceAppRole: 'nastaran_app'},
    async (tx) => {
      const caRes = await tx.query<{
        student_id: string;
        counselor_user_id: string;
      }>(
        `SELECT student_id, counselor_user_id
         FROM counselor_assignments
         WHERE student_id = ANY($1::uuid[]) AND is_active = TRUE`,
        [studentIds],
      );

      const gRes = await tx.query<{
        guardian_id: string;
        user_id: string;
      }>(
        `SELECT DISTINCT g.id AS guardian_id, g.user_id
         FROM student_guardians sg
         INNER JOIN guardians g ON g.id = sg.guardian_id
         WHERE sg.student_id = ANY($1::uuid[]) AND g.deleted_at IS NULL`,
        [studentIds],
      );

      const counselorByStudentId = new Map<string, string>();
      for (const row of caRes.rows) {
        counselorByStudentId.set(row.student_id, row.counselor_user_id);
      }

      const guardianById = new Map<string, string>();
      for (const row of gRes.rows) {
        guardianById.set(row.guardian_id, row.user_id);
      }

      return {counselorByStudentId, guardianById};
    },
  );
}

export async function getStudentPortalDashboard(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
) {
  if (actor.role !== 'student') {
    throw new DomainServiceError(
      'FORBIDDEN_PORTAL_ACCESS',
      'Student portal is restricted to student accounts',
      403,
    );
  }

  await syncAuthUsersToPg(authStore, pgDb);
  const authUsers = authStore.listUsersForPgSync();
  const userById = new Map(authUsers.map((u) => [u.id, u]));
  const nameByUserId = new Map(
    authUsers.map((u) => [u.id, `${u.firstName} ${u.lastName}`]),
  );
  const todayIso = new Date().toISOString().slice(0, 10);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const stuRes = await tx.query<{
        id: string;
        user_id: string;
        student_code: string;
        grade_level_code: string;
        track: string;
        academic_year_code: string;
        school_name: string | null;
        target_major: string | null;
        enrollment_status: string;
        daily_study_goal_minutes: number;
        counselor_user_id: string | null;
      }>(
        `SELECT
           s.id,
           s.user_id,
           s.student_code,
           gl.code AS grade_level_code,
           gl.track,
           ay.code AS academic_year_code,
           s.school_name,
           s.target_major,
           s.enrollment_status,
           s.daily_study_goal_minutes,
           ca.counselor_user_id
         FROM students s
         INNER JOIN grade_levels gl ON gl.id = s.grade_level_id
         INNER JOIN academic_years ay ON ay.id = s.academic_year_id
         LEFT JOIN counselor_assignments ca
           ON ca.student_id = s.id AND ca.is_active = TRUE
         WHERE s.user_id = $1 AND s.deleted_at IS NULL
         LIMIT 1`,
        [actor.userId],
      );

      if (stuRes.rows.length === 0) {
        throw new DomainServiceError(
          'STUDENT_PROFILE_NOT_FOUND',
          'Student profile not found for current account',
          404,
        );
      }

      const stu = stuRes.rows[0];
      const selfUser = userById.get(stu.user_id);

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

      const plansRes = await tx.query<{
        id: string;
        title: string;
        week_start_date: string;
        week_end_date: string;
        status: string;
        counselor_notes: string | null;
      }>(
        `SELECT id, title, week_start_date::text, week_end_date::text, status, counselor_notes
         FROM study_plans
         WHERE student_id = $1 AND status <> 'draft'
         ORDER BY week_start_date DESC, created_at DESC
         LIMIT 5`,
        [stu.id],
      );

      const planIds = plansRes.rows.map((p) => p.id);
      const scheduleItemsRes =
        planIds.length === 0
          ? {rows: []}
          : await tx.query<{
              id: string;
              study_plan_id: string;
              plan_title: string;
              subject_id: string;
              subject_code: string;
              scheduled_date: string;
              topic: string;
              planned_minutes: number;
              planned_test_count: number;
              priority: string;
              sort_order: number;
              logged_minutes: string;
              logged_test_count: string;
              max_completion: string | null;
            }>(
              `SELECT
                 spi.id,
                 spi.study_plan_id,
                 sp.title AS plan_title,
                 spi.subject_id,
                 sub.code AS subject_code,
                 spi.scheduled_date::text,
                 spi.topic,
                 spi.planned_minutes,
                 spi.planned_test_count,
                 spi.priority,
                 spi.sort_order,
                 COALESCE(SUM(sl.actual_minutes), 0)::text AS logged_minutes,
                 COALESCE(SUM(sl.completed_test_count), 0)::text AS logged_test_count,
                 MAX(sl.completion_percentage)::text AS max_completion
               FROM study_plan_items spi
               INNER JOIN study_plans sp ON sp.id = spi.study_plan_id
               INNER JOIN subjects sub ON sub.id = spi.subject_id
               LEFT JOIN study_logs sl ON sl.study_plan_item_id = spi.id
               WHERE spi.study_plan_id = ANY($1::uuid[])
               GROUP BY spi.id, sp.title, sub.code
               ORDER BY spi.scheduled_date ASC, spi.sort_order ASC`,
              [planIds],
            );

      const allScheduleItems = scheduleItemsRes.rows.map((item) => {
        const loggedMinutes = Number(item.logged_minutes);
        const completionPercentage =
          item.max_completion !== null
            ? Number(item.max_completion)
            : item.planned_minutes > 0
              ? Math.min(100, Math.round((loggedMinutes / item.planned_minutes) * 100))
              : 0;

        return {
          id: item.id,
          studyPlanId: item.study_plan_id,
          planTitle: item.plan_title,
          subjectId: item.subject_id,
          subjectCode: item.subject_code,
          scheduledDate: item.scheduled_date,
          topic: item.topic,
          plannedMinutes: item.planned_minutes,
          plannedTestCount: item.planned_test_count,
          priority: item.priority as 'low' | 'normal' | 'high',
          loggedMinutes,
          loggedTestCount: Number(item.logged_test_count),
          completionPercentage,
        };
      });

      const todaySchedule = allScheduleItems.filter(
        (item) => item.scheduledDate === todayIso,
      );
      const upcomingSchedule = allScheduleItems
        .filter((item) => item.scheduledDate > todayIso)
        .slice(0, 8);
      const recentSchedule =
        todaySchedule.length === 0 && upcomingSchedule.length === 0
          ? allScheduleItems.slice(0, 8)
          : [];

      const activePlanRow =
        plansRes.rows.find((p) => p.status === 'published') ??
        plansRes.rows[0] ??
        null;

      const studyData = await buildStudySummaryAndSeries(
        tx,
        stu.id,
        todayIso,
        nameByUserId,
      );
      const examData = await buildExamProgress(tx, stu.id);
      const notifData = await fetchUserNotifications(tx, actor.userId);

      const achievements = buildStudentAchievements({
        totalLogs: studyData.summary.totalLogs,
        studyStreakDays: studyData.summary.studyStreakDays,
        todayMinutes: studyData.summary.todayMinutes,
        dailyStudyGoalMinutes: stu.daily_study_goal_minutes,
        averageCompletionPercentage: studyData.summary.averageCompletionPercentage,
        examsTakenCount: examData.summary.examsTakenCount,
        latestOverallPercentage: examData.summary.latestOverallPercentage,
      });

      return {
        todayIso,
        profile: {
          studentId: stu.id,
          studentCode: stu.student_code,
          firstName: selfUser?.firstName ?? stu.student_code,
          lastName: selfUser?.lastName ?? '',
          gradeLevelCode: stu.grade_level_code,
          track: stu.track,
          academicYearCode: stu.academic_year_code,
          schoolName: stu.school_name,
          targetMajor: stu.target_major,
          enrollmentStatus: stu.enrollment_status,
          dailyStudyGoalMinutes: stu.daily_study_goal_minutes,
          counselorName: stu.counselor_user_id
            ? (nameByUserId.get(stu.counselor_user_id) ?? null)
            : null,
        },
        activePlan: activePlanRow
          ? {
              id: activePlanRow.id,
              title: activePlanRow.title,
              weekStartDate: activePlanRow.week_start_date,
              weekEndDate: activePlanRow.week_end_date,
              status: activePlanRow.status,
              counselorNotes: activePlanRow.counselor_notes,
            }
          : null,
        todaySchedule,
        upcomingSchedule,
        fallbackSchedule: recentSchedule,
        subjects: subjectsRes.rows.map((s) => ({
          id: s.id,
          code: s.code,
          track: s.track,
          isSpecialized: s.is_specialized,
        })),
        studySummary: studyData.summary,
        studySeries: studyData.series,
        recentStudyLogs: studyData.recentLogs,
        examSummary: examData.summary,
        examTrend: examData.examTrend,
        subjectBreakdown: examData.subjectBreakdown,
        recentExamScores: examData.recentScores,
        achievements,
        notifications: notifData.notifications,
        unreadNotificationCount: notifData.unreadCount,
      };
    },
  );
}

export async function getParentPortalDashboard(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  requestedStudentId?: string,
) {
  if (actor.role !== 'parent') {
    throw new DomainServiceError(
      'FORBIDDEN_PORTAL_ACCESS',
      'Parent portal is restricted to guardian accounts',
      403,
    );
  }

  if (requestedStudentId) {
    const validUuid = uuidSchema.safeParse(requestedStudentId);
    if (!validUuid.success) {
      throw new DomainServiceError('VALIDATION_ERROR', 'Invalid studentId format', 400);
    }
  }

  await syncAuthUsersToPg(authStore, pgDb);
  const authUsers = authStore.listUsersForPgSync();
  const userById = new Map(authUsers.map((u) => [u.id, u]));
  const nameByUserId = new Map(
    authUsers.map((u) => [u.id, `${u.firstName} ${u.lastName}`]),
  );
  const todayIso = new Date().toISOString().slice(0, 10);

  const txResult = await withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const linkedRes = await tx.query<{
        student_id: string;
        student_user_id: string;
        student_code: string;
        grade_level_code: string;
        track: string;
        academic_year_code: string;
        school_name: string | null;
        target_major: string | null;
        enrollment_status: string;
        daily_study_goal_minutes: number;
        relationship_type: string;
        is_primary_contact: boolean;
        can_view_finance: boolean;
      }>(
        `SELECT
           s.id AS student_id,
           s.user_id AS student_user_id,
           s.student_code,
           gl.code AS grade_level_code,
           gl.track,
           ay.code AS academic_year_code,
           s.school_name,
           s.target_major,
           s.enrollment_status,
           s.daily_study_goal_minutes,
           sg.relationship_type,
           sg.is_primary_contact,
           sg.can_view_finance
         FROM student_guardians sg
         INNER JOIN guardians g ON g.id = sg.guardian_id
         INNER JOIN students s ON s.id = sg.student_id
         INNER JOIN grade_levels gl ON gl.id = s.grade_level_id
         INNER JOIN academic_years ay ON ay.id = s.academic_year_id
         WHERE g.user_id = $1
           AND g.deleted_at IS NULL
           AND s.deleted_at IS NULL
         ORDER BY sg.is_primary_contact DESC, s.student_code ASC`,
        [actor.userId],
      );

      if (linkedRes.rows.length === 0) {
        throw new DomainServiceError(
          'GUARDIAN_LINK_REQUIRED',
          'No linked students found for this guardian account',
          403,
        );
      }

      const selectedRow = requestedStudentId
        ? linkedRes.rows.find((row) => row.student_id === requestedStudentId)
        : linkedRes.rows[0];

      if (!selectedRow) {
        throw new DomainServiceError(
          'GUARDIAN_LINK_REQUIRED',
          'Guardian is not linked to this student',
          403,
        );
      }

      const studyData = await buildStudySummaryAndSeries(
        tx,
        selectedRow.student_id,
        todayIso,
        nameByUserId,
      );
      const examData = await buildExamProgress(tx, selectedRow.student_id);
      const notifData = await fetchUserNotifications(tx, actor.userId);

      // Strictly omit private_notes from SQL query for parent defense-in-depth
      const interactionsRes = await tx.query<{
        id: string;
        counselor_user_id: string;
        guardian_id: string | null;
        channel: string;
        occurred_at: string;
        duration_minutes: number;
        summary: string;
        follow_up_date: string | null;
        follow_up_status: string;
      }>(
        `SELECT
           i.id,
           i.counselor_user_id,
           i.guardian_id,
           i.channel,
           i.occurred_at::text,
           i.duration_minutes,
           i.summary,
           i.follow_up_date::text,
           i.follow_up_status
         FROM interactions i
         WHERE i.student_id = $1
         ORDER BY i.occurred_at DESC, i.created_at DESC
         LIMIT 20`,
        [selectedRow.student_id],
      );

      let financeSummary: {
        totalInvoiced: number;
        totalPaid: number;
        outstandingBalance: number;
        overdueAmount: number;
        overdueInvoicesCount: number;
        nextDueDate: string | null;
      } | null = null;

      if (selectedRow.can_view_finance) {
        const invRes = await tx.query<{
          id: string;
          total_due: string;
          due_date: string;
          status: string;
          paid_amount: string;
        }>(
          `SELECT
             inv.id,
             inv.total_due::text,
             inv.due_date::text,
             inv.status,
             COALESCE(SUM(CASE WHEN p.status = 'confirmed' THEN p.amount_paid ELSE 0 END), 0)::text AS paid_amount
           FROM invoices inv
           LEFT JOIN payments p ON p.invoice_id = inv.id
           WHERE inv.student_id = $1
           GROUP BY inv.id`,
          [selectedRow.student_id],
        );

        let totalInvoiced = 0;
        let totalPaid = 0;
        let outstandingBalance = 0;
        let overdueAmount = 0;
        let overdueInvoicesCount = 0;
        const upcomingDueDates: string[] = [];

        for (const inv of invRes.rows) {
          if (inv.status === 'void') {
            continue;
          }
          const due = Number(inv.total_due);
          const paid = Number(inv.paid_amount);
          const remaining = Math.max(0, due - paid);
          totalInvoiced += due;
          totalPaid += paid;
          outstandingBalance += remaining;

          if (remaining > 0 && inv.due_date < todayIso) {
            overdueAmount += remaining;
            overdueInvoicesCount += 1;
          } else if (remaining > 0) {
            upcomingDueDates.push(inv.due_date);
          }
        }

        upcomingDueDates.sort((a, b) => a.localeCompare(b));
        financeSummary = {
          totalInvoiced,
          totalPaid,
          outstandingBalance,
          overdueAmount,
          overdueInvoicesCount,
          nextDueDate: upcomingDueDates[0] ?? null,
        };
      }

      return {
        linkedRows: linkedRes.rows,
        selectedRow,
        studyData,
        examData,
        interactionsRows: interactionsRes.rows,
        notifData,
        financeSummary,
      };
    },
  );

  // Run sequential post-tx lookup outside parent RLS tx to resolve counselor & guardian names safely
  const helpers = await loadParentMetadataHelpers(
    pgDb,
    txResult.linkedRows.map((r) => r.student_id),
  );

  const linkedChildren = txResult.linkedRows.map((row) => {
    const stuUser = userById.get(row.student_user_id);
    const counselorUserId = helpers.counselorByStudentId.get(row.student_id) ?? null;
    return {
      studentId: row.student_id,
      studentCode: row.student_code,
      firstName: stuUser?.firstName ?? row.student_code,
      lastName: stuUser?.lastName ?? '',
      gradeLevelCode: row.grade_level_code,
      track: row.track,
      academicYearCode: row.academic_year_code,
      schoolName: row.school_name,
      targetMajor: row.target_major,
      enrollmentStatus: row.enrollment_status,
      dailyStudyGoalMinutes: row.daily_study_goal_minutes,
      relationshipType: row.relationship_type,
      isPrimaryContact: row.is_primary_contact,
      canViewFinance: row.can_view_finance,
      counselorName: counselorUserId
        ? (nameByUserId.get(counselorUserId) ?? null)
        : null,
    };
  });

  const childProfile =
    linkedChildren.find((c) => c.studentId === txResult.selectedRow.student_id) ??
    linkedChildren[0];

  const counselingUpdates = txResult.interactionsRows.map((i) => {
    const guardianUserId = i.guardian_id
      ? helpers.guardianById.get(i.guardian_id)
      : undefined;
    return {
      id: i.id,
      channel: i.channel as
        | 'phone_call'
        | 'in_person'
        | 'online_video'
        | 'parent_meeting',
      occurredAt: i.occurred_at,
      durationMinutes: i.duration_minutes,
      summary: i.summary,
      counselorName: nameByUserId.get(i.counselor_user_id) ?? '',
      guardianName: guardianUserId ? (nameByUserId.get(guardianUserId) ?? null) : null,
      followUpDate: i.follow_up_date,
      followUpStatus: i.follow_up_status as
        | 'none'
        | 'pending'
        | 'completed'
        | 'cancelled',
      isOverdue:
        i.follow_up_status === 'pending' &&
        i.follow_up_date !== null &&
        i.follow_up_date < todayIso,
    };
  });

  return {
    todayIso,
    linkedChildren,
    childProfile,
    studySummary: txResult.studyData.summary,
    studySeries: txResult.studyData.series,
    recentStudyLogs: txResult.studyData.recentLogs,
    examSummary: txResult.examData.summary,
    examTrend: txResult.examData.examTrend,
    subjectBreakdown: txResult.examData.subjectBreakdown,
    recentExamScores: txResult.examData.recentScores,
    counselingUpdates,
    financeSummary: txResult.financeSummary,
    notifications: txResult.notifData.notifications,
    unreadNotificationCount: txResult.notifData.unreadCount,
  };
}
