import {
  ArrowUpLeft,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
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
  LoadingSkeleton,
} from '../../components/ui';
import {apiFetch} from '../../lib/apiClient';
import {formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate} from '../../lib/jalali';
import type {
  AdminDashboardData,
  AsyncVisualState,
  AuthenticatedUser,
  WorkspaceSectionId,
} from '../../types/foundation';

export interface ManagementDashboardViewProps {
  token: string;
  currentUser: AuthenticatedUser;
  onNavigate: (section: WorkspaceSectionId) => void;
  onUnauthorized: () => void;
}

export function ManagementDashboardView({
  token,
  currentUser,
  onNavigate,
  onUnauthorized,
}: ManagementDashboardViewProps) {
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [state, setState] = useState<AsyncVisualState>('loading');

  const loadDashboard = useCallback(async () => {
    setState('loading');
    try {
      const response = await apiFetch<AdminDashboardData>(
        '/api/admin/dashboard',
        {
          token,
          onUnauthorized,
        },
      );
      setData(response);
      setState('ready');
    } catch {
      setState('error');
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (state === 'loading' && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Card padding="md">
            <LoadingSkeleton rows={2} />
          </Card>
          <Card padding="md">
            <LoadingSkeleton rows={2} />
          </Card>
          <Card padding="md">
            <LoadingSkeleton rows={2} />
          </Card>
          <Card padding="md">
            <LoadingSkeleton rows={2} />
          </Card>
        </div>
        <Card padding="md">
          <LoadingSkeleton rows={5} />
        </Card>
      </div>
    );
  }

  if (state === 'error' || !data) {
    return <ErrorState onRetry={loadDashboard} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {t('management.dashboard.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {t('management.dashboard.subtitle')}
          </p>
        </div>

        <Button
          variant="secondary"
          icon={<RefreshCw className="h-4 w-4" />}
          onClick={loadDashboard}
          loading={state === 'loading'}
        >
          {t('workspace.audit.refresh')}
        </Button>
      </div>

      {/* Primary KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card padding="md">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            {t('management.dashboard.kpiStudentsTitle')}
          </p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {formatPersianNumber(data.students.active)}
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
            {t('management.dashboard.kpiStudentsMeta', {
              total: formatPersianNumber(data.students.total),
            })}
          </p>
        </Card>

        <Card padding="md">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            {t('management.dashboard.kpiUnassignedTitle')}
          </p>
          <p
            className={[
              'mt-2 text-2xl font-bold tabular-nums',
              data.students.unassigned > 0
                ? 'text-[var(--status-warning)]'
                : 'text-[var(--status-success)]',
            ].join(' ')}
          >
            {formatPersianNumber(data.students.unassigned)}
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            {t('management.dashboard.kpiUnassignedMeta')}
          </p>
        </Card>

        <Card padding="md">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            {t('management.dashboard.kpiCounselorsTitle')}
          </p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {formatPersianNumber(data.counselors.active)}
            <span className="text-sm font-normal text-[var(--text-muted)] ms-2">
              (
              {t('management.dashboard.percent', {
                value: formatPersianNumber(data.counselors.utilizationPercent),
              })}
              )
            </span>
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
            {t('management.dashboard.kpiCounselorsMeta', {
              assigned: formatPersianNumber(data.counselors.assignedCount),
              capacity: formatPersianNumber(data.counselors.totalCapacity),
            })}
          </p>
        </Card>

        <Card padding="md">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            {t('management.dashboard.kpiStaffTitle')}
          </p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {formatPersianNumber(data.staff.active)}
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
            {t('management.dashboard.kpiStaffMeta', {
              suspended: formatPersianNumber(data.staff.suspended),
              locked: formatPersianNumber(data.staff.locked),
            })}
          </p>
        </Card>
      </div>

      {/* Main Executive Grid: Counselor Capacity & Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>{t('management.dashboard.workloadTitle')}</CardTitle>
              <CardDescription>
                {t('management.dashboard.workloadSubtitle')}
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigate('counselors')}
            >
              {t('management.dashboard.quickCounselors')}
            </Button>
          </CardHeader>
          <CardContent>
            {data.counselors.items.length === 0 ? (
              <EmptyState
                description={t('management.dashboard.workloadEmpty')}
                actionLabel={t('management.counselors.addButton')}
                onAction={() => onNavigate('counselors')}
              />
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {data.counselors.items.slice(0, 6).map((item) => {
                  const pct =
                    item.maxCapacity > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (item.activeCount / item.maxCapacity) * 100,
                          ),
                        )
                      : 0;
                  return (
                    <div key={item.userId} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex items-center justify-between gap-4 text-sm">
                        <div className="min-w-0">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {item.fullName}
                          </span>
                          <span className="text-xs text-[var(--text-muted)] ms-2">
                            · {t(`management.counselors.tracks.${item.specialtyTrack}`)}
                          </span>
                        </div>
                        <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums shrink-0">
                          {t('management.counselors.assignments.capacityTag', {
                            active: formatPersianNumber(item.activeCount),
                            max: formatPersianNumber(item.maxCapacity),
                          })}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-200 bg-[var(--accent-secondary)]"
                          style={{width: `${pct}%`}}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('management.dashboard.quickActionsTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--bg-surface-subtle)] hover:bg-[var(--accent-soft)] text-sm font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <UserPlus className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
                <span>{t('management.dashboard.quickStudents')}</span>
              </span>
              <ArrowUpLeft className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('counselors')}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--bg-surface-subtle)] hover:bg-[var(--accent-soft)] text-sm font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <UserCheck className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
                <span>{t('management.dashboard.quickCounselors')}</span>
              </span>
              <ArrowUpLeft className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('staff')}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--bg-surface-subtle)] hover:bg-[var(--accent-soft)] text-sm font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Users className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
                <span>{t('management.dashboard.quickStaff')}</span>
              </span>
              <ArrowUpLeft className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            </button>

            {currentUser.role === 'admin' && (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--bg-surface-subtle)] hover:bg-[var(--accent-soft)] text-sm font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
                  <span>{t('management.dashboard.quickActivity')}</span>
                </span>
                <ArrowUpLeft className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              </button>
            )}

            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t('management.dashboard.enrollmentBreakdownTitle')}
              </p>
              <div className="grid grid-cols-2 gap-y-2 text-xs text-[var(--text-secondary)] tabular-nums">
                <span>
                  {t('management.students.statuses.active')}:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatPersianNumber(data.students.active)}
                  </strong>
                </span>
                <span>
                  {t('management.students.statuses.paused')}:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatPersianNumber(data.students.paused)}
                  </strong>
                </span>
                <span>
                  {t('management.students.statuses.graduated')}:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatPersianNumber(data.students.graduated)}
                  </strong>
                </span>
                <span>
                  {t('management.students.statuses.withdrawn')}:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatPersianNumber(data.students.withdrawn)}
                  </strong>
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row: Recent Assignments & Admin Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('management.dashboard.recentAssignmentsTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            {data.recentAssignments.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                {t('management.dashboard.recentAssignmentsEmpty')}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {data.recentAssignments.map((row) => (
                  <div
                    key={row.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--text-primary)] truncate">
                        {row.studentName}
                        <span className="text-xs text-[var(--text-muted)] ms-2 tabular-nums">
                          (<bdi dir="ltr">{row.studentCode}</bdi>)
                        </span>
                      </p>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">
                        {row.counselorName} ·{' '}
                        {row.isActive
                          ? t('management.dashboard.activeAssignmentTag')
                          : t('management.dashboard.closedAssignmentTag')}
                      </p>
                    </div>
                    <span className="text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                      {formatJalaliDate(row.assignedAt, 'short')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {currentUser.role === 'admin' && (
          <Card>
            <CardHeader>
              <CardTitle>{t('management.dashboard.recentActivityTitle')}</CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onNavigate('settings')}
              >
                {t('actions.viewDetails')}
              </Button>
            </CardHeader>
            <CardContent>
              {data.recentActivity.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">
                  {t('management.dashboard.recentActivityEmpty')}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.recentActivity.slice(0, 6).map((evt) => {
                    const actionLabel = t(`management.activity.actionsMap.${evt.action}`);
                    const resolvedAction =
                      actionLabel.startsWith('management.activity.actionsMap.')
                        ? evt.action
                        : actionLabel;
                    return (
                      <div
                        key={evt.id}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--text-primary)] truncate">
                            {resolvedAction}
                          </p>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                            {evt.actorName ?? t('management.activity.systemActor')} ·{' '}
                            <bdi dir="ltr">{evt.targetEntity}</bdi>
                          </p>
                        </div>
                        <span className="text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                          {formatJalaliDate(evt.createdAt, 'short')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
