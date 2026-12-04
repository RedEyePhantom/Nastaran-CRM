import {useCallback, useEffect, useState} from 'react';
import {
  Dialog,
  ErrorState,
  LoadingSkeleton,
} from '../../components/ui';
import {apiFetch} from '../../lib/apiClient';
import {formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate} from '../../lib/jalali';
import type {
  AdminStudentHistory,
  AsyncVisualState,
} from '../../types/foundation';

export interface StudentProfileHistoryDialogProps {
  studentId: string | null;
  token: string;
  onClose: () => void;
  onUnauthorized: () => void;
}

export function StudentProfileHistoryDialog({
  studentId,
  token,
  onClose,
  onUnauthorized,
}: StudentProfileHistoryDialogProps) {
  const [history, setHistory] = useState<AdminStudentHistory | null>(null);
  const [state, setState] = useState<AsyncVisualState>('loading');

  const loadHistory = useCallback(async () => {
    if (!studentId) {
      return;
    }
    setState('loading');
    try {
      const data = await apiFetch<AdminStudentHistory>(
        `/api/admin/students/${studentId}/history`,
        {
          token,
          onUnauthorized,
        },
      );
      setHistory(data);
      setState('ready');
    } catch {
      setState('error');
    }
  }, [studentId, token, onUnauthorized]);

  useEffect(() => {
    if (studentId) {
      loadHistory();
    } else {
      setHistory(null);
    }
  }, [studentId, loadHistory]);

  return (
    <Dialog
      open={Boolean(studentId)}
      onClose={onClose}
      title={t('management.history.modalTitle')}
      size="lg"
    >
      {state === 'loading' ? (
        <LoadingSkeleton rows={5} />
      ) : state === 'error' || !history ? (
        <ErrorState onRetry={loadHistory} />
      ) : (
        <div className="space-y-6 text-sm">
          {/* Student Overview */}
          <div className="space-y-2 pb-4 border-b border-[var(--border-subtle)]">
            <h3 className="text-xs font-semibold text-[var(--text-muted)]">
              {t('management.history.identitySection')}
            </h3>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-base font-bold text-[var(--text-primary)]">
                {history.student.firstName} {history.student.lastName}
              </p>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                <bdi dir="ltr">{history.student.studentCode}</bdi> ·{' '}
                <bdi dir="ltr">{history.student.phone}</bdi>
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {t(`management.grades.${history.student.gradeLevelCode}`)} ·{' '}
              {t(`management.students.statuses.${history.student.enrollmentStatus}`)}{' '}
              ·{' '}
              {t('management.students.minutesPerDay', {
                minutes: formatPersianNumber(
                  history.student.dailyStudyGoalMinutes,
                ),
              })}
              {history.student.schoolName
                ? ` · ${history.student.schoolName}`
                : ''}
              {history.student.targetMajor
                ? ` · ${history.student.targetMajor}`
                : ''}
            </p>
          </div>

          {/* Academic Activity Counts */}
          <div className="space-y-2 pb-4 border-b border-[var(--border-subtle)]">
            <h3 className="text-xs font-semibold text-[var(--text-muted)]">
              {t('management.history.metricsSection')}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="rounded-xl bg-[var(--bg-surface-subtle)] p-3">
                <p className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                  {formatPersianNumber(history.metrics.studyPlansCount)}
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {t('management.history.plansCount')}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-surface-subtle)] p-3">
                <p className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                  {formatPersianNumber(history.metrics.studyLogsCount)}
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {t('management.history.logsCount')}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-surface-subtle)] p-3">
                <p className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                  {formatPersianNumber(history.metrics.examScoresCount)}
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {t('management.history.examsCount')}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-surface-subtle)] p-3">
                <p className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                  {formatPersianNumber(history.metrics.interactionsCount)}
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {t('management.history.interactionsCount')}
                </p>
              </div>
            </div>
          </div>

          {/* Linked Guardians */}
          {history.guardians.length > 0 && (
            <div className="space-y-2 pb-4 border-b border-[var(--border-subtle)]">
              <h3 className="text-xs font-semibold text-[var(--text-muted)]">
                {t('management.history.guardiansSection')}
              </h3>
              <div className="divide-y divide-[var(--border-subtle)]">
                {history.guardians.map((g) => (
                  <div
                    key={g.guardianId}
                    className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-[var(--text-primary)]">
                      {g.fullName} ·{' '}
                      {t(`management.students.relationships.${g.relationshipType}`)}
                      {g.occupation ? ` (${g.occupation})` : ''}
                    </span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      <bdi dir="ltr">{g.phone}</bdi> ·{' '}
                      {g.canViewFinance
                        ? t('management.history.financeAllowed')
                        : t('management.history.financeRestricted')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Counselor Assignment History */}
          <div className="space-y-2 pb-4 border-b border-[var(--border-subtle)]">
            <h3 className="text-xs font-semibold text-[var(--text-muted)]">
              {t('management.history.assignmentsSection')}
            </h3>
            {history.assignments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t('management.history.noAssignments')}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {history.assignments.map((a) => (
                  <div key={a.id} className="py-2.5 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {a.counselorName} ·{' '}
                        <span
                          className={
                            a.isActive
                              ? 'text-[var(--status-success)]'
                              : 'text-[var(--text-muted)]'
                          }
                        >
                          {a.isActive
                            ? t('management.dashboard.activeAssignmentTag')
                            : t('management.dashboard.closedAssignmentTag')}
                        </span>
                      </span>
                      <span className="text-[var(--text-muted)] tabular-nums">
                        {formatJalaliDate(a.assignedAt, 'short')}
                      </span>
                    </div>
                    <p className="text-[var(--text-muted)]">
                      {t('management.history.assignedBy', {
                        name: a.assignedByName,
                      })}
                      {a.unassignedAt
                        ? ` · ${t('management.history.endedAt', {
                            date: formatJalaliDate(a.unassignedAt, 'short'),
                          })}`
                        : ''}
                      {a.notes ? ` · ${a.notes}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Audit / Profile Change Timeline */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[var(--text-muted)]">
              {t('management.history.timelineSection')}
            </h3>
            {history.timeline.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t('management.history.noTimeline')}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {history.timeline.map((evt) => {
                  const actionLabel = t(`management.activity.actionsMap.${evt.action}`);
                  const resolvedAction =
                    actionLabel.startsWith('management.activity.actionsMap.')
                      ? evt.action
                      : actionLabel;
                  return (
                    <div
                      key={evt.id}
                      className="py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--text-primary)]">
                          {resolvedAction}
                        </span>
                        {evt.actorName && (
                          <span className="text-[var(--text-muted)] ms-2">
                            · {evt.actorName}
                          </span>
                        )}
                        {evt.details && (
                          <span className="text-[var(--text-muted)] ms-2">
                            · {evt.details}
                          </span>
                        )}
                      </div>
                      <span className="text-[var(--text-muted)] tabular-nums shrink-0">
                        {formatJalaliDate(evt.createdAt, 'short')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
