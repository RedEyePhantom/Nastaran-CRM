import {
  AlertTriangle,
  Award,
  BarChart3,
  ClipboardEdit,
  Edit3,
  FileSpreadsheet,
  Plus,
  TrendingUp,
} from 'lucide-react';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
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
import {formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate, toIsoDateString} from '../../lib/jalali';
import type {
  AsyncVisualState,
  EducationContextData,
  ExamAnalyticsResponse,
  ExamRecord,
  ExamScoreRecord,
} from '../../types/foundation';
import {ExamTrendLineChart, SubjectMasteryChart} from './ProgressCharts';

type ExamTabKey = 'analytics' | 'scores' | 'directory';

export function ExamsAndAnalysisView({
  token,
  onUnauthorized,
}: {
  token: string;
  onUnauthorized: () => void;
}) {
  const {notify} = useToast();
  const [activeTab, setActiveTab] = useState<ExamTabKey>('analytics');
  const [context, setContext] = useState<EducationContextData | null>(null);
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [analytics, setAnalytics] = useState<ExamAnalyticsResponse | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [viewState, setViewState] = useState<AsyncVisualState>('loading');

  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<ExamRecord | null>(null);
  const [examError, setExamError] = useState<string | null>(null);
  const [examSubmitting, setExamSubmitting] = useState(false);

  const [examAcademicYearId, setExamAcademicYearId] = useState('');
  const [examGradeLevelId, setExamGradeLevelId] = useState('');
  const [examTitle, setExamTitle] = useState('');
  const [examProvider, setExamProvider] = useState('');
  const [examDate, setExamDate] = useState(toIsoDateString());
  const [examMaxTScore, setExamMaxTScore] = useState('10000');

  const [scoreModalOpen, setScoreModalOpen] = useState(false);
  const [scoreError, setScoreError] = useState<string | null>(null);
  const [scoreSubmitting, setScoreSubmitting] = useState(false);

  const [scoreExamId, setScoreExamId] = useState('');
  const [scoreStudentId, setScoreStudentId] = useState('');
  const [scoreSubjectId, setScoreSubjectId] = useState('');
  const [scoreCorrect, setScoreCorrect] = useState('25');
  const [scoreWrong, setScoreWrong] = useState('5');
  const [scoreBlank, setScoreBlank] = useState('10');
  const [scorePercentage, setScorePercentage] = useState('58.33');
  const [scoreTScore, setScoreTScore] = useState('6200');
  const [scoreCohortRank, setScoreCohortRank] = useState('');
  const [scoreNationalRank, setScoreNationalRank] = useState('');
  const [scoreIsWeak, setScoreIsWeak] = useState(false);
  const [scoreAnalysis, setScoreAnalysis] = useState('');

  const loadData = useCallback(
    async (studentOverride?: string) => {
      setViewState('loading');
      try {
        const ctx = await apiFetch<EducationContextData>('/api/education/context', {
          token,
          onUnauthorized,
        });
        setContext(ctx);

        const resolvedStudent =
          studentOverride !== undefined
            ? studentOverride
            : selectedStudentId || ctx.students[0]?.id || '';
        if (!selectedStudentId && resolvedStudent) {
          setSelectedStudentId(resolvedStudent);
        }

        const [examsRes, analyticsRes] = await Promise.all([
          apiFetch<{exams: ExamRecord[]}>('/api/education/exams', {
            token,
            onUnauthorized,
          }),
          apiFetch<ExamAnalyticsResponse>(
            `/api/education/analytics${resolvedStudent ? `?studentId=${encodeURIComponent(resolvedStudent)}` : ''}`,
            {token, onUnauthorized},
          ),
        ]);

        setExams(examsRes.exams);
        setAnalytics(analyticsRes);
        setViewState('ready');
      } catch {
        setViewState('error');
      }
    },
    [token, onUnauthorized, selectedStudentId],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateExamModal = () => {
    setEditingExam(null);
    setExamAcademicYearId(context?.academicYears[0]?.id ?? '');
    setExamGradeLevelId(context?.gradeLevels[0]?.id ?? '');
    setExamTitle('');
    setExamProvider('');
    setExamDate(toIsoDateString());
    setExamMaxTScore('10000');
    setExamError(null);
    setExamModalOpen(true);
  };

  const openEditExamModal = (exam: ExamRecord) => {
    setEditingExam(exam);
    setExamAcademicYearId(exam.academicYearId);
    setExamGradeLevelId(exam.gradeLevelId);
    setExamTitle(exam.title);
    setExamProvider(exam.examProvider);
    setExamDate(exam.examDate);
    setExamMaxTScore(String(exam.maxTScore));
    setExamError(null);
    setExamModalOpen(true);
  };

  const handleSaveExam = async (event: FormEvent) => {
    event.preventDefault();
    setExamError(null);
    setExamSubmitting(true);
    try {
      if (editingExam) {
        await apiFetch(`/api/education/exams/${editingExam.id}`, {
          method: 'PATCH',
          token,
          onUnauthorized,
          body: {
            title: examTitle.trim(),
            examProvider: examProvider.trim(),
            examDate,
            maxTScore: Number(examMaxTScore),
          },
        });
      } else {
        await apiFetch('/api/education/exams', {
          method: 'POST',
          token,
          onUnauthorized,
          body: {
            academicYearId: examAcademicYearId,
            gradeLevelId: examGradeLevelId,
            title: examTitle.trim(),
            examProvider: examProvider.trim(),
            examDate,
            maxTScore: Number(examMaxTScore),
          },
        });
      }
      setExamModalOpen(false);
      notify(t('education.exams.examSaveSuccess'), 'success');
      await loadData();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setExamError(error.message);
      } else {
        setExamError(t('states.errorDescription'));
      }
    } finally {
      setExamSubmitting(false);
    }
  };

  const openRecordScoreModal = (preset?: {
    examId?: string;
    score?: ExamScoreRecord;
  }) => {
    const score = preset?.score;
    setScoreExamId(score?.examId ?? preset?.examId ?? exams[0]?.id ?? '');
    setScoreStudentId(
      score?.studentId ?? selectedStudentId ?? context?.students[0]?.id ?? '',
    );
    setScoreSubjectId(score?.subjectId ?? '');
    setScoreCorrect(score ? String(score.correctCount) : '25');
    setScoreWrong(score ? String(score.wrongCount) : '5');
    setScoreBlank(score ? String(score.blankCount) : '10');
    setScorePercentage(score ? String(score.percentage) : '58.33');
    setScoreTScore(score?.tScore !== null && score?.tScore !== undefined ? String(score.tScore) : '6200');
    setScoreCohortRank(
      score?.cohortRank !== null && score?.cohortRank !== undefined
        ? String(score.cohortRank)
        : '',
    );
    setScoreNationalRank(
      score?.nationalRank !== null && score?.nationalRank !== undefined
        ? String(score.nationalRank)
        : '',
    );
    setScoreIsWeak(score?.isWeakSubject ?? false);
    setScoreAnalysis(score?.counselorAnalysis ?? '');
    setScoreError(null);
    setScoreModalOpen(true);
  };

  const handleSaveScore = async (event: FormEvent) => {
    event.preventDefault();
    setScoreError(null);
    setScoreSubmitting(true);
    try {
      await apiFetch('/api/education/exam-scores', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          examId: scoreExamId,
          studentId: scoreStudentId,
          subjectId: scoreSubjectId || null,
          correctCount: Number(scoreCorrect),
          wrongCount: Number(scoreWrong),
          blankCount: Number(scoreBlank),
          percentage: Number(scorePercentage),
          tScore: scoreTScore.trim() ? Number(scoreTScore) : null,
          cohortRank: scoreCohortRank.trim() ? Number(scoreCohortRank) : null,
          nationalRank: scoreNationalRank.trim() ? Number(scoreNationalRank) : null,
          isWeakSubject: scoreIsWeak,
          counselorAnalysis: scoreAnalysis.trim() || null,
        },
      });
      setScoreModalOpen(false);
      notify(t('education.exams.scoreSaveSuccess'), 'success');
      await loadData(scoreStudentId);
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setScoreError(error.message);
      } else {
        setScoreError(t('states.errorDescription'));
      }
    } finally {
      setScoreSubmitting(false);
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

  if (viewState === 'error' || !context || !analytics) {
    return (
      <Card>
        <CardContent>
          <ErrorState onRetry={() => void loadData()} />
        </CardContent>
      </Card>
    );
  }

  const canCreateExams = context.capabilities.canCreateExams;
  const canRecordScores = context.capabilities.canRecordScores;

  const scoreColumns: DataTableColumn<ExamScoreRecord>[] = [
    {
      key: 'exam',
      header: t('education.exams.columns.exam'),
      sortValue: (row) => row.examDate,
      render: (row) => (
        <div>
          <p className="font-medium text-[var(--text-primary)]">{row.examTitle}</p>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            {row.examProvider} · {formatJalaliDate(row.examDate, 'short')}
          </p>
        </div>
      ),
    },
    {
      key: 'subject',
      header: t('education.exams.columns.subject'),
      render: (row) => (
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)]">
            {row.subjectCode
              ? t(`education.subjects.${row.subjectCode}`)
              : t('education.common.overallExamRow')}
          </span>
          {row.isWeakSubject && (
            <AlertTriangle
              className="h-3.5 w-3.5 text-[var(--status-warning)] shrink-0"
              aria-hidden="true"
            />
          )}
        </div>
      ),
    },
    {
      key: 'counts',
      header: t('education.exams.columns.counts'),
      numeric: true,
      render: (row) =>
        `${formatPersianNumber(row.correctCount)} / ${formatPersianNumber(row.wrongCount)} / ${formatPersianNumber(row.blankCount)}`,
    },
    {
      key: 'percentage',
      header: t('education.exams.columns.percentage'),
      numeric: true,
      sortValue: (row) => row.percentage,
      render: (row) => (
        <span className="font-semibold text-[var(--accent-primary)] tabular-nums">
          {t('education.common.percentValue', {
            value: formatPersianNumber(row.percentage),
          })}
        </span>
      ),
    },
    {
      key: 'tScore',
      header: t('education.exams.columns.tScore'),
      numeric: true,
      sortValue: (row) => row.tScore ?? 0,
      render: (row) =>
        row.tScore !== null
          ? formatPersianNumber(row.tScore)
          : t('education.exams.noScoreYet'),
    },
    {
      key: 'ranks',
      header: t('education.exams.columns.ranks'),
      numeric: true,
      render: (row) =>
        row.cohortRank !== null || row.nationalRank !== null
          ? `${row.cohortRank ? formatPersianNumber(row.cohortRank) : '—'} / ${row.nationalRank ? formatPersianNumber(row.nationalRank) : '—'}`
          : t('education.exams.noScoreYet'),
    },
    {
      key: 'analysis',
      header: t('education.exams.columns.analysis'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)] max-w-xs whitespace-normal block">
          {row.counselorAnalysis ?? t('education.exams.noScoreYet')}
        </span>
      ),
    },
    ...(canRecordScores
      ? [
          {
            key: 'actions',
            header: t('education.exams.columns.actions'),
            align: 'end' as const,
            render: (row: ExamScoreRecord) => (
              <Button
                variant="secondary"
                size="sm"
                icon={<Edit3 className="h-3.5 w-3.5" />}
                onClick={() => openRecordScoreModal({score: row})}
              >
                {t('actions.edit')}
              </Button>
            ),
          },
        ]
      : []),
  ];

  const directoryColumns: DataTableColumn<ExamRecord>[] = [
    {
      key: 'title',
      header: t('education.exams.directoryColumns.title'),
      sortValue: (row) => row.title,
      render: (row) => (
        <span className="font-semibold text-[var(--text-primary)]">
          {row.title}
        </span>
      ),
    },
    {
      key: 'provider',
      header: t('education.exams.directoryColumns.provider'),
      render: (row) => row.examProvider,
    },
    {
      key: 'grade',
      header: t('education.exams.directoryColumns.grade'),
      render: (row) => t(`management.grades.${row.gradeLevelCode}`),
    },
    {
      key: 'date',
      header: t('education.exams.directoryColumns.date'),
      numeric: true,
      sortValue: (row) => row.examDate,
      render: (row) => formatJalaliDate(row.examDate, 'short'),
    },
    {
      key: 'maxTScore',
      header: t('education.exams.directoryColumns.maxTScore'),
      numeric: true,
      render: (row) => formatPersianNumber(row.maxTScore),
    },
    {
      key: 'scoresCount',
      header: t('education.exams.directoryColumns.scoresCount'),
      numeric: true,
      render: (row) => formatPersianNumber(row.recordedScoreCount),
    },
    ...(canRecordScores || canCreateExams
      ? [
          {
            key: 'actions',
            header: t('education.exams.directoryColumns.actions'),
            align: 'end' as const,
            render: (row: ExamRecord) => (
              <div className="flex items-center justify-end gap-2">
                {canRecordScores && context.students.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<ClipboardEdit className="h-3.5 w-3.5" />}
                    onClick={() => openRecordScoreModal({examId: row.id})}
                  >
                    {t('education.exams.recordScoreButton')}
                  </Button>
                )}
                {canCreateExams && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Edit3 className="h-3.5 w-3.5" />}
                    onClick={() => openEditExamModal(row)}
                  >
                    {t('actions.edit')}
                  </Button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  const {summary} = analytics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
            {t('education.exams.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            {t('education.exams.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {context.students.length > 1 && (
            <div className="w-56">
              <Select
                aria-label={t('education.common.studentSelectorLabel')}
                value={selectedStudentId}
                options={context.students.map((s) => ({
                  value: s.id,
                  label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
                }))}
                onChange={(event) => {
                  const next = event.target.value;
                  setSelectedStudentId(next);
                  void loadData(next);
                }}
              />
            </div>
          )}

          {canRecordScores && exams.length > 0 && context.students.length > 0 && (
            <Button
              variant="secondary"
              icon={<ClipboardEdit className="h-4 w-4" />}
              onClick={() => openRecordScoreModal()}
            >
              {t('education.exams.recordScoreButton')}
            </Button>
          )}

          {canCreateExams && (
            <Button
              variant="primary"
              icon={<Plus className="h-4 w-4" />}
              onClick={openCreateExamModal}
            >
              {t('education.exams.createExamButton')}
            </Button>
          )}
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                {t('education.exams.kpiExamsTaken')}
              </p>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {formatPersianNumber(summary.examsTakenCount)}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                {t('education.exams.kpiLatestPercentage')}
              </p>
              <p className="text-2xl font-bold text-[var(--accent-primary)] mt-2 tabular-nums">
                {summary.latestOverallPercentage !== null
                  ? t('education.common.percentValue', {
                      value: formatPersianNumber(summary.latestOverallPercentage),
                    })
                  : t('education.exams.noScoreYet')}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[var(--status-success-bg)] text-[var(--status-success)] flex items-center justify-center">
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                {t('education.exams.kpiBestTScore')}
              </p>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {summary.bestTScore !== null
                  ? formatPersianNumber(summary.bestTScore)
                  : t('education.exams.noScoreYet')}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <Award className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                {t('education.exams.kpiWeakSubjects')}
              </p>
              <p className="text-2xl font-bold text-[var(--status-warning)] mt-2 tabular-nums">
                {formatPersianNumber(summary.weakSubjectsCount)}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[var(--status-warning-bg)] text-[var(--status-warning)] flex items-center justify-center">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>
      </section>

      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-subtle)]">
        {(
          [
            {
              key: 'analytics' as ExamTabKey,
              label: t('education.exams.tabs.analytics'),
              icon: BarChart3,
            },
            {
              key: 'scores' as ExamTabKey,
              label: t('education.exams.tabs.scores'),
              icon: FileSpreadsheet,
            },
            {
              key: 'directory' as ExamTabKey,
              label: t('education.exams.tabs.directory'),
              icon: ClipboardEdit,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={[
                'inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap',
                active
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
              ].join(' ')}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'analytics' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>{t('education.exams.trendChartTitle')}</CardTitle>
                <CardDescription>
                  {t('education.exams.trendChartSubtitle')}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <ExamTrendLineChart trend={analytics.examTrend} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>{t('education.exams.subjectChartTitle')}</CardTitle>
                <CardDescription>
                  {t('education.exams.subjectChartSubtitle')}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <SubjectMasteryChart subjects={analytics.subjectBreakdown} />
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'scores' && (
        <Card>
          {analytics.scores.length === 0 ? (
            <CardContent>
              <EmptyState
                title={t('education.exams.emptyAnalyticsTitle')}
                description={t('education.exams.emptyAnalyticsDescription')}
                actionLabel={
                  canRecordScores && exams.length > 0
                    ? t('education.exams.recordScoreButton')
                    : undefined
                }
                onAction={
                  canRecordScores && exams.length > 0
                    ? () => openRecordScoreModal()
                    : undefined
                }
              />
            </CardContent>
          ) : (
            <DataTable
              rows={analytics.scores}
              columns={scoreColumns}
              getRowKey={(row) => row.id}
              searchableText={(row) =>
                `${row.examTitle} ${row.examProvider} ${row.subjectCode ? t(`education.subjects.${row.subjectCode}`) : t('education.common.overallExamRow')} ${row.counselorAnalysis ?? ''}`
              }
              filterOptions={[
                {value: 'all', label: t('education.exams.filterAllExams')},
                {value: 'weak', label: t('education.exams.filterWeakOnly')},
              ]}
              filterPredicate={(row, activeFilter) =>
                activeFilter === 'weak' ? row.isWeakSubject : true
              }
            />
          )}
        </Card>
      )}

      {activeTab === 'directory' && (
        <Card>
          <DataTable
            rows={exams}
            columns={directoryColumns}
            getRowKey={(row) => row.id}
            searchableText={(row) =>
              `${row.title} ${row.examProvider} ${t(`management.grades.${row.gradeLevelCode}`)}`
            }
            onEmptyAction={canCreateExams ? openCreateExamModal : undefined}
            emptyActionLabel={
              canCreateExams ? t('education.exams.createExamButton') : undefined
            }
          />
        </Card>
      )}

      <Dialog
        open={examModalOpen}
        onClose={() => setExamModalOpen(false)}
        title={
          editingExam
            ? t('education.exams.examModalEditTitle')
            : t('education.exams.examModalCreateTitle')
        }
        size="md"
      >
        <form onSubmit={handleSaveExam} className="space-y-4">
          {examError && <InlineAlert tone="error" title={examError} />}

          <Input
            label={t('education.exams.examTitleLabel')}
            placeholder={t('education.exams.examTitlePlaceholder')}
            value={examTitle}
            onChange={(event) => setExamTitle(event.target.value)}
            required
          />

          <Input
            label={t('education.exams.examProviderLabel')}
            placeholder={t('education.exams.examProviderPlaceholder')}
            value={examProvider}
            onChange={(event) => setExamProvider(event.target.value)}
            required
          />

          {!editingExam && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label={t('education.exams.examAcademicYearLabel')}
                value={examAcademicYearId}
                options={context.academicYears.map((y) => ({
                  value: y.id,
                  label: y.code,
                }))}
                onChange={(event) => setExamAcademicYearId(event.target.value)}
                required
              />
              <Select
                label={t('education.exams.examGradeLabel')}
                value={examGradeLevelId}
                options={context.gradeLevels.map((g) => ({
                  value: g.id,
                  label: t(`management.grades.${g.code}`),
                }))}
                onChange={(event) => setExamGradeLevelId(event.target.value)}
                required
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('education.exams.examDateLabel')}
              type="date"
              dir="ltr"
              value={examDate}
              onChange={(event) => setExamDate(event.target.value)}
              required
            />
            <Input
              label={t('education.exams.examMaxTScoreLabel')}
              type="number"
              min={100}
              max={20000}
              dir="ltr"
              value={examMaxTScore}
              onChange={(event) => setExamMaxTScore(event.target.value)}
              required
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setExamModalOpen(false)}
              disabled={examSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={examSubmitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={scoreModalOpen}
        onClose={() => setScoreModalOpen(false)}
        title={t('education.exams.scoreModalTitle')}
        size="lg"
      >
        <form onSubmit={handleSaveScore} className="space-y-4">
          {scoreError && <InlineAlert tone="error" title={scoreError} />}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Select
              label={t('education.exams.scoreExamLabel')}
              value={scoreExamId}
              options={exams.map((e) => ({
                value: e.id,
                label: `${e.title} (${formatJalaliDate(e.examDate, 'short')})`,
              }))}
              onChange={(event) => setScoreExamId(event.target.value)}
              required
            />

            <Select
              label={t('education.exams.scoreStudentLabel')}
              value={scoreStudentId}
              options={context.students.map((s) => ({
                value: s.id,
                label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
              }))}
              onChange={(event) => setScoreStudentId(event.target.value)}
              required
            />

            <Select
              label={t('education.exams.scoreSubjectLabel')}
              value={scoreSubjectId}
              options={[
                {value: '', label: t('education.common.overallExamRow')},
                ...context.subjects.map((sub) => ({
                  value: sub.id,
                  label: t(`education.subjects.${sub.code}`),
                })),
              ]}
              onChange={(event) => setScoreSubjectId(event.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Input
              label={t('education.exams.scoreCorrectLabel')}
              type="number"
              min={0}
              max={1000}
              dir="ltr"
              value={scoreCorrect}
              onChange={(event) => setScoreCorrect(event.target.value)}
              required
            />
            <Input
              label={t('education.exams.scoreWrongLabel')}
              type="number"
              min={0}
              max={1000}
              dir="ltr"
              value={scoreWrong}
              onChange={(event) => setScoreWrong(event.target.value)}
              required
            />
            <Input
              label={t('education.exams.scoreBlankLabel')}
              type="number"
              min={0}
              max={1000}
              dir="ltr"
              value={scoreBlank}
              onChange={(event) => setScoreBlank(event.target.value)}
              required
            />
            <Input
              label={t('education.exams.scorePercentageLabel')}
              type="number"
              step="0.01"
              min={-33.33}
              max={100}
              dir="ltr"
              value={scorePercentage}
              onChange={(event) => setScorePercentage(event.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label={t('education.exams.scoreTScoreLabel')}
              type="number"
              min={0}
              max={20000}
              dir="ltr"
              value={scoreTScore}
              onChange={(event) => setScoreTScore(event.target.value)}
            />
            <Input
              label={t('education.exams.scoreCohortRankLabel')}
              type="number"
              min={1}
              dir="ltr"
              value={scoreCohortRank}
              onChange={(event) => setScoreCohortRank(event.target.value)}
            />
            <Input
              label={t('education.exams.scoreNationalRankLabel')}
              type="number"
              min={1}
              dir="ltr"
              value={scoreNationalRank}
              onChange={(event) => setScoreNationalRank(event.target.value)}
            />
          </div>

          <Checkbox
            label={t('education.exams.scoreWeakToggle')}
            checked={scoreIsWeak}
            onChange={(event) => setScoreIsWeak(event.target.checked)}
          />

          <Textarea
            label={t('education.exams.scoreAnalysisLabel')}
            value={scoreAnalysis}
            onChange={(event) => setScoreAnalysis(event.target.value)}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setScoreModalOpen(false)}
              disabled={scoreSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={scoreSubmitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
