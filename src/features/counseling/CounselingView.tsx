import {
  AlertTriangle,
  BellPlus,
  CalendarClock,
  CheckCircle2,
  Lock,
  MessageSquarePlus,
  PhoneCall,
  Users,
  Video,
  XCircle,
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
import {formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate, toIsoDateString} from '../../lib/jalali';
import type {
  AsyncVisualState,
  AuthenticatedUser,
  CounselingWorkspaceResponse,
  FollowUpStatus,
  InteractionChannel,
  InteractionRecord,
  NotificationCategory,
  PlatformNotification,
} from '../../types/foundation';

type CounselingTab = 'interactions' | 'followUps' | 'notifications';

function toLocalDateTimeInputValue(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function ChannelLabel({channel}: {channel: InteractionChannel}) {
  const icon =
    channel === 'phone_call' ? (
      <PhoneCall className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
    ) : channel === 'online_video' ? (
      <Video className="h-3.5 w-3.5 shrink-0 text-[var(--status-info)]" aria-hidden="true" />
    ) : (
      <Users className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
    );

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
      {icon}
      <span>{t(`operations.counseling.channels.${channel}`)}</span>
    </span>
  );
}

function FollowUpBadge({
  status,
  isOverdue,
  followUpDate,
}: {
  status: FollowUpStatus;
  isOverdue: boolean;
  followUpDate: string | null;
}) {
  const colorClass =
    status === 'completed'
      ? 'text-[var(--status-success)]'
      : status === 'cancelled'
        ? 'text-[var(--text-muted)]'
        : isOverdue
          ? 'text-[var(--status-danger)] font-semibold'
          : status === 'pending'
            ? 'text-[var(--status-warning)] font-medium'
            : 'text-[var(--text-muted)]';

  return (
    <div className="space-y-0.5">
      <div className={`inline-flex items-center gap-1.5 text-xs ${colorClass}`}>
        {isOverdue && (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{t(`operations.counseling.followUpStatuses.${status}`)}</span>
      </div>
      {followUpDate && (
        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
          {formatJalaliDate(followUpDate, 'short')}
          {isOverdue ? ` — ${t('operations.counseling.overdueLabel')}` : ''}
        </p>
      )}
    </div>
  );
}

export function CounselingView({
  token,
  currentUser,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNotificationsChanged,
  onUnauthorized,
}: {
  token: string;
  currentUser: AuthenticatedUser;
  notifications: PlatformNotification[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onNotificationsChanged: () => void;
  onUnauthorized: () => void;
}) {
  const {notify} = useToast();
  const [workspace, setWorkspace] = useState<CounselingWorkspaceResponse | null>(
    null,
  );
  const [viewState, setViewState] = useState<AsyncVisualState>('loading');
  const [activeTab, setActiveTab] = useState<CounselingTab>('interactions');
  const [studentFilter, setStudentFilter] = useState<string>('');
  const [channelFilter, setChannelFilter] = useState<string>('all');

  // Create interaction modal
  const [createOpen, setCreateOpen] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [guardianId, setGuardianId] = useState('');
  const [channel, setChannel] = useState<InteractionChannel>('phone_call');
  const [occurredAt, setOccurredAt] = useState(() => toLocalDateTimeInputValue());
  const [durationMinutes, setDurationMinutes] = useState('25');
  const [summary, setSummary] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');
  const [followUpStatus, setFollowUpStatus] = useState<FollowUpStatus>('pending');
  const [followUpDate, setFollowUpDate] = useState(() => toIsoDateString());
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // Follow-up modal
  const [editingFollowUp, setEditingFollowUp] =
    useState<InteractionRecord | null>(null);
  const [nextFollowUpStatus, setNextFollowUpStatus] =
    useState<FollowUpStatus>('completed');
  const [nextFollowUpDate, setNextFollowUpDate] = useState('');
  const [followUpSubmitting, setFollowUpSubmitting] = useState(false);

  // Send notification modal
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [recipientUserId, setRecipientUserId] = useState('');
  const [notifCategory, setNotifCategory] =
    useState<NotificationCategory>('follow_up');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifNote, setNotifNote] = useState('');
  const [notifyError, setNotifyError] = useState<string | null>(null);
  const [notifySubmitting, setNotifySubmitting] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setViewState('loading');
    try {
      const params = new URLSearchParams();
      if (studentFilter) {
        params.set('studentId', studentFilter);
      }
      if (channelFilter !== 'all') {
        params.set('channel', channelFilter);
      }
      const query = params.toString();
      const data = await apiFetch<CounselingWorkspaceResponse>(
        `/api/operations/counseling${query ? `?${query}` : ''}`,
        {
          token,
          onUnauthorized,
        },
      );
      setWorkspace(data);
      setViewState('ready');
    } catch {
      setViewState('error');
    }
  }, [token, studentFilter, channelFilter, onUnauthorized]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const students = workspace?.students ?? [];
  const selectedStudent = useMemo(
    () => students.find((s) => s.id === studentId) ?? students[0] ?? null,
    [students, studentId],
  );

  const recipientOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of students) {
      map.set(
        s.userId,
        `${s.firstName} ${s.lastName} (${s.studentCode})`,
      );
      for (const g of s.guardians) {
        if (!map.has(g.guardianUserId)) {
          map.set(
            g.guardianUserId,
            `${g.fullName} — ${s.firstName} ${s.lastName}`,
          );
        }
      }
    }
    return Array.from(map.entries()).map(([value, label]) => ({value, label}));
  }, [students]);

  const allowedNotificationCategories = useMemo(() => {
    const items: NotificationCategory[] = [
      'follow_up',
      'study_plan',
      'exam',
      'announcement',
    ];
    if (currentUser.role === 'admin') {
      items.push('payment_due');
    }
    return items.map((cat) => ({
      value: cat,
      label: t(`operations.notifications.categories.${cat}`),
    }));
  }, [currentUser.role]);

  const openCreateModal = () => {
    const defaultStudent = students[0]?.id ?? '';
    setStudentId(studentFilter || defaultStudent);
    setGuardianId('');
    setChannel('phone_call');
    setOccurredAt(toLocalDateTimeInputValue());
    setDurationMinutes('25');
    setSummary('');
    setPrivateNotes('');
    setFollowUpStatus('pending');
    setFollowUpDate(toIsoDateString());
    setCreateError(null);
    setCreateOpen(true);
  };

  const openNotifyModal = () => {
    setRecipientUserId(recipientOptions[0]?.value ?? '');
    setNotifCategory('follow_up');
    setNotifTitle('');
    setNotifNote('');
    setNotifyError(null);
    setNotifyOpen(true);
  };

  const handleCreateInteraction = async (event: FormEvent) => {
    event.preventDefault();
    setCreateError(null);

    const parsedOccurred = new Date(occurredAt);
    if (!studentId || Number.isNaN(parsedOccurred.getTime())) {
      setCreateError(t('states.errorDescription'));
      return;
    }

    setCreateSubmitting(true);
    try {
      await apiFetch('/api/operations/interactions', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          studentId,
          guardianId: guardianId || null,
          channel,
          occurredAt: parsedOccurred.toISOString(),
          durationMinutes: Math.max(0, Number(durationMinutes) || 0),
          summary: summary.trim(),
          privateNotes: privateNotes.trim() ? privateNotes.trim() : null,
          followUpStatus,
          followUpDate:
            followUpStatus === 'none' ? null : followUpDate || null,
        },
      });
      setCreateOpen(false);
      notify(t('operations.counseling.saveSuccess'), 'success');
      await loadWorkspace();
      onNotificationsChanged();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setCreateError(error.message);
      } else {
        setCreateError(t('states.errorDescription'));
      }
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleQuickFollowUpChange = async (
    record: InteractionRecord,
    targetStatus: FollowUpStatus,
  ) => {
    try {
      await apiFetch(`/api/operations/interactions/${record.id}/follow-up`, {
        method: 'PATCH',
        token,
        onUnauthorized,
        body: {
          followUpStatus: targetStatus,
          followUpDate: record.followUpDate,
        },
      });
      notify(t('operations.counseling.followUpUpdated'), 'success');
      await loadWorkspace();
    } catch {
      notify(t('states.errorDescription'), 'error');
    }
  };

  const handleUpdateFollowUpModal = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingFollowUp) {
      return;
    }
    setFollowUpSubmitting(true);
    try {
      await apiFetch(
        `/api/operations/interactions/${editingFollowUp.id}/follow-up`,
        {
          method: 'PATCH',
          token,
          onUnauthorized,
          body: {
            followUpStatus: nextFollowUpStatus,
            followUpDate:
              nextFollowUpStatus === 'none'
                ? null
                : nextFollowUpDate || null,
          },
        },
      );
      setEditingFollowUp(null);
      notify(t('operations.counseling.followUpUpdated'), 'success');
      await loadWorkspace();
    } catch {
      notify(t('states.errorDescription'), 'error');
    } finally {
      setFollowUpSubmitting(false);
    }
  };

  const handleSendNotification = async (event: FormEvent) => {
    event.preventDefault();
    setNotifyError(null);
    if (!recipientUserId || notifTitle.trim().length < 2) {
      setNotifyError(t('states.errorDescription'));
      return;
    }
    setNotifySubmitting(true);
    try {
      await apiFetch('/api/operations/notifications', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          recipientUserId,
          category: notifCategory,
          titleKey: 'operations.notifications.customTitleDefault',
          messagePayload: {
            customTitle: notifTitle.trim(),
            note: notifNote.trim() || undefined,
          },
          actionUrl:
            notifCategory === 'study_plan'
              ? '/planning'
              : notifCategory === 'exam'
                ? '/exams'
                : notifCategory === 'payment_due'
                  ? '/finance'
                  : '/counseling',
        },
      });
      setNotifyOpen(false);
      notify(t('operations.notifications.sendSuccess'), 'success');
      onNotificationsChanged();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setNotifyError(error.message);
      } else {
        setNotifyError(t('states.errorDescription'));
      }
    } finally {
      setNotifySubmitting(false);
    }
  };

  const interactions = workspace?.interactions ?? [];
  const followUpRows = useMemo(
    () =>
      interactions
        .filter((item) => item.followUpStatus !== 'none')
        .sort((a, b) => {
          if (a.isOverdue !== b.isOverdue) {
            return a.isOverdue ? -1 : 1;
          }
          if (a.followUpStatus === 'pending' && b.followUpStatus !== 'pending') {
            return -1;
          }
          if (a.followUpStatus !== 'pending' && b.followUpStatus === 'pending') {
            return 1;
          }
          return (a.followUpDate ?? '').localeCompare(b.followUpDate ?? '');
        }),
    [interactions],
  );

  const interactionColumns: DataTableColumn<InteractionRecord>[] = [
    {
      key: 'occurredAt',
      header: t('operations.counseling.columns.date'),
      numeric: true,
      sortValue: (row) => row.occurredAt,
      render: (row) => (
        <div className="space-y-0.5">
          <p className="text-xs font-medium text-[var(--text-primary)] tabular-nums">
            {formatJalaliDate(row.occurredAt, 'short')}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">{row.counselorName}</p>
        </div>
      ),
    },
    {
      key: 'student',
      header: t('operations.counseling.columns.student'),
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            {row.studentName}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {row.studentCode}
          </p>
        </div>
      ),
    },
    {
      key: 'channel',
      header: t('operations.counseling.columns.channel'),
      render: (row) => <ChannelLabel channel={row.channel} />,
    },
    {
      key: 'guardian',
      header: t('operations.counseling.columns.guardian'),
      render: (row) => (
        <span className="text-xs text-[var(--text-secondary)]">
          {row.guardianName ?? t('operations.counseling.studentSelfChannel')}
        </span>
      ),
    },
    {
      key: 'duration',
      header: t('operations.counseling.columns.duration'),
      numeric: true,
      sortValue: (row) => row.durationMinutes,
      render: (row) => (
        <span className="text-xs tabular-nums text-[var(--text-secondary)]">
          {formatPersianNumber(row.durationMinutes)}{' '}
          {t('operations.counseling.minutesUnit')}
        </span>
      ),
    },
    {
      key: 'summary',
      header: t('operations.counseling.columns.summary'),
      render: (row) => (
        <div className="max-w-xs whitespace-normal space-y-1">
          <p className="text-xs text-[var(--text-primary)] leading-relaxed">
            {row.summary}
          </p>
          {row.privateNotes && (
            <p className="text-[11px] text-[var(--accent-primary)] flex items-start gap-1">
              <Lock className="h-3 w-3 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                {t('operations.counseling.privateNoteBadge')} {row.privateNotes}
              </span>
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'followUp',
      header: t('operations.counseling.columns.followUp'),
      render: (row) => (
        <FollowUpBadge
          status={row.followUpStatus}
          isOverdue={row.isOverdue}
          followUpDate={row.followUpDate}
        />
      ),
    },
  ];

  if (workspace?.canWrite) {
    interactionColumns.push({
      key: 'actions',
      header: t('operations.counseling.columns.actions'),
      align: 'end',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          {row.followUpStatus === 'pending' && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleQuickFollowUpChange(row, 'completed')}
                icon={<CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)]" />}
              >
                {t('operations.counseling.completeFollowUp')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleQuickFollowUpChange(row, 'cancelled')}
                icon={<XCircle className="h-3.5 w-3.5 text-[var(--text-muted)]" />}
              >
                {t('operations.counseling.cancelFollowUp')}
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEditingFollowUp(row);
              setNextFollowUpStatus(row.followUpStatus);
              setNextFollowUpDate(row.followUpDate ?? toIsoDateString());
            }}
            icon={<CalendarClock className="h-3.5 w-3.5" />}
          >
            {t('operations.counseling.editFollowUp')}
          </Button>
        </div>
      ),
    });
  }

  if (viewState === 'loading') {
    return (
      <Card>
        <CardContent>
          <LoadingSkeleton rows={5} />
        </CardContent>
      </Card>
    );
  }

  if (viewState === 'error' || !workspace) {
    return <ErrorState onRetry={() => void loadWorkspace()} />;
  }

  const {summary: stats, canWrite} = workspace;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>{t('operations.counseling.title')}</CardTitle>
            <CardDescription>
              {t('operations.counseling.subtitle')}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canWrite && (
              <>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={openNotifyModal}
                  disabled={recipientOptions.length === 0}
                  icon={<BellPlus className="h-4 w-4" />}
                >
                  {t('operations.counseling.notifyButton')}
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  onClick={openCreateModal}
                  disabled={students.length === 0}
                  icon={<MessageSquarePlus className="h-4 w-4" />}
                >
                  {t('operations.counseling.logButton')}
                </Button>
              </>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 p-4">
              <p className="text-xs text-[var(--text-muted)]">
                {t('operations.counseling.kpiTotalInteractions')}
              </p>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
                {formatPersianNumber(stats.totalInteractions)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 p-4">
              <p className="text-xs text-[var(--text-muted)]">
                {t('operations.counseling.kpiCallsAndMeetings')}
              </p>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
                {formatPersianNumber(
                  stats.callsCount + stats.parentMeetingsCount,
                )}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 p-4">
              <p className="text-xs text-[var(--text-muted)]">
                {t('operations.counseling.kpiPendingFollowUps')}
              </p>
              <p className="text-2xl font-bold text-[var(--status-warning)] mt-1.5 tabular-nums">
                {formatPersianNumber(stats.pendingFollowUps)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 p-4">
              <p className="text-xs text-[var(--text-muted)]">
                {t('operations.counseling.kpiOverdueFollowUps')}
              </p>
              <p className="text-2xl font-bold text-[var(--status-danger)] mt-1.5 tabular-nums">
                {formatPersianNumber(stats.overdueFollowUps)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-subtle)]">
              {(
                ['interactions', 'followUps', 'notifications'] as CounselingTab[]
              ).map((tabId) => {
                const isActive = activeTab === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setActiveTab(tabId)}
                    className={[
                      'px-3.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap',
                      isActive
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs font-semibold'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    {t(`operations.counseling.tabs.${tabId}`)}
                  </button>
                );
              })}
            </div>

            {activeTab !== 'notifications' && (
              <div className="flex flex-wrap items-center gap-3">
                <div className="w-52">
                  <Select
                    aria-label={t('operations.counseling.studentLabel')}
                    value={studentFilter}
                    onChange={(event) => setStudentFilter(event.target.value)}
                    options={[
                      {value: '', label: t('operations.counseling.allStudents')},
                      ...students.map((s) => ({
                        value: s.id,
                        label: `${s.firstName} ${s.lastName}`,
                      })),
                    ]}
                  />
                </div>
                <div className="w-44">
                  <Select
                    aria-label={t('operations.counseling.channelLabel')}
                    value={channelFilter}
                    onChange={(event) => setChannelFilter(event.target.value)}
                    options={[
                      {value: 'all', label: t('operations.counseling.channels.all')},
                      {
                        value: 'phone_call',
                        label: t('operations.counseling.channels.phone_call'),
                      },
                      {
                        value: 'in_person',
                        label: t('operations.counseling.channels.in_person'),
                      },
                      {
                        value: 'online_video',
                        label: t('operations.counseling.channels.online_video'),
                      },
                      {
                        value: 'parent_meeting',
                        label: t('operations.counseling.channels.parent_meeting'),
                      },
                    ]}
                  />
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {activeTab === 'interactions' && (
        <Card>
          {interactions.length === 0 ? (
            <EmptyState
              title={t('operations.counseling.emptyTitle')}
              description={t('operations.counseling.emptyDescription')}
              actionLabel={
                canWrite && students.length > 0
                  ? t('operations.counseling.logButton')
                  : undefined
              }
              onAction={
                canWrite && students.length > 0 ? openCreateModal : undefined
              }
            />
          ) : (
            <DataTable
              rows={interactions}
              columns={interactionColumns}
              getRowKey={(row) => row.id}
              searchableText={(row) =>
                `${row.studentName} ${row.studentCode} ${row.counselorName} ${row.guardianName ?? ''} ${row.summary}`
              }
            />
          )}
        </Card>
      )}

      {activeTab === 'followUps' && (
        <Card>
          {followUpRows.length === 0 ? (
            <EmptyState
              title={t('operations.counseling.emptyTitle')}
              description={t('operations.counseling.emptyDescription')}
            />
          ) : (
            <DataTable
              rows={followUpRows}
              columns={interactionColumns}
              getRowKey={(row) => row.id}
              filterOptions={[
                {
                  value: 'all',
                  label: t('operations.counseling.followUpStatuses.all'),
                },
                {
                  value: 'pending',
                  label: t('operations.counseling.followUpStatuses.pending'),
                },
                {
                  value: 'completed',
                  label: t('operations.counseling.followUpStatuses.completed'),
                },
                {
                  value: 'cancelled',
                  label: t('operations.counseling.followUpStatuses.cancelled'),
                },
              ]}
              filterPredicate={(row, filter) => row.followUpStatus === filter}
              searchableText={(row) =>
                `${row.studentName} ${row.summary} ${row.counselorName}`
              }
            />
          )}
        </Card>
      )}

      {activeTab === 'notifications' && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t('operations.notifications.inboxTitle')}</CardTitle>
              <CardDescription>
                {t('operations.notifications.unreadBadge', {
                  count: formatPersianNumber(
                    notifications.filter((n) => !n.isRead).length,
                  ),
                })}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {notifications.some((n) => !n.isRead) && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onMarkAllNotificationsRead}
                >
                  {t('operations.notifications.markAllRead')}
                </Button>
              )}
              {canWrite && recipientOptions.length > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={openNotifyModal}
                  icon={<BellPlus className="h-4 w-4" />}
                >
                  {t('operations.notifications.sendButton')}
                </Button>
              )}
            </div>
          </CardHeader>

          {notifications.length === 0 ? (
            <EmptyState
              title={t('operations.notifications.emptyTitle')}
              description={t('operations.notifications.emptyDescription')}
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {notifications.map((item) => {
                const customTitle = item.messagePayload?.customTitle;
                const title =
                  typeof customTitle === 'string' && customTitle.trim()
                    ? customTitle
                    : t(item.titleKey);
                const note =
                  typeof item.messagePayload?.note === 'string'
                    ? item.messagePayload.note
                    : '';
                return (
                  <div
                    key={item.id}
                    className={[
                      'px-6 py-4 flex items-center justify-between gap-4',
                      item.isRead
                        ? 'bg-[var(--bg-surface)]'
                        : 'bg-[var(--accent-soft)]/30',
                    ].join(' ')}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                        <span>
                          {t(`operations.notifications.categories.${item.category}`)}
                        </span>
                        <span aria-hidden="true">•</span>
                        <span className="tabular-nums">
                          {formatJalaliDate(item.createdAt, 'short')}
                        </span>
                        <span aria-hidden="true">•</span>
                        <span>
                          {item.isRead
                            ? t('operations.notifications.readLabel')
                            : t('operations.notifications.unreadLabel')}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {title}
                      </p>
                      {note && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          {note}
                        </p>
                      )}
                    </div>
                    {!item.isRead && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onMarkNotificationRead(item.id)}
                      >
                        {t('operations.notifications.markRead')}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('operations.counseling.modalCreateTitle')}
        size="lg"
      >
        <form onSubmit={handleCreateInteraction} className="space-y-4">
          {createError && <InlineAlert tone="error" title={createError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('operations.counseling.studentLabel')}
              value={studentId}
              onChange={(event) => {
                setStudentId(event.target.value);
                setGuardianId('');
              }}
              required
              options={students.map((s) => ({
                value: s.id,
                label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
              }))}
            />

            <Select
              label={t('operations.counseling.channelLabel')}
              value={channel}
              onChange={(event) =>
                setChannel(event.target.value as InteractionChannel)
              }
              required
              options={[
                {
                  value: 'phone_call',
                  label: t('operations.counseling.channels.phone_call'),
                },
                {
                  value: 'in_person',
                  label: t('operations.counseling.channels.in_person'),
                },
                {
                  value: 'online_video',
                  label: t('operations.counseling.channels.online_video'),
                },
                {
                  value: 'parent_meeting',
                  label: t('operations.counseling.channels.parent_meeting'),
                },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Select
              label={t('operations.counseling.guardianLabel')}
              value={guardianId}
              onChange={(event) => setGuardianId(event.target.value)}
              options={[
                {
                  value: '',
                  label: t('operations.counseling.noGuardianOption'),
                },
                ...(selectedStudent?.guardians ?? []).map((g) => ({
                  value: g.guardianId,
                  label: g.fullName,
                })),
              ]}
            />

            <Input
              label={t('operations.counseling.occurredAtLabel')}
              type="datetime-local"
              dir="ltr"
              value={occurredAt}
              onChange={(event) => setOccurredAt(event.target.value)}
              required
            />

            <Input
              label={t('operations.counseling.durationLabel')}
              type="number"
              min={0}
              max={360}
              dir="ltr"
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(event.target.value)}
              required
            />
          </div>

          <Textarea
            label={t('operations.counseling.summaryLabel')}
            placeholder={t('operations.counseling.summaryPlaceholder')}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            required
          />

          <Textarea
            label={t('operations.counseling.privateNotesLabel')}
            value={privateNotes}
            onChange={(event) => setPrivateNotes(event.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('operations.counseling.followUpStatusLabel')}
              value={followUpStatus}
              onChange={(event) =>
                setFollowUpStatus(event.target.value as FollowUpStatus)
              }
              options={[
                {
                  value: 'none',
                  label: t('operations.counseling.followUpStatuses.none'),
                },
                {
                  value: 'pending',
                  label: t('operations.counseling.followUpStatuses.pending'),
                },
                {
                  value: 'completed',
                  label: t('operations.counseling.followUpStatuses.completed'),
                },
              ]}
            />

            {followUpStatus !== 'none' && (
              <Input
                label={t('operations.counseling.followUpDateLabel')}
                type="date"
                dir="ltr"
                value={followUpDate}
                onChange={(event) => setFollowUpDate(event.target.value)}
                required={followUpStatus === 'pending'}
              />
            )}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setCreateOpen(false)}
              disabled={createSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={createSubmitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(editingFollowUp)}
        onClose={() => setEditingFollowUp(null)}
        title={t('operations.counseling.modalUpdateFollowUpTitle')}
        size="sm"
      >
        <form onSubmit={handleUpdateFollowUpModal} className="space-y-4">
          <Select
            label={t('operations.counseling.followUpStatusLabel')}
            value={nextFollowUpStatus}
            onChange={(event) =>
              setNextFollowUpStatus(event.target.value as FollowUpStatus)
            }
            options={[
              {
                value: 'pending',
                label: t('operations.counseling.followUpStatuses.pending'),
              },
              {
                value: 'completed',
                label: t('operations.counseling.followUpStatuses.completed'),
              },
              {
                value: 'cancelled',
                label: t('operations.counseling.followUpStatuses.cancelled'),
              },
              {
                value: 'none',
                label: t('operations.counseling.followUpStatuses.none'),
              },
            ]}
          />

          {nextFollowUpStatus !== 'none' && (
            <Input
              label={t('operations.counseling.followUpDateLabel')}
              type="date"
              dir="ltr"
              value={nextFollowUpDate}
              onChange={(event) => setNextFollowUpDate(event.target.value)}
            />
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setEditingFollowUp(null)}
              disabled={followUpSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={followUpSubmitting}
            >
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={notifyOpen}
        onClose={() => setNotifyOpen(false)}
        title={t('operations.notifications.sendModalTitle')}
        size="md"
      >
        <form onSubmit={handleSendNotification} className="space-y-4">
          {notifyError && <InlineAlert tone="error" title={notifyError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('operations.notifications.recipientLabel')}
              value={recipientUserId}
              onChange={(event) => setRecipientUserId(event.target.value)}
              required
              options={recipientOptions}
            />

            <Select
              label={t('operations.notifications.categoryLabel')}
              value={notifCategory}
              onChange={(event) =>
                setNotifCategory(event.target.value as NotificationCategory)
              }
              required
              options={allowedNotificationCategories}
            />
          </div>

          <Input
            label={t('operations.notifications.titleInputLabel')}
            value={notifTitle}
            onChange={(event) => setNotifTitle(event.target.value)}
            required
          />

          <Textarea
            label={t('operations.notifications.noteInputLabel')}
            value={notifNote}
            onChange={(event) => setNotifNote(event.target.value)}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setNotifyOpen(false)}
              disabled={notifySubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={notifySubmitting}>
              {t('actions.confirm')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
