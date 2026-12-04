import {
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Flame,
  Plus,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  EmptyState,
  ErrorState,
  InlineAlert,
  Input,
  LoadingSkeleton,
  Select,
  Textarea,
  useToast,
} from '../../components/ui';
import {ApiRequestError, apiFetch} from '../../lib/apiClient';
import {
  formatMinutesAsPersianDuration,
  formatPersianNumber,
} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate, toIsoDateString} from '../../lib/jalali';
import type {
  AsyncVisualState,
  PlatformNotification,
  PortalScheduleItem,
  StudentAchievement,
  StudentPortalResponse,
  WorkspaceSectionId,
} from '../../types/foundation';
import {
  ExamTrendLineChart,
  StudyProgressChart,
  SubjectMasteryChart,
} from '../education/ProgressCharts';

function resolveNotificationTitle(item: PlatformNotification): string {
  const customTitle = item.messagePayload?.customTitle;
  if (typeof customTitle === 'string' && customTitle.trim().length > 0) {
    return customTitle;
  }
  const translated = t(item.titleKey);
  return translated === item.titleKey ? item.titleKey : translated;
}

function renderAchievementIcon(category: StudentAchievement['category'], unlocked: boolean) {
  const colorClass = unlocked
    ? 'text-[var(--accent-primary)]'
    : 'text-[var(--text-muted)]';
  if (category === 'consistency') {
    return <Flame className={`h-4 w-4 shrink-0 ${colorClass}`} aria-hidden="true" />;
  }
  if (category === 'exam') {
    return <Trophy className={`h-4 w-4 shrink-0 ${colorClass}`} aria-hidden="true" />;
  }
  return <Award className={`h-4 w-4 shrink-0 ${colorClass}`} aria-hidden="true" />;
}

function formatAchievementProgressText(item: StudentAchievement): string {
  if (item.code === 'planAdherenceStar' || item.code === 'examAchiever') {
    return t(`portals.achievements.${item.code}.progress`, {
      current: formatPersianNumber(item.currentValue),
      target: formatPersianNumber(item.targetValue),
    });
  }
  return t(`portals.achievements.${item.code}.progress`, {
    current: formatPersianNumber(item.currentValue),
    target: formatPersianNumber(item.targetValue),
  });
}

