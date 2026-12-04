import {
  CalendarDays,
  CheckCircle2,
  ClipboardPlus,
  Clock3,
  Edit3,
  Plus,
  Trash2,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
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
import {formatJalaliDate, getDefaultWeekRange} from '../../lib/jalali';
import type {
  AsyncVisualState,
  EducationContextData,
  StudyItemPriority,
  StudyPlanItemRecord,
  StudyPlanRecord,
  StudyPlanStatus,
} from '../../types/foundation';

interface PlanItemDraft {
  id?: string;
  subjectId: string;
  scheduledDate: string;
  topic: string;
  plannedMinutes: number;
  plannedTestCount: number;
  priority: StudyItemPriority;
}

export function StudyPlanningView({
  token,
  onUnauthorized,
  onQuickLogTask,
}: {
  token: string;
  onUnauthorized: () => void;
  onQuickLogTask: (payload: {
    studentId: string;
    studyPlanItemId: string;
    subjectId: string;
    studyDate: string;
    plannedMinutes: number;
  }) => void;
}) {
  const {notify} = useToast();
  const [context, setContext] = useState<EducationContextData | null>(null);
  const [plans, setPlans] = useState<StudyPlanRecord[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [viewState, setViewState] = useState<AsyncVisualState>('loading');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<StudyPlanRecord | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const defaultWeek = getDefaultWeekRange();
  const [planStudentId, setPlanStudentId] = useState('');
  const [planTitle, setPlanTitle] = useState('');
  const [weekStartDate, setWeekStartDate] = useState(defaultWeek.weekStartDate);
  const [weekEndDate, setWeekEndDate] = useState(defaultWeek.weekEndDate);
  const [planStatus, setPlanStatus] = useState<StudyPlanStatus>('published');
  const [counselorNotes, setCounselorNotes] = useState('');
  const [draftItems, setDraftItems] = useState<PlanItemDraft[]>([]);

  const loadData = useCallback(
    async (studentOverride?: string, statusOverride?: string) => {
      setViewState('loading');
      try {
        const ctx = await apiFetch<EducationContextData>('/api/education/context', {
          token,
          onUnauthorized,
        });
        setContext(ctx);

        const targetStudent =
          studentOverride !== undefined
            ? studentOverride
            : selectedStudentId || '';
        const targetStatus =
          statusOverride !== undefined ? statusOverride : statusFilter;

        const query = new URLSearchParams();
        if (targetStudent) {
          query.set('studentId', targetStudent);
        }
        if (targetStatus && targetStatus !== 'all') {
          query.set('status', targetStatus);
        }

        const qs = query.toString();
        const planRes = await apiFetch<{plans: StudyPlanRecord[]}>(
          `/api/education/study-plans${qs ? `?${qs}` : ''}`,
          {token, onUnauthorized},
        );
        setPlans(planRes.plans);
        setViewState('ready');
      } catch {
        setViewState('error');
      }
    },
    [token, onUnauthorized, selectedStudentId, statusFilter],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const kpis = useMemo(() => {
    const totalPlannedMinutes = plans.reduce(
      (sum, p) => sum + p.totalPlannedMinutes,
      0,
    );
    const totalLoggedMinutes = plans.reduce(
      (sum, p) => sum + p.totalLoggedMinutes,
      0,
    );
    const avgCompletion =
      plans.length > 0
        ? Math.round(
            plans.reduce((sum, p) => sum + p.completionPercentage, 0) / plans.length,
          )
        : 0;
    return {
      totalPlannedMinutes,
      totalLoggedMinutes,
      avgCompletion,
      plansCount: plans.length,
    };
  }, [plans]);

  const openCreateModal = () => {
    const week = getDefaultWeekRange();
    const firstStudent =
      selectedStudentId || context?.students[0]?.id || '';
    const firstSubject = context?.subjects[0]?.id || '';
    setEditingPlan(null);
    setPlanStudentId(firstStudent);
    setPlanTitle('');
    setWeekStartDate(week.weekStartDate);
    setWeekEndDate(week.weekEndDate);
    setPlanStatus('published');
    setCounselorNotes('');
    setDraftItems([
      {
        subjectId: firstSubject,
        scheduledDate: week.weekStartDate,
        topic: '',
        plannedMinutes: 90,
        plannedTestCount: 30,
        priority: 'normal',
      },
    ]);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (plan: StudyPlanRecord) => {
    setEditingPlan(plan);
    setPlanStudentId(plan.studentId);
    setPlanTitle(plan.title);
    setWeekStartDate(plan.weekStartDate);
    setWeekEndDate(plan.weekEndDate);
    setPlanStatus(plan.status);
    setCounselorNotes(plan.counselorNotes ?? '');
    setDraftItems(
      plan.items.map((item) => ({
        id: item.id,
        subjectId: item.subjectId,
        scheduledDate: item.scheduledDate,
        topic: item.topic,
        plannedMinutes: item.plannedMinutes,
        plannedTestCount: item.plannedTestCount,
        priority: item.priority,
      })),
    );
    setFormError(null);
    setModalOpen(true);
  };

  const handleAddItemRow = () => {
    const fallbackSubject = context?.subjects[0]?.id ?? '';
    setDraftItems((prev) => [
      ...prev,
      {
        subjectId: fallbackSubject,
        scheduledDate: weekStartDate,
        topic: '',
        plannedMinutes: 60,
        plannedTestCount: 20,
        priority: 'normal',
      },
    ]);
  };

  const handleRemoveItemRow = (index: number) => {
    setDraftItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmitPlan = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (weekEndDate < weekStartDate) {
      setFormError(t('education.planning.validationDateRange'));
      return;
    }

    if (
      draftItems.length === 0 ||
      draftItems.some((item) => !item.subjectId || !item.topic.trim())
    ) {
      setFormError(t('education.planning.validationItemsRequired'));
      return;
    }

    setSubmitting(true);
    try {
      const normalizedItems = draftItems.map((item, idx) => ({
        ...(item.id ? {id: item.id} : {}),
        subjectId: item.subjectId,
        scheduledDate: item.scheduledDate,
        topic: item.topic.trim(),
        plannedMinutes: Number(item.plannedMinutes),
        plannedTestCount: Number(item.plannedTestCount),
        priority: item.priority,
        sortOrder: idx,
      }));

      if (editingPlan) {
        await apiFetch(`/api/education/study-plans/${editingPlan.id}`, {
          method: 'PATCH',
          token,
          onUnauthorized,
          body: {
            title: planTitle.trim(),
            weekStartDate,
            weekEndDate,
            status: planStatus,
            counselorNotes: counselorNotes.trim() || null,
            items: normalizedItems,
          },
        });
      } else {
        await apiFetch('/api/education/study-plans', {
          method: 'POST',
          token,
          onUnauthorized,
          body: {
            studentId: planStudentId,
            title: planTitle.trim(),
            weekStartDate,
            weekEndDate,
            status: planStatus,
            counselorNotes: counselorNotes.trim() || null,
            items: normalizedItems.map(({id: _omit, ...rest}) => rest),
          },
        });
      }

      setModalOpen(false);
      notify(t('education.planning.saveSuccess'), 'success');
      await loadData();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFormError(error.message);
      } else {
        setFormError(t('states.errorDescription'));
      }
    } finally {
      setSubmitting(false);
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

  if (viewState === 'error' || !context) {
    return (
      <Card>
        <CardContent>
          <ErrorState onRetry={() => void loadData()} />
        </CardContent>
      </Card>
    );
  }

  const canManagePlans = context.capabilities.canManagePlans;
  const canSubmitLogs = context.capabilities.canSubmitStudyLogs;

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

  const studentSelectOptions = [
    ...(context.students.length > 1
      ? [{value: '', label: t('education.common.allStudents')}]
      : []),
    ...context.students.map((s) => ({
      value: s.id,
      label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
    })),
  ];

  const statusFilterOptions = [
    {value: 'all', label: t('education.planning.filterAll')},
    {value: 'published', label: t('education.planning.statuses.published')},
    ...(canManagePlans
      ? [{value: 'draft', label: t('education.planning.statuses.draft')}]
      : []),
    {value: 'archived', label: t('education.planning.statuses.archived')},
  ];

  const subjectOptions = context.subjects.map((sub) => ({
    value: sub.id,
    label: t(`education.subjects.${sub.code}`),
  }));

  const groupItemsByDate = (items: StudyPlanItemRecord[]) => {
    const map = new Map<string, StudyPlanItemRecord[]>();
    for (const item of items) {
      const list = map.get(item.scheduledDate) ?? [];
      list.push(item);
      map.set(item.scheduledDate, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
            {t('education.planning.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            {t('education.planning.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {context.students.length > 1 && (
            <div className="w-56">
              <Select
                aria-label={t('education.common.studentSelectorLabel')}
                value={selectedStudentId}
                options={studentSelectOptions}
                onChange={(event) => {
                  const next = event.target.value;
                  setSelectedStudentId(next);
                  void loadData(next, statusFilter);
                }}
              />
            </div>
          )}

          <div className="w-44">
            <Select
              aria-label={t('education.planning.statusLabel')}
              value={statusFilter}
              options={statusFilterOptions}
              onChange={(event) => {
                const next = event.target.value;
                setStatusFilter(next);
                void loadData(selectedStudentId, next);
              }}
            />
          </div>

          {canManagePlans && (
            <Button
              variant="primary"
              icon={<Plus className="h-4 w-4" />}
              onClick={openCreateModal}
            >
              {t('education.planning.createButton')}
            </Button>
          )}
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card padding="md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                {t('education.planning.kpiTotalPlanned')}
              </p>
              <p className="text-xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {formatMinutesAsPersianDuration(kpis.totalPlannedMinutes)}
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
                {t('education.planning.kpiLoggedDuration')}
              </p>
              <p className="text-xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {formatMinutesAsPersianDuration(kpis.totalLoggedMinutes)}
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
                {t('education.planning.kpiCompletion')}
              </p>
              <p className="text-xl font-bold text-[var(--accent-primary)] mt-2 tabular-nums">
                {t('education.common.percentValue', {
                  value: formatPersianNumber(kpis.avgCompletion),
                })}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <CalendarDays className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card padding="md">
          <div>
            <p className="text-xs text-[var(--text-muted)]">
              {t('education.planning.kpiActivePlans')}
            </p>
            <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
              {formatPersianNumber(kpis.plansCount)}
            </p>
          </div>
        </Card>
      </section>

      {plans.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              title={t('education.planning.emptyTitle')}
              description={t('education.planning.emptyDescription')}
              actionLabel={
                canManagePlans ? t('education.planning.createButton') : undefined
              }
              onAction={canManagePlans ? openCreateModal : undefined}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {plans.map((plan) => {
            const dailyGroups = groupItemsByDate(plan.items);
            return (
              <Card key={plan.id}>
                <CardHeader>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{plan.title}</CardTitle>
                      <span className="text-xs text-[var(--text-muted)] tabular-nums">
                        · {t(`education.planning.statuses.${plan.status}`)} ·{' '}
                        {t('education.common.revisionLabel', {
                          count: formatPersianNumber(plan.revisionNumber),
                        })}
                      </span>
                    </div>
                    <CardDescription className="tabular-nums">
                      {plan.studentName} ({plan.studentCode}) ·{' '}
                      {t('education.common.dateRange', {
                        from: formatJalaliDate(plan.weekStartDate, 'short'),
                        to: formatJalaliDate(plan.weekEndDate, 'short'),
                      })}{' '}
                      · {plan.counselorName}
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 tabular-nums">
                    <div className="text-end">
                      <p className="text-xs text-[var(--text-muted)]">
                        {formatMinutesAsPersianDuration(plan.totalLoggedMinutes)} /{' '}
                        {formatMinutesAsPersianDuration(plan.totalPlannedMinutes)}
                      </p>
                      <p className="text-sm font-bold text-[var(--accent-primary)]">
                        {t('education.common.percentValue', {
                          value: formatPersianNumber(plan.completionPercentage),
                        })}
                      </p>
                    </div>

                    {canManagePlans && (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<Edit3 className="h-3.5 w-3.5" />}
                        onClick={() => openEditModal(plan)}
                      >
                        {t('education.planning.editButton')}
                      </Button>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="h-2 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(0, plan.completionPercentage))}%`,
                      }}
                    />
                  </div>

                  {plan.counselorNotes && (
                    <InlineAlert
                      tone="info"
                      title={t('education.planning.counselorNotesLabel')}
                      description={plan.counselorNotes}
                    />
                  )}

                  <div className="divide-y divide-[var(--border-subtle)]">
                    {dailyGroups.map(([dateKey, items]) => (
                      <div key={dateKey} className="py-3.5 first:pt-1 last:pb-1 space-y-2.5">
                        <p className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
                          {formatJalaliDate(dateKey, 'weekday')}
                        </p>

                        <div className="space-y-2">
                          {items.map((item) => (
                            <div
                              key={item.id}
                              className="flex flex-wrap items-center justify-between gap-3 py-2 px-3 rounded-xl bg-[var(--bg-surface-subtle)]/55"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <p className="text-sm font-semibold text-[var(--text-primary)]">
                                  {t(`education.subjects.${item.subjectCode}`)} — {item.topic}
                                </p>
                                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                                  {t('education.planning.itemPlannedMeta', {
                                    minutes: formatMinutesAsPersianDuration(
                                      item.plannedMinutes,
                                    ),
                                    tests: formatPersianNumber(item.plannedTestCount),
                                  })}{' '}
                                  · {t(`education.planning.priorities.${item.priority}`)}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                                <span className="text-xs text-[var(--text-secondary)]">
                                  {t('education.planning.itemLoggedMeta', {
                                    minutes: formatMinutesAsPersianDuration(
                                      item.loggedMinutes,
                                    ),
                                    percent: formatPersianNumber(
                                      item.completionPercentage,
                                    ),
                                  })}
                                </span>

                                {canSubmitLogs && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    icon={<ClipboardPlus className="h-3.5 w-3.5" />}
                                    onClick={() =>
                                      onQuickLogTask({
                                        studentId: plan.studentId,
                                        studyPlanItemId: item.id,
                                        subjectId: item.subjectId,
                                        studyDate: item.scheduledDate,
                                        plannedMinutes: item.plannedMinutes,
                                      })
                                    }
                                  >
                                    {t('education.planning.logTaskButton')}
                                  </Button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingPlan
            ? t('education.planning.modalEditTitle')
            : t('education.planning.modalCreateTitle')
        }
        size="lg"
      >
        <form onSubmit={handleSubmitPlan} className="space-y-4">
          {formError && <InlineAlert tone="error" title={formError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!editingPlan && (
              <Select
                label={t('education.planning.studentLabel')}
                value={planStudentId}
                options={context.students.map((s) => ({
                  value: s.id,
                  label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
                }))}
                onChange={(event) => setPlanStudentId(event.target.value)}
                required
              />
            )}

            <Input
              label={t('education.planning.planTitleLabel')}
              placeholder={t('education.planning.planTitlePlaceholder')}
              value={planTitle}
              onChange={(event) => setPlanTitle(event.target.value)}
              required
            />

            <Select
              label={t('education.planning.statusLabel')}
              value={planStatus}
              options={[
                {value: 'published', label: t('education.planning.statuses.published')},
                {value: 'draft', label: t('education.planning.statuses.draft')},
                {value: 'archived', label: t('education.planning.statuses.archived')},
              ]}
              onChange={(event) =>
                setPlanStatus(event.target.value as StudyPlanStatus)
              }
            />

            <Input
              label={t('education.planning.weekStartLabel')}
              type="date"
              dir="ltr"
              value={weekStartDate}
              onChange={(event) => setWeekStartDate(event.target.value)}
              required
            />

            <Input
              label={t('education.planning.weekEndLabel')}
              type="date"
              dir="ltr"
              value={weekEndDate}
              onChange={(event) => setWeekEndDate(event.target.value)}
              required
            />
          </div>

          <Textarea
            label={t('education.planning.counselorNotesInput')}
            value={counselorNotes}
            onChange={(event) => setCounselorNotes(event.target.value)}
          />

          <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {t('education.planning.itemsSectionTitle')}
              </h3>
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={handleAddItemRow}
              >
                {t('education.planning.addItemButton')}
              </Button>
            </div>

            <div className="space-y-3">
              {draftItems.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-[var(--bg-surface-subtle)]/60 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Select
                      label={t('education.planning.itemSubjectLabel')}
                      value={item.subjectId}
                      options={subjectOptions}
                      onChange={(event) =>
                        setDraftItems((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx ? {...row, subjectId: event.target.value} : row,
                          ),
                        )
                      }
                      required
                    />
                    <Input
                      label={t('education.planning.itemDateLabel')}
                      type="date"
                      dir="ltr"
                      value={item.scheduledDate}
                      onChange={(event) =>
                        setDraftItems((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx
                              ? {...row, scheduledDate: event.target.value}
                              : row,
                          ),
                        )
                      }
                      required
                    />
                    <Select
                      label={t('education.planning.itemPriorityLabel')}
                      value={item.priority}
                      options={[
                        {value: 'low', label: t('education.planning.priorities.low')},
                        {
                          value: 'normal',
                          label: t('education.planning.priorities.normal'),
                        },
                        {value: 'high', label: t('education.planning.priorities.high')},
                      ]}
                      onChange={(event) =>
                        setDraftItems((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx
                              ? {
                                  ...row,
                                  priority: event.target.value as StudyItemPriority,
                                }
                              : row,
                          ),
                        )
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <div className="sm:col-span-2">
                      <Input
                        label={t('education.planning.itemTopicLabel')}
                        placeholder={t('education.planning.itemTopicPlaceholder')}
                        value={item.topic}
                        onChange={(event) =>
                          setDraftItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? {...row, topic: event.target.value} : row,
                            ),
                          )
                        }
                        required
                      />
                    </div>
                    <Input
                      label={t('education.planning.itemMinutesLabel')}
                      type="number"
                      min={1}
                      max={720}
                      dir="ltr"
                      value={String(item.plannedMinutes)}
                      onChange={(event) =>
                        setDraftItems((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx
                              ? {...row, plannedMinutes: Number(event.target.value)}
                              : row,
                          ),
                        )
                      }
                      required
                    />
                    <div className="flex items-end gap-2">
                      <Input
                        label={t('education.planning.itemTestsLabel')}
                        type="number"
                        min={0}
                        max={2000}
                        dir="ltr"
                        value={String(item.plannedTestCount)}
                        onChange={(event) =>
                          setDraftItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx
                                ? {...row, plannedTestCount: Number(event.target.value)}
                                : row,
                            ),
                          )
                        }
                      />
                      {draftItems.length > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('education.planning.removeItemButton')}
                          onClick={() => handleRemoveItemRow(idx)}
                          icon={<Trash2 className="h-4 w-4 text-[var(--status-danger)]" />}
                        >
                          {''}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setModalOpen(false)}
              disabled={submitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
