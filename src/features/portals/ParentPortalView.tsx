import {
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ClipboardCheck,
  GraduationCap,
  Lock,
  MessageSquare,
  TrendingUp,
  UserCheck,
  Wallet,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingSkeleton,
  Select,
} from '../../components/ui';
import {ApiRequestError, apiFetch} from '../../lib/apiClient';
import {
  formatCurrency,
  formatMinutesAsPersianDuration,
  formatPersianNumber,
} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate} from '../../lib/jalali';
import type {
  AsyncVisualState,
  ParentPortalResponse,
  PlatformNotification,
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

export function ParentPortalView({
  token,
  onNavigate,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onUnauthorized,
}: {
  token: string;
  onNavigate: (section: WorkspaceSectionId) => void;
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onUnauthorized: () => void;
}) {
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [data, setData] = useState<ParentPortalResponse | null>(null);
  const [viewState, setViewState] = useState<AsyncVisualState>('loading');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [examTab, setExamTab] = useState<'trend' | 'subjects'>('trend');

  const loadPortal = useCallback(
    async (studentOverride?: string) => {
      setViewState('loading');
      setErrorCode(null);
      try {
        const targetId =
          studentOverride !== undefined ? studentOverride : selectedStudentId;
        const qs = targetId ? `?studentId=${encodeURIComponent(targetId)}` : '';
        const response = await apiFetch<ParentPortalResponse>(
          `/api/portals/parent${qs}`,
          {
            token,
            onUnauthorized,
          },
        );
        setData(response);
        if (!targetId && response.childProfile?.studentId) {
          setSelectedStudentId(response.childProfile.studentId);
        }
        setViewState('ready');
      } catch (error) {
        if (error instanceof ApiRequestError) {
          setErrorCode(error.errorCode);
        }
        setViewState('error');
      }
    },
    [token, onUnauthorized, selectedStudentId],
  );

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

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
    if (errorCode === 'GUARDIAN_LINK_REQUIRED') {
      return (
        <Card>
          <CardContent>
            <EmptyState
              title={t('portals.parent.noLinkedChildTitle')}
              description={t('portals.parent.noLinkedChildDescription')}
            />
          </CardContent>
        </Card>
      );
    }
    return (
      <ErrorState
        title={t('states.errorTitle')}
        description={t('states.errorDescription')}
        onRetry={() => void loadPortal()}
      />
    );
  }

  const {childProfile, studySummary, examSummary, counselingUpdates} = data;
  const childFullName = `${childProfile.firstName} ${childProfile.lastName}`.trim();
  const pendingFollowUps = counselingUpdates.filter(
    (u) => u.followUpStatus === 'pending',
  ).length;

  return (
    <div className="space-y-6">
      {/* Header & Linked Child Selector */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            {t('portals.parent.title')}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {t('portals.parent.subtitle')}
          </p>
        </div>

        {data.linkedChildren.length > 1 && (
          <div className="w-full sm:w-72">
            <Select
              label={t('portals.parent.childSelectorLabel')}
              value={childProfile.studentId}
              onChange={(event) => {
                const nextId = event.target.value;
                setSelectedStudentId(nextId);
                void loadPortal(nextId);
              }}
              options={data.linkedChildren.map((child) => ({
                value: child.studentId,
                label: `${child.firstName} ${child.lastName} (${child.studentCode})`,
              }))}
            />
          </div>
        )}
      </div>

      {/* Linked Child Profile Summary */}
      <Card className="bg-[linear-gradient(135deg,var(--bg-surface)_0%,var(--accent-soft)_100%)]">
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="h-12 w-12 rounded-2xl bg-[var(--accent-primary)] text-white flex items-center justify-center shrink-0">
                <GraduationCap className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                  <span className="font-semibold text-[var(--accent-primary)]">
                    {t('portals.parent.relationshipTag', {
                      relation: t(
                        `management.students.relationships.${childProfile.relationshipType}`,
                      ),
                    })}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {t('portals.parent.studentCodeLabel', {
                      code: childProfile.studentCode,
                    })}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {t(`management.students.statuses.${childProfile.enrollmentStatus}`)}
                  </span>
                </div>

                <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
                  {childFullName}
                </h2>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                  <span>{t(`management.grades.${childProfile.gradeLevelCode}`)}</span>
                  {childProfile.schoolName && (
                    <span>
                      {t('portals.parent.schoolLabel', {
                        school: childProfile.schoolName,
                      })}
                    </span>
                  )}
                  {childProfile.targetMajor && (
                    <span>
                      {t('portals.parent.targetMajorLabel', {
                        major: childProfile.targetMajor,
                      })}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-[var(--text-secondary)]">
              <p className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <UserCheck
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>
                  {childProfile.counselorName
                    ? t('portals.parent.counselorLabel', {
                        name: childProfile.counselorName,
                      })
                    : t('portals.parent.noCounselor')}
                </span>
              </p>
              <p className="tabular-nums text-[var(--text-muted)]">
                {t('portals.parent.dailyGoalLabel', {
                  duration: formatMinutesAsPersianDuration(
                    childProfile.dailyStudyGoalMinutes,
                  ),
                })}
              </p>
            </div>
          </div>

          <InlineAlert
            tone={childProfile.canViewFinance ? 'info' : 'warning'}
            title={
              childProfile.canViewFinance
                ? t('portals.parent.financeAllowedNotice')
                : t('portals.parent.financeRestrictedNotice')
            }
          />
        </CardContent>
      </Card>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('portals.parent.kpiStudy14Days')}</span>
              <BookOpen className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            </div>
            <p className="text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {formatMinutesAsPersianDuration(studySummary.totalMinutesLast14Days)}
            </p>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {t('portals.parent.kpiStudyMeta', {
                count: formatPersianNumber(studySummary.totalLogs),
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('portals.parent.kpiCompletion')}</span>
              <TrendingUp className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
            </div>
            <p className="text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {t('education.common.percentValue', {
                value: formatPersianNumber(studySummary.averageCompletionPercentage),
              })}
            </p>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {t('portals.parent.kpiQualityMeta', {
                score: formatPersianNumber(studySummary.averageQualityScore),
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('portals.parent.kpiLatestExam')}</span>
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
              {t('portals.parent.kpiExamsCountMeta', {
                count: formatPersianNumber(examSummary.examsTakenCount),
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('portals.parent.kpiCounseling')}</span>
              <MessageSquare className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
            </div>
            <p className="text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {formatPersianNumber(counselingUpdates.length)}
            </p>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {t('portals.parent.kpiPendingFollowUp', {
                count: formatPersianNumber(pendingFollowUps),
              })}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Authorized Study Summaries & Exam Progress */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t('portals.parent.studySummaryTitle')}</CardTitle>
              <CardDescription>
                {t('portals.parent.studySummarySubtitle')}
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigate('studyReports')}
            >
              {t('portals.student.openFullReports')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-5">
            <StudyProgressChart series={data.studySeries} />

            <div className="space-y-2.5 pt-3 border-t border-[var(--border-subtle)]">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {t('portals.parent.recentLogsHeading')}
              </p>
              {data.recentStudyLogs.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3">
                  {t('portals.parent.recentLogsEmpty')}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.recentStudyLogs.slice(0, 4).map((log) => (
                    <div key={log.id} className="py-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2 tabular-nums">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {t(`education.subjects.${log.subjectCode}`)}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {formatJalaliDate(log.studyDate, 'short')} ·{' '}
                          {formatMinutesAsPersianDuration(log.actualMinutes)} (
                          {t('education.common.percentValue', {
                            value: formatPersianNumber(log.completionPercentage),
                          })}
                          )
                        </span>
                      </div>
                      {log.counselorFeedback && (
                        <p className="text-[11px] text-[var(--accent-primary)]">
                          <span className="font-semibold">
                            {t('portals.student.feedbackPrefix')}{' '}
                          </span>
                          {log.counselorFeedback}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t('portals.parent.examProgressTitle')}</CardTitle>
              <CardDescription>
                {t('portals.parent.examProgressSubtitle')}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant={examTab === 'trend' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setExamTab('trend')}
              >
                {t('portals.parent.tabTrend')}
              </Button>
              <Button
                variant={examTab === 'subjects' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setExamTab('subjects')}
              >
                {t('portals.parent.tabSubjects')}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {examTab === 'trend' ? (
              <ExamTrendLineChart trend={data.examTrend} />
            ) : (
              <SubjectMasteryChart subjects={data.subjectBreakdown} />
            )}

            <div className="space-y-2.5 pt-3 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {t('portals.parent.recentScoresHeading')}
                </p>
                <Button variant="ghost" size="sm" onClick={() => onNavigate('exams')}>
                  {t('portals.student.openFullExams')}
                </Button>
              </div>
              {data.recentExamScores.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3">
                  {t('portals.parent.recentScoresEmpty')}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.recentExamScores.slice(0, 4).map((score) => (
                    <div
                      key={score.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs tabular-nums"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--text-primary)] truncate">
                          {score.examTitle}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {score.subjectCode
                            ? t(`education.subjects.${score.subjectCode}`)
                            : t('portals.student.overallScoreLabel')}{' '}
                          · {formatJalaliDate(score.examDate, 'short')}
                        </p>
                      </div>
                      <div className="text-end shrink-0">
                        <p className="font-bold text-[var(--accent-primary)]">
                          {t('education.common.percentValue', {
                            value: formatPersianNumber(score.percentage),
                          })}
                        </p>
                        {score.tScore !== null && (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {t('education.exams.columns.tScore')}:{' '}
                            {formatPersianNumber(score.tScore)}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Counseling Updates + Finance (Only if permitted) + Notifications */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <Card className="xl:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>{t('portals.parent.counselingTitle')}</CardTitle>
              <CardDescription>{t('portals.parent.counselingSubtitle')}</CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigate('counseling')}
            >
              {t('portals.parent.counselingOpenSection')}
            </Button>
          </CardHeader>
          <CardContent>
            {counselingUpdates.length === 0 ? (
              <EmptyState
                title={t('portals.parent.counselingEmpty')}
                description={t('portals.parent.counselingSubtitle')}
              />
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {counselingUpdates.map((item) => (
                  <div key={item.id} className="py-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-[var(--text-muted)] tabular-nums">
                        <span className="font-semibold text-[var(--accent-primary)]">
                          {t(`operations.counseling.channels.${item.channel}`)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatJalaliDate(item.occurredAt, 'short')}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {t('portals.parent.counselingDuration', {
                            minutes: formatPersianNumber(item.durationMinutes),
                          })}
                        </span>
                        {item.guardianName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {t('portals.parent.counselingWithGuardian', {
                                name: item.guardianName,
                              })}
                            </span>
                          </>
                        )}
                      </div>

                      <span
                        className={[
                          'text-[11px] font-semibold',
                          item.isOverdue
                            ? 'text-[var(--status-danger)]'
                            : item.followUpStatus === 'completed'
                              ? 'text-[var(--status-success)]'
                              : item.followUpStatus === 'pending'
                                ? 'text-[var(--status-warning)]'
                                : 'text-[var(--text-muted)]',
                        ].join(' ')}
                      >
                        {t(`operations.counseling.followUpStatuses.${item.followUpStatus}`)}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                      {item.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)] tabular-nums">
                      {item.counselorName && <span>{item.counselorName}</span>}
                      {item.followUpDate && (
                        <span>
                          {t('portals.parent.followUpDateLabel', {
                            date: formatJalaliDate(item.followUpDate, 'short'),
                          })}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="xl:col-span-5 space-y-6">
          {/* Finance Summary strictly conditional on canViewFinance === true */}
          {data.financeSummary ? (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle className="inline-flex items-center gap-2">
                    <Wallet
                      className="h-4 w-4 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <span>{t('portals.parent.financeCardTitle')}</span>
                  </CardTitle>
                  <CardDescription>
                    {t('portals.parent.financeCardSubtitle')}
                  </CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigate('finance')}
                >
                  {t('portals.parent.financeOpenSection')}
                </Button>
              </CardHeader>
              <CardContent className="space-y-3 text-xs tabular-nums">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-[var(--bg-surface-subtle)]/50 border border-[var(--border-subtle)] p-3">
                    <p className="text-[var(--text-muted)]">
                      {t('portals.parent.financeTotalInvoiced')}
                    </p>
                    <p className="text-sm font-bold text-[var(--text-primary)] mt-1">
                      {formatCurrency(data.financeSummary.totalInvoiced, 'IRT')}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-surface-subtle)]/50 border border-[var(--border-subtle)] p-3">
                    <p className="text-[var(--text-muted)]">
                      {t('portals.parent.financeTotalPaid')}
                    </p>
                    <p className="text-sm font-bold text-[var(--status-success)] mt-1">
                      {formatCurrency(data.financeSummary.totalPaid, 'IRT')}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-surface-subtle)]/50 border border-[var(--border-subtle)] p-3">
                    <p className="text-[var(--text-muted)]">
                      {t('portals.parent.financeOutstanding')}
                    </p>
                    <p className="text-sm font-bold text-[var(--text-primary)] mt-1">
                      {formatCurrency(data.financeSummary.outstandingBalance, 'IRT')}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-surface-subtle)]/50 border border-[var(--border-subtle)] p-3">
                    <p className="text-[var(--text-muted)]">
                      {t('portals.parent.financeOverdue')}
                    </p>
                    <p
                      className={[
                        'text-sm font-bold mt-1',
                        data.financeSummary.overdueAmount > 0
                          ? 'text-[var(--status-danger)]'
                          : 'text-[var(--text-muted)]',
                      ].join(' ')}
                    >
                      {formatCurrency(data.financeSummary.overdueAmount, 'IRT')}
                    </p>
                  </div>
                </div>
                {data.financeSummary.nextDueDate && (
                  <p className="text-[var(--text-muted)]">
                    {t('portals.parent.financeNextDue', {
                      date: formatJalaliDate(data.financeSummary.nextDueDate, 'short'),
                    })}
                  </p>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('portals.parent.financeRestrictedNotice')}</span>
              </CardContent>
            </Card>
          )}

          {/* Notifications */}
          <Card>
            <CardHeader>
              <div>
                <CardTitle className="inline-flex items-center gap-2">
                  <Bell
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <span>{t('portals.parent.notificationsTitle')}</span>
                </CardTitle>
                <CardDescription>
                  {t('portals.parent.notificationsSubtitle')}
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
      </div>
    </div>
  );
}
