import {Eye, RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  DataTable,
  Dialog,
  type DataTableColumn,
} from '../../components/ui';
import {apiFetch} from '../../lib/apiClient';
import {t} from '../../lib/i18n';
import {formatJalaliDate} from '../../lib/jalali';
import type {AdminActivityEvent, AsyncVisualState} from '../../types/foundation';

export interface AuditLogsViewProps {
  token: string;
  onUnauthorized: () => void;
}

type ActivityCategory = 'all' | 'auth' | 'user' | 'student' | 'counselor';

const CATEGORIES: Array<{value: ActivityCategory; labelKey: string}> = [
  {value: 'all', labelKey: 'management.activity.categoryAll'},
  {value: 'auth', labelKey: 'management.activity.categoryAuth'},
  {value: 'user', labelKey: 'management.activity.categoryUser'},
  {value: 'student', labelKey: 'management.activity.categoryStudent'},
  {value: 'counselor', labelKey: 'management.activity.categoryCounselor'},
];

function resolveActionLabel(action: string): string {
  const translated = t(`management.activity.actionsMap.${action}`);
  return translated.startsWith('management.activity.actionsMap.')
    ? action
    : translated;
}

export function AuditLogsView({token, onUnauthorized}: AuditLogsViewProps) {
  const [events, setEvents] = useState<AdminActivityEvent[]>([]);
  const [category, setCategory] = useState<ActivityCategory>('all');
  const [state, setState] = useState<AsyncVisualState>('loading');
  const [inspectedEvent, setInspectedEvent] =
    useState<AdminActivityEvent | null>(null);

  const loadLogs = useCallback(async () => {
    setState('loading');
    try {
      const data = await apiFetch<{events: AdminActivityEvent[]}>(
        `/api/admin/activity?category=${encodeURIComponent(category)}&limit=150`,
        {
          token,
          onUnauthorized,
        },
      );
      setEvents(data.events);
      setState(data.events.length === 0 ? 'empty' : 'ready');
    } catch {
      setState('error');
    }
  }, [token, category, onUnauthorized]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const columns: DataTableColumn<AdminActivityEvent>[] = [
    {
      key: 'createdAt',
      header: t('workspace.audit.columns.time'),
      numeric: true,
      render: (row) => formatJalaliDate(row.createdAt, 'short'),
    },
    {
      key: 'action',
      header: t('workspace.audit.columns.action'),
      render: (row) => (
        <div>
          <p className="font-medium text-[var(--text-primary)]">
            {resolveActionLabel(row.action)}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            <bdi dir="ltr">{row.action}</bdi>
          </p>
        </div>
      ),
    },
    {
      key: 'actor',
      header: t('management.activity.actorColumn'),
      render: (row) => (
        <span>
          {row.actorName ?? t('management.activity.systemActor')}
          {row.actorRole && (
            <span className="text-xs text-[var(--text-muted)] ms-1.5">
              · {t(`navigation.roles.${row.actorRole}`)}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'targetEntity',
      header: t('workspace.audit.columns.entity'),
      render: (row) => <bdi dir="ltr">{row.targetEntity}</bdi>,
    },
    {
      key: 'source',
      header: t('management.activity.sourceColumn'),
      render: (row) =>
        row.source === 'postgres'
          ? t('management.activity.sourcePostgres')
          : t('management.activity.sourceAuth'),
    },
    {
      key: 'correlationId',
      header: t('workspace.audit.columns.correlation'),
      numeric: true,
      render: (row) => (
        <bdi dir="ltr" className="text-xs text-[var(--text-muted)]">
          {row.correlationId.slice(0, 8)}
        </bdi>
      ),
    },
    {
      key: 'details',
      header: '',
      align: 'end',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          icon={<Eye className="h-3.5 w-3.5" />}
          onClick={() => setInspectedEvent(row)}
        >
          {t('actions.viewDetails')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {t('management.activity.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {t('management.activity.subtitle')}
          </p>
        </div>

        <Button
          variant="secondary"
          icon={<RefreshCw className="h-4 w-4" />}
          onClick={loadLogs}
        >
          {t('workspace.audit.refresh')}
        </Button>
      </div>

      {/* Category Filter */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-subtle)]">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.value}
            type="button"
            onClick={() => setCategory(cat.value)}
            className={[
              'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              category === cat.value
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
            ].join(' ')}
          >
            {t(cat.labelKey)}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('navigation.nav.settings')}</CardTitle>
        </CardHeader>
        <DataTable
          rows={events}
          columns={columns}
          getRowKey={(row) => row.id}
          searchableText={(row) =>
            `${resolveActionLabel(row.action)} ${row.action} ${row.targetEntity} ${row.actorName ?? ''} ${row.correlationId}`
          }
          state={state}
          onRetry={loadLogs}
        />
      </Card>

      <Dialog
        open={Boolean(inspectedEvent)}
        onClose={() => setInspectedEvent(null)}
        title={t('management.activity.detailsModalTitle')}
      >
        {inspectedEvent && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('workspace.audit.columns.action')}
                </p>
                <p className="font-semibold text-[var(--text-primary)]">
                  {resolveActionLabel(inspectedEvent.action)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('management.activity.actorColumn')}
                </p>
                <p className="font-medium text-[var(--text-primary)]">
                  {inspectedEvent.actorName ??
                    t('management.activity.systemActor')}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('workspace.audit.columns.time')}
                </p>
                <p className="tabular-nums text-[var(--text-primary)]">
                  {formatJalaliDate(inspectedEvent.createdAt, 'long')}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('management.activity.correlationLabel')}
                </p>
                <p className="text-xs text-[var(--text-primary)] tabular-nums">
                  <bdi dir="ltr">{inspectedEvent.correlationId}</bdi>
                </p>
              </div>
            </div>

            <div className="space-y-1.5 pt-3 border-t border-[var(--border-subtle)]">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t('management.activity.metadataLabel')}
              </p>
              <pre
                dir="ltr"
                className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-primary)] overflow-x-auto tabular-nums"
              >
                {JSON.stringify(inspectedEvent.metadata, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
