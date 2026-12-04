import {
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  MessageSquarePlus,
  Plus,
  TrendingUp,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  InlineAlert,
  Input,
  LoadingSkeleton,
  Select,
  Textarea,
  useToast,
  type DataTableColumn,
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
  EducationContextData,
  StudyLogRecord,
  StudyLogsResponse,
  StudyPlanRecord,
} from '../../types/foundation';
import {StudyProgressChart} from './ProgressCharts';

export interface PrefillStudyLogTask {
  studentId: string;
  studyPlanItemId: string;
  subjectId: string;
  studyDate: string;
  plannedMinutes: number;
}

export function StudyReportsView({
  token,
  onUnauthorized,
  prefillTask,
  onConsumePrefillTask,
}: {
  token: string;
  onUnauthorized: () => void;
  prefillTask?: PrefillStudyLogTask | null;
  onConsumePrefillTask?: () => void;
}) {
  const {notify} = useToast();
  const [context, setContext] = useState<EducationContextData | null>(null);
  const [plans, setPlans] = useState<StudyPlanRecord[]>([]);
  const [logsData, setLogsData] = useState<StudyLogsResponse | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [subjectFilter, setSubjectFilter] = useState<string>('');
  const [viewState, setViewState] = useState<AsyncVisualState>('loading');

  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [logStudentId, setLogStudentId] = useState('');
  const [logPlanItemId, setLogPlanItemId] = useState('');
  const [logSubjectId, setLogSubjectId] = useState('');
  const [logDate, setLogDate] = useState(toIsoDateString());
  const [actualMinutes, setActualMinutes] = useState('90');
  const [completedTestCount, setCompletedTestCount] = useState('25');
  const [completionPercentage, setCompletionPercentage] = useState('85');
  const [qualityScore, setQualityScore] = useState('4');
  const [studentNote, setStudentNote] = useState('');

  const [feedbackLog, setFeedbackLog] = useState<StudyLogRecord | null>(null);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);

  const loadData = useCallback(
    async (studentOverride?: string, subjectOverride?: string) => {
      setViewState('loading');
      try {
        const ctx = await apiFetch<EducationContextData>('/api/education/context', {
          token,
          onUnauthorized,
        });
        setContext(ctx);

        const targetStudent =
          studentOverride !== undefined ? studentOverride : selectedStudentId;
        const targetSubject =
          subjectOverride !== undefined ? subjectOverride : subjectFilter;

        const qs = new URLSearchParams();
        if (targetStudent) {
          qs.set('studentId', targetStudent);
        }
        if (targetSubject) {
          qs.set('subjectId', targetSubject);
        }

        const [logsRes, plansRes] = await Promise.all([
          apiFetch<StudyLogsResponse>(
            `/api/education/study-logs${qs.toString() ? `?${qs.toString()}` : ''}`,
            {token, onUnauthorized},
          ),
          apiFetch<{plans: StudyPlanRecord[]}>(
            `/api/education/study-plans${targetStudent ? `?studentId=${encodeURIComponent(targetStudent)}` : ''}`,
            {token, onUnauthorized},
          ),
        ]);

        setLogsData(logsRes);
        setPlans(plansRes.plans);
        setViewState('ready');
      } catch {
        setViewState('error');
      }
    },
    [token, onUnauthorized, selectedStudentId, subjectFilter],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!prefillTask || !context) {
      return;
    }
    setLogStudentId(prefillTask.studentId);
    setLogPlanItemId(prefillTask.studyPlanItemId);
    setLogSubjectId(prefillTask.subjectId);
    setLogDate(prefillTask.studyDate);
    setActualMinutes(String(prefillTask.plannedMinutes));
    setCompletedTestCount('20');
    setCompletionPercentage('100');
    setQualityScore('4');
    setStudentNote('');
    setSubmitError(null);
    setSubmitOpen(true);
    onConsumePrefillTask?.();
  }, [prefillTask, context, onConsumePrefillTask]);

  const availablePlanItems = useMemo(() => {
    const targetStudent = logStudentId || context?.students[0]?.id || '';
    return plans
      .filter((p) => !targetStudent || p.studentId === targetStudent)
      .flatMap((p) => p.items);
  }, [plans, logStudentId, context]);

  const openSubmitModal = () => {
    const firstStudent = selectedStudentId || context?.students[0]?.id || '';
    const firstSubject = context?.subjects[0]?.id || '';
    setLogStudentId(firstStudent);
    setLogPlanItemId('');
    setLogSubjectId(firstSubject);
    setLogDate(toIsoDateString());
    setActualMinutes('90');
    setCompletedTestCount('25');
    setCompletionPercentage('90');
    setQualityScore('4');
    setStudentNote('');
    setSubmitError(null);
    setSubmitOpen(true);
  };

  const handlePlanItemChange = (itemId: string) => {
    setLogPlanItemId(itemId);
    if (!itemId) {
      return;
    }
    const matched = availablePlanItems.find((item) => item.id === itemId);
    if (matched) {
      setLogSubjectId(matched.subjectId);
      setLogDate(matched.scheduledDate);
      setActualMinutes(String(matched.plannedMinutes));
      setCompletionPercentage('100');
    }
  };

  const handleSubmitStudyLog = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    setSubmitting(true);

    try {
      await apiFetch('/api/education/study-logs', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          studentId: logStudentId,
          studyPlanItemId: logPlanItemId || null,
          subjectId: logSubjectId,
          studyDate: logDate,
          actualMinutes: Number(actualMinutes),
          completedTestCount: Number(completedTestCount),
          completionPercentage: Number(completionPercentage),
          qualityScore: Number(qualityScore),
          studentNote: studentNote.trim() || null,
        },
      });
      setSubmitOpen(false);
      notify(t('education.studyReports.submitSuccess'), 'success');
      await loadData();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setSubmitError(error.message);
      } else {
        setSubmitError(t('states.errorDescription'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenFeedback = (row: StudyLogRecord) => {
    setFeedbackLog(row);
    setFeedbackText(row.counselorFeedback ?? '');
    setFeedbackError(null);
  };

  const handleSubmitFeedback = async (event: FormEvent) => {
    event.preventDefault();
    if (!feedbackLog) {
      return;
    }
    setFeedbackError(null);
    setFeedbackSubmitting(true);
    try {
      await apiFetch(`/api/education/study-logs/${feedbackLog.id}/feedback`, {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          counselorFeedback: feedbackText.trim(),
        },
      });
      setFeedbackLog(null);
      notify(t('education.studyReports.feedbackSuccess'), 'success');
      await loadData();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFeedbackError(error.message);
      } else {
        setFeedbackError(t('states.errorDescription'));
      }
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  if (viewState === 'loading') {
    return (
      <Card>
        <CardContent>
          <LoadingSkeleton rows={5} />
        </CardContent>
      </Card>
    );
  }

  if (viewState === 'error' || !context || !logsData) {
    return (
      <Card>
        <CardContent>
          <ErrorState onRetry={() => void loadData()} />
        </CardContent>
      </Card>
    );
  }

  if (context.students.length === 0) {
    return (
      <Card>
        <CardContent>
          <EmptyState
            title={t('education.common.noStudentsTitle')}
            description={t('education.common.noStudentsDescription')}
          />
        </CardContent>
      </Card>
    );
  }

  const canSubmit = context.capabilities.canSubmitStudyLogs;
  const canGiveFeedback = context.capabilities.canGiveFeedback;
  const {summary, progressSeries, logs} = logsData;

  const columns: DataTableColumn<StudyLogRecord>[] = [
    {
      key: 'date',
      header: t('education.studyReports.columns.date'),
      numeric: true,
      sortValue: (row) => row.studyDate,
      render: (row) => (
        <span className="tabular-nums font-medium">
          {formatJalaliDate(row.studyDate, 'short')}
        </span>
      ),
    },
    ...(context.students.length > 1
      ? [
          {
            key: 'student',
            header: t('education.studyReports.columns.student'),
            sortValue: (row: StudyLogRecord) => row.studentName,
            render: (row: StudyLogRecord) => (
              <div>
                <p className="font-medium text-[var(--text-primary)]">{row.studentName}</p>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                  {row.studentCode}
                </p>
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'subject',
      header: t('education.studyReports.columns.subject'),
      render: (row) => (
        <div className="max-w-xs whitespace-normal">
          <p className="font-semibold text-[var(--text-primary)]">
            {t(`education.subjects.${row.subjectCode}`)}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {row.planItemTopic ?? t('education.studyReports.noPlanLink')}
          </p>
        </div>
      ),
    },
    {
      key: 'duration',
      header: t('education.studyReports.columns.duration'),
      numeric: true,
      sortValue: (row) => row.actualMinutes,
      render: (row) => formatMinutesAsPersianDuration(row.actualMinutes),
    },
    {
      key: 'tests',
      header: t('education.studyReports.columns.tests'),
      numeric: true,
      sortValue: (row) => row.completedTestCount,
      render: (row) =>
        t('education.common.testsUnit', {
          value: formatPersianNumber(row.completedTestCount),
        }),
    },
    {
      key: 'completion',
      header: t('education.studyReports.columns.completion'),
      numeric: true,
      sortValue: (row) => row.completionPercentage,
      render: (row) => (
        <span className="font-semibold text-[var(--accent-primary)] tabular-nums">
          {t('education.common.percentValue', {
            value: formatPersianNumber(row.completionPercentage),
          })}
        </span>
      ),
    },
    {
      key: 'quality',
      header: t('education.studyReports.columns.quality'),
      numeric: true,
      sortValue: (row) => row.qualityScore,
      render: (row) =>
        t('education.studyReports.qualityRating', {
          score: formatPersianNumber(row.qualityScore),
        }),
    },
    {
      key: 'feedback',
      header: t('education.studyReports.columns.feedback'),
      render: (row) => (
        <div className="max-w-xs whitespace-normal space-y-0.5">
          {row.counselorFeedback ? (
            <>
              <p className="text-xs text-[var(--text-primary)]">
                {row.counselorFeedback}
              </p>
              <p className="text-[11px] text-[var(--status-success)]">
                {t('education.studyReports.feedbackReviewed', {
                  name: row.reviewedByName ?? '',
                })}
              </p>
            </>
          ) : (
            <span className="text-xs text-[var(--text-muted)]">
              {t('education.studyReports.feedbackPending')}
            </span>
          )}
        </div>
      ),
    },
    ...(canGiveFeedback
      ? [
          {
            key: 'actions',
            header: t('education.studyReports.columns.actions'),
            align: 'end' as const,
            render: (row: StudyLogRecord) => (
              <Button
                variant="secondary"
                size="sm"
                icon={<MessageSquarePlus className="h-3.5 w-3.5" />}
                onClick={() => handleOpenFeedback(row)}
              >
                {row.counselorFeedback
                  ? t('education.studyReports.editFeedbackButton')
                  : t('education.studyReports.giveFeedbackButton')}
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
            {t('education.studyReports.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            {t('education.studyReports.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {context.students.length > 1 && (
            <div className="w-52">
              <Select
                aria-label={t('education.common.studentSelectorLabel')}
                value={selectedStudentId}
                options={[
                  {value: '', label: t('education.common.allStudents')},
                  ...context.students.map((s) => ({
                    value: s.id,
                    label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
                  })),
                ]}
                onChange={(event) => {
                  const next = event.target.value;
                  setSelectedStudentId(next);
                  void loadData(next, subjectFilter);
                }}
              />
            </div>
          )}

          <div className="w-44">
            <Select
              aria-label={t('education.studyReports.subjectLabel')}
              value={subjectFilter}
              options={[
                {value: '', label: t('education.studyReports.subjectFilterAll')},
                ...context.subjects.map((s) => ({
                  value: s.id,
                  label: t(`education.subjects.${s.code}`),
                })),
              ]}
              onChange={(event) => {
                const next = event.target.value;
                setSubjectFilter(next);
                void loadData(selectedStudentId, next);
              }}
            />
          </div>

          {canSubmit && (
            <Button
              variant="primary"
              icon={<Plus className="h-4 w-4" />}
              onClick={openSubmitModal}
            >
              {t('education.studyReports.submitButton')}
            </Button>
          )}
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                {t('education.studyReports.kpiTotalStudyTime')}
              </p>
              <p className="text-xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {formatMinutesAsPersianDuration(summary.totalMinutes)}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <Clock3 className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                {t('education.studyReports.kpiAverageCompletion')}
              </p>
              <p className="text-2xl font-bold text-[var(--accent-primary)] mt-2 tabular-nums">
                {t('education.common.percentValue', {
                  value: formatPersianNumber(summary.averageCompletionPercentage),
                })}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[var(--status-success-bg)] text-[var(--status-success)] flex items-center justify-center">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                {t('education.studyReports.kpiAdherenceRate')}
              </p>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {t('education.common.percentValue', {
                  value: formatPersianNumber(summary.adherencePercentage),
                })}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                {t('education.studyReports.kpiPendingFeedback')}
              </p>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {formatPersianNumber(summary.pendingFeedbackCount)}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[var(--status-warning-bg)] text-[var(--status-warning)] flex items-center justify-center">
              <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>{t('education.studyReports.chartTitle')}</CardTitle>
            <CardDescription>
              {t('education.studyReports.chartSubtitle')}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <StudyProgressChart series={progressSeries} />
        </CardContent>
      </Card>

      <Card>
        <DataTable
          rows={logs}
          columns={columns}
          getRowKey={(row) => row.id}
          searchableText={(row) =>
            `${row.studentName} ${row.studentCode} ${t(`education.subjects.${row.subjectCode}`)} ${row.planItemTopic ?? ''} ${row.studentNote ?? ''} ${row.counselorFeedback ?? ''}`
          }
          filterOptions={[
            {value: 'all', label: t('education.studyReports.filterAll')},
            {value: 'pending', label: t('education.studyReports.filterPending')},
            {value: 'reviewed', label: t('education.studyReports.filterReviewed')},
          ]}
          filterPredicate={(row, activeFilter) => {
            if (activeFilter === 'pending') {
              return row.reviewedAt === null;
            }
            if (activeFilter === 'reviewed') {
              return row.reviewedAt !== null;
            }
            return true;
          }}
          onEmptyAction={canSubmit ? openSubmitModal : undefined}
          emptyActionLabel={
            canSubmit ? t('education.studyReports.submitButton') : undefined
          }
        />
      </Card>

      <Dialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        title={t('education.studyReports.modalSubmitTitle')}
        size="md"
      >
        <form onSubmit={handleSubmitStudyLog} className="space-y-4">
          {submitError && <InlineAlert tone="error" title={submitError} />}

          {context.students.length > 1 && (
            <Select
              label={t('education.studyReports.studentLabel')}
              value={logStudentId}
              options={context.students.map((s) => ({
                value: s.id,
                label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
              }))}
              onChange={(event) => {
                setLogStudentId(event.target.value);
                setLogPlanItemId('');
              }}
              required
            />
          )}

          {availablePlanItems.length > 0 && (
            <Select
              label={t('education.studyReports.planItemLabel')}
              value={logPlanItemId}
              options={[
                {value: '', label: t('education.studyReports.noPlanLink')},
                ...availablePlanItems.map((item) => ({
                  value: item.id,
                  label: `${t(`education.subjects.${item.subjectCode}`)} — ${item.topic} (${formatJalaliDate(item.scheduledDate, 'short')})`,
                })),
              ]}
              onChange={(event) => handlePlanItemChange(event.target.value)}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('education.studyReports.subjectLabel')}
              value={logSubjectId}
              options={context.subjects.map((s) => ({
                value: s.id,
                label: t(`education.subjects.${s.code}`),
              }))}
              onChange={(event) => setLogSubjectId(event.target.value)}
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

            <Input
              label={t('education.studyReports.actualMinutesLabel')}
              type="number"
              min={0}
              max={960}
              dir="ltr"
              value={actualMinutes}
              onChange={(event) => setActualMinutes(event.target.value)}
              required
            />

            <Input
              label={t('education.studyReports.completedTestsLabel')}
              type="number"
              min={0}
              max={2000}
              dir="ltr"
              value={completedTestCount}
              onChange={(event) => setCompletedTestCount(event.target.value)}
              required
            />

            <Input
              label={t('education.studyReports.completionLabel')}
              type="number"
              min={0}
              max={100}
              dir="ltr"
              value={completionPercentage}
              onChange={(event) => setCompletionPercentage(event.target.value)}
              required
            />

            <Select
              label={t('education.studyReports.qualityLabel')}
              value={qualityScore}
              options={[5, 4, 3, 2, 1].map((n) => ({
                value: String(n),
                label: t('education.studyReports.qualityRating', {
                  score: formatPersianNumber(n),
                }),
              }))}
              onChange={(event) => setQualityScore(event.target.value)}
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
              onClick={() => setSubmitOpen(false)}
              disabled={submitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              {t('actions.confirm')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(feedbackLog)}
        onClose={() => setFeedbackLog(null)}
        title={t('education.studyReports.feedbackModalTitle')}
        description={
          feedbackLog
            ? t('education.studyReports.feedbackStudentContext', {
                student: feedbackLog.studentName,
                date: formatJalaliDate(feedbackLog.studyDate, 'short'),
                subject: t(`education.subjects.${feedbackLog.subjectCode}`),
              })
            : undefined
        }
        size="md"
      >
        <form onSubmit={handleSubmitFeedback} className="space-y-4">
          {feedbackError && <InlineAlert tone="error" title={feedbackError} />}

          <Textarea
            label={t('education.studyReports.feedbackInputLabel')}
            placeholder={t('education.studyReports.feedbackInputPlaceholder')}
            value={feedbackText}
            onChange={(event) => setFeedbackText(event.target.value)}
            required
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setFeedbackLog(null)}
              disabled={feedbackSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={feedbackSubmitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