export function StudentPortalView({
  token,
  onNavigate,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNotificationsChanged,
  onUnauthorized,
}: {
  token: string;
  onNavigate: (section: WorkspaceSectionId) => void;
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onNotificationsChanged?: () => void;
  onUnauthorized: () => void;
}) {
  const {notify} = useToast();
  const [data, setData] = useState<StudentPortalResponse | null>(null);
  const [viewState, setViewState] = useState<AsyncVisualState>('loading');
  const [chartTab, setChartTab] = useState<'study' | 'exams' | 'subjects'>('study');

  // Quick Study Report modal state
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logPlanItemId, setLogPlanItemId] = useState('');
  const [logSubjectId, setLogSubjectId] = useState('');
  const [logDate, setLogDate] = useState(toIsoDateString());
  const [actualMinutes, setActualMinutes] = useState('90');
  const [completedTests, setCompletedTests] = useState('25');
  const [completionPct, setCompletionPct] = useState('90');
  const [qualityScore, setQualityScore] = useState('4');
  const [studentNote, setStudentNote] = useState('');
  const [logError, setLogError] = useState<string | null>(null);
  const [logSubmitting, setLogSubmitting] = useState(false);

  const loadPortal = useCallback(async () => {
    setViewState('loading');
    try {
      const response = await apiFetch<StudentPortalResponse>('/api/portals/student', {
        token,
        onUnauthorized,
      });
      setData(response);
      setViewState('ready');
    } catch {
      setViewState('error');
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const openQuickLogModal = (item?: PortalScheduleItem) => {
    if (!data) {
      return;
    }
    setLogError(null);
    if (item) {
      setLogPlanItemId(item.id);
      setLogSubjectId(item.subjectId);
      setLogDate(item.scheduledDate);
      setActualMinutes(String(item.plannedMinutes));
      setCompletedTests(String(item.plannedTestCount));
      setCompletionPct('100');
    } else {
      setLogPlanItemId('');
      setLogSubjectId(data.subjects[0]?.id ?? '');
      setLogDate(data.todayIso || toIsoDateString());
      setActualMinutes('90');
      setCompletedTests('20');
      setCompletionPct('85');
    }
    setQualityScore('4');
    setStudentNote('');
    setLogModalOpen(true);
  };

  const handleSubmitStudyLog = async (event: FormEvent) => {
    event.preventDefault();
    if (!data) {
      return;
    }
    setLogError(null);
    setLogSubmitting(true);
    try {
      await apiFetch('/api/education/study-logs', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          studentId: data.profile.studentId,
          studyPlanItemId: logPlanItemId || null,
          subjectId: logSubjectId,
          studyDate: logDate,
          actualMinutes: Number(actualMinutes),
          completedTestCount: Number(completedTests),
          completionPercentage: Number(completionPct),
          qualityScore: Number(qualityScore),
          studentNote: studentNote.trim() || null,
        },
      });
      setLogModalOpen(false);
      notify(t('education.studyReports.submitSuccess'), 'success');
      onNotificationsChanged?.();
      await loadPortal();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setLogError(error.message);
      } else {
        setLogError(t('states.errorDescription'));
      }
    } finally {
      setLogSubmitting(false);
    }
  };

  if (viewState === 'loading') {
    return (
      <div className="space-y-6">
        <LoadingSkeleton rows={3} />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <LoadingSkeleton rows={2} />
          <LoadingSkeleton rows={2} />
          <LoadingSkeleton rows={2} />
          <LoadingSkeleton rows={2} />
        </div>
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  if (viewState === 'error' || !data) {
    return (
      <ErrorState
        title={t('states.errorTitle')}
        description={t('states.errorDescription')}
        onRetry={() => void loadPortal()}
      />
    );
  }

  const {profile, studySummary, examSummary} = data;
  const fullName = `${profile.firstName} ${profile.lastName}`.trim();
  const dailyGoal = Math.max(1, profile.dailyStudyGoalMinutes);
  const dailyGoalPct = Math.min(
    100,
    Math.round((studySummary.todayMinutes / dailyGoal) * 100),
  );

  const scheduleRows =
    data.todaySchedule.length > 0
      ? data.todaySchedule
      : data.upcomingSchedule.length > 0
        ? data.upcomingSchedule
        : data.fallbackSchedule;

  const unlockedCount = data.achievements.filter((a) => a.unlocked).length;

  return (
    <div className="space-y-6">
      {/* Hero Banner with Daily Goal Progress & Quick Study Log CTA */}
      <Card className="bg-[linear-gradient(135deg,var(--bg-surface)_0%,var(--accent-soft)_100%)]">
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                <span className="font-semibold text-[var(--accent-primary)]">
                  {t(`management.grades.${profile.gradeLevelCode}`)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{profile.studentCode}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {profile.counselorName
                    ? t('portals.student.counselorLabel', {
                        name: profile.counselorName,
                      })
                    : t('portals.student.noCounselor')}
                </span>
              </div>

              <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                {t('portals.student.greetingTitle', {name: fullName})}
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                {t('portals.student.greetingSubtitle')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="secondary"
                size="md"
                onClick={() => onNavigate('planning')}
                icon={<CalendarDays className="h-4 w-4" />}
              >
                {t('portals.student.openFullPlanning')}
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => openQuickLogModal()}
                icon={<Plus className="h-4 w-4" />}
              >
                {t('portals.student.quickLogButton')}
              </Button>
            </div>
          </div>

          {/* Daily Goal Progress Track */}
          <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-2">
                <Target
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>{t('portals.student.dailyGoalHeader')}</span>
              </span>
              <div className="flex items-center gap-3 text-[var(--text-secondary)]">
                <span>
                  {t('portals.student.dailyGoalRatio', {
                    done: formatMinutesAsPersianDuration(studySummary.todayMinutes),
                    goal: formatMinutesAsPersianDuration(profile.dailyStudyGoalMinutes),
                  })}
                </span>
                <span className="font-bold text-[var(--accent-primary)]">
                  {t('portals.student.dailyGoalPercent', {
                    percent: formatPersianNumber(dailyGoalPct),
                  })}
                </span>
              </div>
            </div>
            <div className="h-2.5 w-full rounded-md bg-[var(--bg-surface-subtle)] overflow-hidden">
              <div
                className="h-full rounded-md bg-[var(--accent-primary)] transition-all duration-300"
                style={{width: `${dailyGoalPct}%`}}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('portals.student.kpiTodayStudy')}</span>
              <BookOpen className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            </div>
            <p className="text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {formatMinutesAsPersianDuration(studySummary.todayMinutes)}
            </p>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {t('portals.student.kpiTodayMeta', {
                goal: formatMinutesAsPersianDuration(profile.dailyStudyGoalMinutes),
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('portals.student.kpiStreak')}</span>
              <Flame className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
            </div>
            <p className="text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {t('portals.student.kpiStreakDays', {
                days: formatPersianNumber(studySummary.studyStreakDays),
              })}
            </p>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {t('portals.student.unlockedCount', {
                unlocked: formatPersianNumber(unlockedCount),
                total: formatPersianNumber(data.achievements.length),
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('portals.student.kpiWeeklyCompletion')}</span>
              <TrendingUp className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
            </div>
            <p className="text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {t('education.common.percentValue', {
                value: formatPersianNumber(studySummary.averageCompletionPercentage),
              })}
            </p>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {t('portals.student.kpiWeeklyMeta', {
                duration: formatMinutesAsPersianDuration(
                  studySummary.totalMinutesLast14Days,
                ),
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('portals.student.kpiLatestExam')}</span>
              <ClipboardCheck className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            </div>
            <p className="text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {examSummary.latestOverallPercentage !== null
                ? t('education.common.percentValue', {
                    value: formatPersianNumber(examSummary.latestOverallPercentage),
                  })
                : t('education.exams.noScoreYet')}
            </p>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {examSummary.bestTScore !== null
                ? t('portals.student.kpiBestTScore', {
                    score: formatPersianNumber(examSummary.bestTScore),
                  })
                : t('portals.student.recentExamsEmpty')}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Split: Daily Study Schedule + Motivational Achievements */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <Card className="xl:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>{t('portals.student.scheduleTitle')}</CardTitle>
              <CardDescription>
                {data.activePlan
                  ? t('portals.student.activePlanLabel', {
                      title: data.activePlan.title,
                    })
                  : t('portals.student.scheduleSubtitle')}
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigate('planning')}
            >
              {t('portals.student.openFullPlanning')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {data.activePlan?.counselorNotes && (
              <div className="rounded-xl bg-[var(--accent-soft)]/50 border border-[var(--border-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--text-primary)]">
                  {t('education.planning.counselorNotesLabel')}:{' '}
                </span>
                <span>{data.activePlan.counselorNotes}</span>
              </div>
            )}

            {scheduleRows.length === 0 ? (
              <EmptyState
                title={t('portals.student.scheduleEmptyTitle')}
                description={t('portals.student.scheduleEmptyDescription')}
                actionLabel={t('portals.student.quickLogButton')}
                onAction={() => openQuickLogModal()}
              />
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {scheduleRows.map((item) => {
                  const isToday = item.scheduledDate === data.todayIso;
                  const isUpcoming = item.scheduledDate > data.todayIso;
                  const isDone = item.completionPercentage >= 100 || item.loggedMinutes >= item.plannedMinutes;

                  return (
                    <div
                      key={item.id}
                      className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                          <span className="font-semibold text-[var(--accent-primary)]">
                            {isToday
                              ? t('portals.student.todayBadge')
                              : isUpcoming
                                ? t('portals.student.upcomingBadge')
                                : t('portals.student.recentScheduleBadge')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatJalaliDate(item.scheduledDate, 'short')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {t(`education.planning.priorities.${item.priority}`)}
                          </span>
                        </div>

                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          {t(`education.subjects.${item.subjectCode}`)} — {item.topic}
                        </p>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)] tabular-nums">
                          <span>
                            {t('portals.student.scheduleMeta', {
                              minutes: formatMinutesAsPersianDuration(item.plannedMinutes),
                              tests: formatPersianNumber(item.plannedTestCount),
                            })}
                          </span>
                          {item.loggedMinutes > 0 && (
                            <span className="text-[var(--status-success)] font-medium">
                              {t('portals.student.scheduleLoggedMeta', {
                                minutes: formatMinutesAsPersianDuration(item.loggedMinutes),
                                percent: formatPersianNumber(item.completionPercentage),
                              })}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0">
                        <Button
                          variant={isDone ? 'secondary' : 'primary'}
                          size="sm"
                          onClick={() => openQuickLogModal(item)}
                          icon={
                            isDone ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : (
                              <Plus className="h-3.5 w-3.5" />
                            )
                          }
                        >
                          {t('portals.student.logThisItemButton')}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Motivational Achievements */}
        <Card className="xl:col-span-5">
          <CardHeader>
            <div>
              <CardTitle className="inline-flex items-center gap-2">
                <Sparkles
                  className="h-4 w-4 text-[var(--accent-secondary)]"
                  aria-hidden="true"
                />
                <span>{t('portals.student.achievementsTitle')}</span>
              </CardTitle>
              <CardDescription>
                {t('portals.student.achievementsSubtitle')}
              </CardDescription>
            </div>
            <span className="text-xs font-semibold text-[var(--accent-primary)] tabular-nums">
              {t('portals.student.unlockedCount', {
                unlocked: formatPersianNumber(unlockedCount),
                total: formatPersianNumber(data.achievements.length),
              })}
            </span>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.achievements.map((item) => (
              <div
                key={item.code}
                className={[
                  'rounded-xl border p-3.5 space-y-2 transition-colors',
                  item.unlocked
                    ? 'bg-[var(--accent-soft)]/45 border-[var(--accent-primary)]/35'
                    : 'bg-[var(--bg-surface-subtle)]/40 border-[var(--border-subtle)]',
                ].join(' ')}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5">
                      {renderAchievementIcon(item.category, item.unlocked)}
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {t(`portals.achievements.${item.code}.title`)}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {t(`portals.achievements.${item.code}.description`)}
                      </p>
                    </div>
                  </div>
                  <span
                    className={[
                      'text-[11px] font-semibold shrink-0',
                      item.unlocked
                        ? 'text-[var(--status-success)]'
                        : 'text-[var(--text-muted)]',
                    ].join(' ')}
                  >
                    {item.unlocked
                      ? t('portals.student.unlockedState')
                      : t('portals.student.inProgressState')}
                  </span>
                </div>

                <div className="h-2 w-full rounded-md bg-[var(--bg-surface)] overflow-hidden border border-[var(--border-subtle)]">
                  <div
                    className="h-full rounded-md transition-all duration-300"
                    style={{
                      width: `${item.progressPercentage}%`,
                      backgroundColor: item.unlocked
                        ? 'var(--status-success)'
                        : 'var(--accent-primary)',
                    }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span>{formatAchievementProgressText(item)}</span>
                  <span>
                    {t('education.common.percentValue', {
                      value: formatPersianNumber(item.progressPercentage),
                    })}
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Progress Visualization Charts */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>{t('portals.student.progressTitle')}</CardTitle>
            <CardDescription>{t('portals.student.progressSubtitle')}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={chartTab === 'study' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setChartTab('study')}
            >
              {t('portals.student.tabStudyChart')}
            </Button>
            <Button
              variant={chartTab === 'exams' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setChartTab('exams')}
            >
              {t('portals.student.tabExamTrend')}
            </Button>
            <Button
              variant={chartTab === 'subjects' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setChartTab('subjects')}
            >
              {t('portals.student.tabSubjectMastery')}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {chartTab === 'study' ? (
            <StudyProgressChart series={data.studySeries} />
          ) : chartTab === 'exams' ? (
            <ExamTrendLineChart trend={data.examTrend} />
          ) : (
            <SubjectMasteryChart subjects={data.subjectBreakdown} />
          )}
        </CardContent>
      </Card>

      {/* Bottom Grid: Recent Study Reports + Exam Results + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Study Logs & Counselor Feedback */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t('portals.student.recentLogsTitle')}</CardTitle>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigate('studyReports')}
            >
              {t('portals.student.openFullReports')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.recentStudyLogs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                {t('states.emptyDescription')}
              </p>
            ) : (
              data.recentStudyLogs.slice(0, 5).map((log) => (
                <div
                  key={log.id}
                  className="py-2.5 border-b last:border-b-0 border-[var(--border-subtle)] space-y-1"
                >
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {t(`education.subjects.${log.subjectCode}`)}
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {formatJalaliDate(log.studyDate, 'short')}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                    {formatMinutesAsPersianDuration(log.actualMinutes)} ·{' '}
                    {t('education.common.testsUnit', {
                      value: formatPersianNumber(log.completedTestCount),
                    })}{' '}
                    ·{' '}
                    {t('education.common.percentValue', {
                      value: formatPersianNumber(log.completionPercentage),
                    })}
                  </p>
                  {log.counselorFeedback ? (
                    <p className="text-[11px] text-[var(--accent-primary)] leading-relaxed">
                      <span className="font-semibold">
                        {t('portals.student.feedbackPrefix')}{' '}
                      </span>
                      {log.counselorFeedback}
                    </p>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {t('portals.student.awaitingFeedback')}
                    </p>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Recent Exam Results */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t('portals.student.recentExamsTitle')}</CardTitle>
              <CardDescription>
                {t('portals.student.recentExamsSubtitle')}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('exams')}>
              {t('portals.student.openFullExams')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.recentExamScores.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                {t('portals.student.recentExamsEmpty')}
              </p>
            ) : (
              data.recentExamScores.slice(0, 5).map((score) => (
                <div
                  key={score.id}
                  className="py-2.5 border-b last:border-b-0 border-[var(--border-subtle)] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)] truncate">
                      {score.examTitle}
                    </span>
                    <span className="font-bold text-[var(--accent-primary)] tabular-nums shrink-0">
                      {t('education.common.percentValue', {
                        value: formatPersianNumber(score.percentage),
                      })}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                    <span>
                      {score.subjectCode
                        ? t(`education.subjects.${score.subjectCode}`)
                        : t('portals.student.overallScoreLabel')}{' '}
                      · {formatJalaliDate(score.examDate, 'short')}
                    </span>
                    <span
                      className={
                        score.isWeakSubject
                          ? 'text-[var(--status-warning)] font-medium'
                          : ''
                      }
                    >
                      {score.tScore !== null
                        ? `${t('education.exams.columns.tScore')}: ${formatPersianNumber(score.tScore)}`
                        : score.isWeakSubject
                          ? t('education.exams.weakSubjectBadge')
                          : ''}
                    </span>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Notifications */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="inline-flex items-center gap-2">
                <Bell className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t('portals.student.notificationsTitle')}</span>
              </CardTitle>
              <CardDescription>
                {t('portals.student.notificationsSubtitle')}
              </CardDescription>
            </div>
            {data.unreadNotificationCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onMarkAllNotificationsRead();
                  setData((prev) =>
                    prev
                      ? {
                          ...prev,
                          unreadNotificationCount: 0,
                          notifications: prev.notifications.map((n) => ({
                            ...n,
                            isRead: true,
                          })),
                        }
                      : prev,
                  );
                }}
                icon={<CheckCheck className="h-3.5 w-3.5" />}
              >
                {t('operations.notifications.markAllRead')}
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.notifications.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                {t('operations.notifications.emptyTitle')}
              </p>
            ) : (
              data.notifications.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className={[
                    'rounded-xl border p-3 flex items-start justify-between gap-2 transition-colors',
                    item.isRead
                      ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                      : 'border-[var(--accent-primary)]/35 bg-[var(--accent-soft)]/35',
                  ].join(' ')}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                      <span>
                        {t(`operations.notifications.categories.${item.category}`)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatJalaliDate(item.createdAt, 'short')}</span>
                    </div>
                    <p
                      className={[
                        'text-xs',
                        item.isRead
                          ? 'text-[var(--text-secondary)]'
                          : 'font-semibold text-[var(--text-primary)]',
                      ].join(' ')}
                    >
                      {resolveNotificationTitle(item)}
                    </p>
                  </div>

                  {!item.isRead && (
                    <button
                      type="button"
                      onClick={() => {
                        onMarkNotificationRead(item.id);
                        setData((prev) =>
                          prev
                            ? {
                                ...prev,
                                unreadNotificationCount: Math.max(
                                  0,
                                  prev.unreadNotificationCount - 1,
                                ),
                                notifications: prev.notifications.map((n) =>
                                  n.id === item.id ? {...n, isRead: true} : n,
                                ),
                              }
                            : prev,
                        );
                      }}
                      aria-label={t('operations.notifications.markRead')}
                      title={t('operations.notifications.markRead')}
                      className="p-1.5 rounded-lg text-[var(--accent-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer shrink-0"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Quick Study Report Submission Dialog */}
      <Dialog
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        title={t('education.studyReports.modalSubmitTitle')}
        size="md"
      >
        <form onSubmit={handleSubmitStudyLog} className="space-y-4">
          {logError && <InlineAlert tone="error" title={logError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('education.studyReports.subjectLabel')}
              value={logSubjectId}
              onChange={(event) => setLogSubjectId(event.target.value)}
              options={data.subjects.map((sub) => ({
                value: sub.id,
                label: t(`education.subjects.${sub.code}`),
              }))}
              required
            />
            <Input
              label={t('education.studyReports.studyDateLabel')}
              type="date"
              dir="ltr"
              value={logDate}
              onChange={(event) => setLogDate(event.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('education.studyReports.actualMinutesLabel')}
              type="number"
              dir="ltr"
              min={1}
              max={960}
              value={actualMinutes}
              onChange={(event) => setActualMinutes(event.target.value)}
              required
            />
            <Input
              label={t('education.studyReports.completedTestsLabel')}
              type="number"
              dir="ltr"
              min={0}
              max={2000}
              value={completedTests}
              onChange={(event) => setCompletedTests(event.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('education.studyReports.completionLabel')}
              type="number"
              dir="ltr"
              min={0}
              max={100}
              value={completionPct}
              onChange={(event) => setCompletionPct(event.target.value)}
              required
            />
            <Select
              label={t('education.studyReports.qualityLabel')}
              value={qualityScore}
              onChange={(event) => setQualityScore(event.target.value)}
              options={[1, 2, 3, 4, 5].map((score) => ({
                value: String(score),
                label: t('education.studyReports.qualityRating', {
                  score: formatPersianNumber(score),
                }),
              }))}
              required
            />
          </div>

          <Textarea
            label={t('education.studyReports.studentNoteLabel')}
            value={studentNote}
            onChange={(event) => setStudentNote(event.target.value)}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setLogModalOpen(false)}
              disabled={logSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={logSubmitting}>
              {t('education.studyReports.submitButton')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
