import {
  History,
  Pencil,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DataTable,
  Dialog,
  InlineAlert,
  Input,
  Select,
  useToast,
  type DataTableColumn,
} from '../../components/ui';
import {ApiRequestError, apiFetch} from '../../lib/apiClient';
import {formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate} from '../../lib/jalali';
import type {
  AccountStatus,
  AdminAssignmentItem,
  AdminCounselorItem,
  AdminStudentItem,
  AsyncVisualState,
  SpecialtyTrack,
} from '../../types/foundation';
import {StudentProfileHistoryDialog} from './StudentProfileHistoryDialog';

export interface CounselorsAndAssignmentsViewProps {
  token: string;
  onUnauthorized: () => void;
}

const SPECIALTY_TRACKS: SpecialtyTrack[] = [
  'math_physics',
  'experimental_science',
  'humanities',
  'general',
];

const ACCOUNT_STATUSES: AccountStatus[] = ['active', 'suspended', 'locked'];

export function CounselorsAndAssignmentsView({
  token,
  onUnauthorized,
}: CounselorsAndAssignmentsViewProps) {
  const {notify} = useToast();
  const [activeTab, setActiveTab] = useState<'directory' | 'assignments'>(
    'directory',
  );

  const [counselors, setCounselors] = useState<AdminCounselorItem[]>([]);
  const [students, setStudents] = useState<AdminStudentItem[]>([]);
  const [assignments, setAssignments] = useState<AdminAssignmentItem[]>([]);
  const [state, setState] = useState<AsyncVisualState>('loading');

  /* Directory Filters */
  const [trackFilter, setTrackFilter] = useState<string>('all');

  /* Assignment Filters */
  const [assignmentStateFilter, setAssignmentStateFilter] =
    useState<string>('all');
  const [counselorFilter, setCounselorFilter] = useState<string>('all');

  /* Add Counselor Modal */
  const [addOpen, setAddOpen] = useState(false);
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [cFirstName, setCFirstName] = useState('');
  const [cLastName, setCLastName] = useState('');
  const [cUsername, setCUsername] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cPassword, setCPassword] = useState('');
  const [cNationalId, setCNationalId] = useState('');
  const [cTrack, setCTrack] = useState<SpecialtyTrack>('experimental_science');
  const [cCapacity, setCCapacity] = useState('25');
  const [cBio, setCBio] = useState('');

  /* Edit Counselor Modal */
  const [editTarget, setEditTarget] = useState<AdminCounselorItem | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [eFirstName, setEFirstName] = useState('');
  const [eLastName, setELastName] = useState('');
  const [ePhone, setEPhone] = useState('');
  const [eNationalId, setENationalId] = useState('');
  const [eTrack, setETrack] = useState<SpecialtyTrack>('general');
  const [eCapacity, setECapacity] = useState('25');
  const [eBio, setEBio] = useState('');

  /* Assign / Reassign Modal */
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignStudentId, setAssignStudentId] = useState('');
  const [assignCounselorId, setAssignCounselorId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [assignSubmitting, setAssignSubmitting] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  /* Unassign Confirm */
  const [unassignTarget, setUnassignTarget] = useState<AdminStudentItem | null>(
    null,
  );

  /* Student History Modal */
  const [historyStudentId, setHistoryStudentId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setState('loading');
    try {
      const [counselorRes, studentRes, assignmentRes] = await Promise.all([
        apiFetch<{counselors: AdminCounselorItem[]}>('/api/admin/counselors', {
          token,
          onUnauthorized,
        }),
        apiFetch<{students: AdminStudentItem[]}>('/api/admin/students', {
          token,
          onUnauthorized,
        }),
        apiFetch<{assignments: AdminAssignmentItem[]}>(
          '/api/admin/assignments',
          {
            token,
            onUnauthorized,
          },
        ),
      ]);
      setCounselors(counselorRes.counselors);
      setStudents(studentRes.students);
      setAssignments(assignmentRes.assignments);
      setState('ready');
    } catch {
      setState('error');
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredCounselors = useMemo(() => {
    if (trackFilter === 'all') {
      return counselors;
    }
    return counselors.filter((c) => c.specialtyTrack === trackFilter);
  }, [counselors, trackFilter]);

  const activeCounselors = useMemo(
    () => counselors.filter((c) => c.status === 'active'),
    [counselors],
  );

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (assignmentStateFilter === 'assigned' && !s.counselorUserId) {
        return false;
      }
      if (assignmentStateFilter === 'unassigned' && s.counselorUserId) {
        return false;
      }
      if (
        counselorFilter !== 'all' &&
        s.counselorUserId !== counselorFilter
      ) {
        return false;
      }
      return true;
    });
  }, [students, assignmentStateFilter, counselorFilter]);

  const resetAddForm = () => {
    setAddError(null);
    setCFirstName('');
    setCLastName('');
    setCUsername('');
    setCPhone('');
    setCPassword('');
    setCNationalId('');
    setCTrack('experimental_science');
    setCCapacity('25');
    setCBio('');
  };

  const handleAddSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setAddError(null);

    if (!/^[a-zA-Z0-9._-]{4,64}$/.test(cUsername.trim())) {
      setAddError(t('management.students.errors.invalidUsername'));
      return;
    }
    if (!/^09\d{9}$/.test(cPhone.trim())) {
      setAddError(t('management.students.errors.invalidPhone'));
      return;
    }
    if (cPassword.length < 8) {
      setAddError(t('management.students.errors.passwordShort'));
      return;
    }
    const trimmedNid = cNationalId.trim();
    if (trimmedNid && !/^[0-9]{10}$/.test(trimmedNid)) {
      setAddError(t('management.counselors.errors.invalidNationalId'));
      return;
    }

    setAddSubmitting(true);
    try {
      await apiFetch('/api/admin/counselors', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          firstName: cFirstName.trim(),
          lastName: cLastName.trim(),
          username: cUsername.trim(),
          phone: cPhone.trim(),
          password: cPassword,
          nationalId: trimmedNid || null,
          specialtyTrack: cTrack,
          maxCapacity: Math.max(1, Number.parseInt(cCapacity, 10) || 25),
          bio: cBio.trim() || null,
        },
      });
      setAddOpen(false);
      resetAddForm();
      notify(t('management.counselors.createSuccess'), 'success');
      await loadAll();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.errorCode === 'USER_CONFLICT') {
          setAddError(t('management.students.errors.userConflict'));
        } else if (error.errorCode === 'NATIONAL_ID_CONFLICT') {
          setAddError(t('management.counselors.errors.nationalIdConflict'));
        } else {
          setAddError(t('states.errorDescription'));
        }
      } else {
        setAddError(t('states.errorDescription'));
      }
    } finally {
      setAddSubmitting(false);
    }
  };

  const openEditModal = (counselor: AdminCounselorItem) => {
    setEditTarget(counselor);
    setEditError(null);
    setEFirstName(counselor.firstName);
    setELastName(counselor.lastName);
    setEPhone(counselor.phone);
    setENationalId(counselor.nationalId ?? '');
    setETrack(counselor.specialtyTrack);
    setECapacity(String(counselor.maxCapacity));
    setEBio(counselor.bio ?? '');
  };

  const handleEditSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editTarget) {
      return;
    }
    setEditError(null);

    if (!/^09\d{9}$/.test(ePhone.trim())) {
      setEditError(t('management.students.errors.invalidPhone'));
      return;
    }
    const trimmedNid = eNationalId.trim();
    if (trimmedNid && !/^[0-9]{10}$/.test(trimmedNid)) {
      setEditError(t('management.counselors.errors.invalidNationalId'));
      return;
    }

    setEditSubmitting(true);
    try {
      await apiFetch(`/api/admin/counselors/${editTarget.userId}`, {
        method: 'PATCH',
        token,
        onUnauthorized,
        body: {
          firstName: eFirstName.trim(),
          lastName: eLastName.trim(),
          phone: ePhone.trim(),
          nationalId: trimmedNid || null,
          specialtyTrack: eTrack,
          maxCapacity: Math.max(1, Number.parseInt(eCapacity, 10) || 1),
          bio: eBio.trim() || null,
        },
      });
      setEditTarget(null);
      notify(t('management.counselors.updateSuccess'), 'success');
      await loadAll();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.errorCode === 'CAPACITY_BELOW_ACTIVE_CASELOAD') {
          setEditError(t('management.counselors.errors.capacityTooLow'));
        } else if (error.errorCode === 'NATIONAL_ID_CONFLICT') {
          setEditError(t('management.counselors.errors.nationalIdConflict'));
        } else if (error.errorCode === 'USER_CONFLICT') {
          setEditError(t('management.students.errors.userConflict'));
        } else {
          setEditError(t('states.errorDescription'));
        }
      } else {
        setEditError(t('states.errorDescription'));
      }
    } finally {
      setEditSubmitting(false);
    }
  };

  const openAssignModal = (student?: AdminStudentItem) => {
    setAssignError(null);
    setAssignStudentId(student?.id ?? students[0]?.id ?? '');
    setAssignCounselorId(
      student?.counselorUserId ?? activeCounselors[0]?.userId ?? '',
    );
    setAssignNotes('');
    setAssignOpen(true);
  };

  const handleAssignSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!assignStudentId || !assignCounselorId) {
      return;
    }
    setAssignError(null);
    setAssignSubmitting(true);
    try {
      await apiFetch('/api/admin/assignments', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          studentId: assignStudentId,
          counselorUserId: assignCounselorId,
          notes: assignNotes.trim() || null,
        },
      });
      setAssignOpen(false);
      notify(t('management.counselors.assignments.assignSuccess'), 'success');
      await loadAll();
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.errorCode === 'COUNSELOR_AT_CAPACITY'
      ) {
        setAssignError(t('management.counselors.errors.counselorAtCapacity'));
      } else {
        setAssignError(t('states.errorDescription'));
      }
    } finally {
      setAssignSubmitting(false);
    }
  };

  const handleUnassignConfirm = async () => {
    const target = unassignTarget;
    setUnassignTarget(null);
    if (!target) {
      return;
    }
    try {
      await apiFetch(`/api/admin/assignments/${target.id}/unassign`, {
        method: 'POST',
        token,
        onUnauthorized,
        body: {},
      });
      notify(t('management.counselors.assignments.unassignSuccess'), 'success');
      await loadAll();
    } catch {
      notify(t('states.errorDescription'), 'error');
    }
  };

  const counselorColumns: DataTableColumn<AdminCounselorItem>[] = [
    {
      key: 'name',
      header: t('management.counselors.columns.name'),
      sortValue: (r) => `${r.firstName} ${r.lastName}`,
      render: (r) => (
        <div>
          <p className="font-semibold text-[var(--text-primary)]">
            {r.firstName} {r.lastName}
          </p>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            <bdi dir="ltr">{r.username}</bdi> · <bdi dir="ltr">{r.phone}</bdi>
          </p>
        </div>
      ),
    },
    {
      key: 'specialty',
      header: t('management.counselors.columns.specialty'),
      render: (r) => t(`management.counselors.tracks.${r.specialtyTrack}`),
    },
    {
      key: 'nationalId',
      header: t('management.counselors.columns.nationalId'),
      numeric: true,
      render: (r) =>
        r.nationalId ? <bdi dir="ltr">{r.nationalId}</bdi> : '—',
    },
    {
      key: 'caseload',
      header: t('management.counselors.columns.caseload'),
      numeric: true,
      sortValue: (r) => r.activeStudentCount,
      render: (r) => {
        const ratio =
          r.maxCapacity > 0
            ? Math.min(100, Math.round((r.activeStudentCount / r.maxCapacity) * 100))
            : 0;
        const nearFull = r.activeStudentCount >= r.maxCapacity;
        return (
          <div className="min-w-36 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span
                className={
                  nearFull
                    ? 'font-semibold text-[var(--status-warning)]'
                    : 'font-medium text-[var(--text-primary)]'
                }
              >
                {t('management.counselors.assignments.capacityTag', {
                  active: formatPersianNumber(r.activeStudentCount),
                  max: formatPersianNumber(r.maxCapacity),
                })}
              </span>
              <span className="text-[var(--text-muted)]">
                {t('management.dashboard.percent', {
                  value: formatPersianNumber(ratio),
                })}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
              <div
                className={
                  nearFull
                    ? 'h-full rounded-full bg-[var(--status-warning)]'
                    : 'h-full rounded-full bg-[var(--accent-secondary)]'
                }
                style={{width: `${ratio}%`}}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: t('management.counselors.columns.status'),
      render: (r) => (
        <span
          className={
            r.status === 'active'
              ? 'text-[var(--status-success)] font-medium'
              : r.status === 'suspended'
                ? 'text-[var(--status-danger)] font-medium'
                : 'text-[var(--status-warning)] font-medium'
          }
        >
          {t(`workspace.accounts.statuses.${r.status}`)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('management.counselors.columns.actions'),
      align: 'end',
      render: (r) => (
        <Button
          variant="secondary"
          size="sm"
          icon={<Pencil className="h-3.5 w-3.5" />}
          onClick={() => openEditModal(r)}
        >
          {t('management.counselors.editButton')}
        </Button>
      ),
    },
  ];

  const matrixColumns: DataTableColumn<AdminStudentItem>[] = [
    {
      key: 'student',
      header: t('management.counselors.assignments.columns.student'),
      sortValue: (r) => `${r.firstName} ${r.lastName}`,
      render: (r) => (
        <div>
          <p className="font-semibold text-[var(--text-primary)]">
            {r.firstName} {r.lastName}
          </p>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            <bdi dir="ltr">{r.studentCode}</bdi> ·{' '}
            {t(`management.students.statuses.${r.enrollmentStatus}`)}
          </p>
        </div>
      ),
    },
    {
      key: 'grade',
      header: t('management.counselors.assignments.columns.grade'),
      render: (r) => t(`management.grades.${r.gradeLevelCode}`),
    },
    {
      key: 'counselor',
      header: t('management.counselors.assignments.columns.currentCounselor'),
      render: (r) =>
        r.counselorName ? (
          <span className="font-medium text-[var(--text-primary)]">
            {r.counselorName}
          </span>
        ) : (
          <span className="text-xs font-medium text-[var(--status-warning)]">
            {t('management.students.unassignedLabel')}
          </span>
        ),
    },
    {
      key: 'actions',
      header: t('management.students.columns.actions'),
      align: 'end',
      render: (r) => (
        <div className="inline-flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            icon={<History className="h-3.5 w-3.5" />}
            onClick={() => setHistoryStudentId(r.id)}
          >
            {t('management.students.historyButton')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<UserCheck className="h-3.5 w-3.5" />}
            onClick={() => openAssignModal(r)}
          >
            {t('management.counselors.assignButton')}
          </Button>
          {r.counselorUserId && (
            <Button
              variant="danger"
              size="sm"
              icon={<UserMinus className="h-3.5 w-3.5" />}
              onClick={() => setUnassignTarget(r)}
            >
              {t('management.counselors.unassignButton')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const historyColumns: DataTableColumn<AdminAssignmentItem>[] = [
    {
      key: 'student',
      header: t('management.counselors.assignments.columns.student'),
      render: (r) => (
        <div>
          <p className="font-medium text-[var(--text-primary)]">
            {r.studentName}
          </p>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            <bdi dir="ltr">{r.studentCode}</bdi>
          </p>
        </div>
      ),
    },
    {
      key: 'counselor',
      header: t('management.counselors.assignments.columns.currentCounselor'),
      render: (r) => r.counselorName,
    },
    {
      key: 'assignedBy',
      header: t('management.counselors.assignments.columns.assignedBy'),
      render: (r) => r.assignedByName,
    },
    {
      key: 'assignedAt',
      header: t('management.counselors.assignments.columns.assignedAt'),
      numeric: true,
      render: (r) => formatJalaliDate(r.assignedAt, 'short'),
    },
    {
      key: 'state',
      header: t('management.counselors.assignments.columns.state'),
      render: (r) => (
        <span
          className={
            r.isActive
              ? 'text-[var(--status-success)] font-medium'
              : 'text-[var(--text-muted)]'
          }
        >
          {r.isActive
            ? t('management.dashboard.activeAssignmentTag')
            : r.unassignedAt
              ? t('management.history.endedAt', {
                  date: formatJalaliDate(r.unassignedAt, 'short'),
                })
              : t('management.dashboard.closedAssignmentTag')}
        </span>
      ),
    },
    {
      key: 'notes',
      header: t('management.counselors.assignments.columns.notes'),
      render: (r) => (
        <span className="text-xs text-[var(--text-secondary)]">
          {r.notes ?? '—'}
        </span>
      ),
    },
  ];

  const counselorDirectoryState: AsyncVisualState =
    state !== 'ready'
      ? state
      : counselors.length === 0
        ? 'empty'
        : 'ready';

  const assignmentStudentsState: AsyncVisualState =
    state !== 'ready'
      ? state
      : students.length === 0
        ? 'empty'
        : 'ready';

  const assignmentHistoryState: AsyncVisualState =
    state !== 'ready'
      ? state
      : assignments.length === 0
        ? 'empty'
        : 'ready';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {t('management.counselors.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {t('management.counselors.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'assignments' && students.length > 0 && (
            <Button
              variant="secondary"
              icon={<UserCheck className="h-4 w-4" />}
              onClick={() => openAssignModal()}
            >
              {t('management.counselors.assignButton')}
            </Button>
          )}
          <Button
            variant="primary"
            icon={<UserPlus className="h-4 w-4" />}
            onClick={() => {
              resetAddForm();
              setAddOpen(true);
            }}
          >
            {t('management.counselors.addButton')}
          </Button>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-subtle)]">
        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className={[
            'px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer',
            activeTab === 'directory'
              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
          ].join(' ')}
        >
          {t('management.counselors.tabDirectory')}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('assignments')}
          className={[
            'px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer',
            activeTab === 'assignments'
              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
          ].join(' ')}
        >
          {t('management.counselors.tabAssignments')}
        </button>
      </div>

      {activeTab === 'directory' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <div className="w-full sm:w-64">
              <Select
                aria-label={t('management.counselors.specialtyLabel')}
                value={trackFilter}
                onChange={(e) => setTrackFilter(e.target.value)}
                options={[
                  {value: 'all', label: t('management.counselors.trackAll')},
                  ...SPECIALTY_TRACKS.map((track) => ({
                    value: track,
                    label: t(`management.counselors.tracks.${track}`),
                  })),
                ]}
              />
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{t('management.counselors.tabDirectory')}</CardTitle>
            </CardHeader>
            <DataTable
              rows={filteredCounselors}
              columns={counselorColumns}
              getRowKey={(row) => row.userId}
              filterOptions={[
                {value: 'all', label: t('management.staff.statusFilterAll')},
                ...ACCOUNT_STATUSES.map((status) => ({
                  value: status,
                  label: t(`workspace.accounts.statuses.${status}`),
                })),
              ]}
              filterPredicate={(row, activeFilter) =>
                row.status === activeFilter
              }
              searchableText={(row) =>
                `${row.firstName} ${row.lastName} ${row.username} ${row.phone} ${row.nationalId ?? ''}`
              }
              state={counselorDirectoryState}
              onRetry={loadAll}
              onEmptyAction={() => {
                resetAddForm();
                setAddOpen(true);
              }}
              emptyActionLabel={t('management.counselors.addButton')}
            />
          </Card>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-subtle)]">
              {[
                {
                  value: 'all',
                  label: t('management.counselors.assignments.filterAll'),
                },
                {
                  value: 'unassigned',
                  label: t('management.counselors.assignments.filterUnassigned'),
                },
                {
                  value: 'assigned',
                  label: t('management.counselors.assignments.filterAssigned'),
                },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAssignmentStateFilter(opt.value)}
                  className={[
                    'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    assignmentStateFilter === opt.value
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="w-full sm:w-64">
              <Select
                aria-label={t(
                  'management.counselors.assignments.counselorFilterAll',
                )}
                value={counselorFilter}
                onChange={(e) => setCounselorFilter(e.target.value)}
                options={[
                  {
                    value: 'all',
                    label: t(
                      'management.counselors.assignments.counselorFilterAll',
                    ),
                  },
                  ...counselors.map((c) => ({
                    value: c.userId,
                    label: `${c.firstName} ${c.lastName}`,
                  })),
                ]}
              />
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>
                {t('management.counselors.assignments.activeTableTitle')}
              </CardTitle>
            </CardHeader>
            <DataTable
              rows={filteredStudents}
              columns={matrixColumns}
              getRowKey={(row) => row.id}
              searchableText={(row) =>
                `${row.firstName} ${row.lastName} ${row.studentCode} ${row.counselorName ?? ''}`
              }
              state={assignmentStudentsState}
              onRetry={loadAll}
            />
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                {t('management.counselors.assignments.historyTableTitle')}
              </CardTitle>
            </CardHeader>
            <DataTable
              rows={assignments}
              columns={historyColumns}
              getRowKey={(row) => row.id}
              searchableText={(row) =>
                `${row.studentName} ${row.studentCode} ${row.counselorName} ${row.notes ?? ''}`
              }
              state={assignmentHistoryState}
              onRetry={loadAll}
            />
          </Card>
        </div>
      )}

      {/* Add Counselor Modal */}
      <Dialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t('management.counselors.addModalTitle')}
      >
        <form onSubmit={handleAddSubmit} className="space-y-4">
          {addError && <InlineAlert tone="error" title={addError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('workspace.accounts.firstNameLabel')}
              value={cFirstName}
              onChange={(e) => setCFirstName(e.target.value)}
              required
            />
            <Input
              label={t('workspace.accounts.lastNameLabel')}
              value={cLastName}
              onChange={(e) => setCLastName(e.target.value)}
              required
            />
            <Input
              label={t('workspace.accounts.usernameLabel')}
              value={cUsername}
              onChange={(e) => setCUsername(e.target.value)}
              dir="ltr"
              required
            />
            <Input
              label={t('workspace.accounts.phoneLabel')}
              value={cPhone}
              onChange={(e) => setCPhone(e.target.value)}
              dir="ltr"
              placeholder="09123456789"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('workspace.accounts.passwordLabel')}
              type="password"
              enablePasswordToggle
              value={cPassword}
              onChange={(e) => setCPassword(e.target.value)}
              required
            />
            <Input
              label={t('management.counselors.nationalIdLabel')}
              value={cNationalId}
              onChange={(e) => setCNationalId(e.target.value)}
              dir="ltr"
              placeholder="0012345678"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('management.counselors.specialtyLabel')}
              value={cTrack}
              onChange={(e) => setCTrack(e.target.value as SpecialtyTrack)}
              options={SPECIALTY_TRACKS.map((track) => ({
                value: track,
                label: t(`management.counselors.tracks.${track}`),
              }))}
            />
            <Input
              label={t('management.counselors.maxCapacityLabel')}
              type="number"
              min={1}
              max={200}
              value={cCapacity}
              onChange={(e) => setCCapacity(e.target.value)}
              dir="ltr"
              required
            />
          </div>
          <Input
            label={t('management.counselors.bioLabel')}
            value={cBio}
            onChange={(e) => setCBio(e.target.value)}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setAddOpen(false)}
              disabled={addSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={addSubmitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Counselor Modal */}
      <Dialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={t('management.counselors.editModalTitle')}
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && <InlineAlert tone="error" title={editError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('workspace.accounts.firstNameLabel')}
              value={eFirstName}
              onChange={(e) => setEFirstName(e.target.value)}
              required
            />
            <Input
              label={t('workspace.accounts.lastNameLabel')}
              value={eLastName}
              onChange={(e) => setELastName(e.target.value)}
              required
            />
            <Input
              label={t('workspace.accounts.phoneLabel')}
              value={ePhone}
              onChange={(e) => setEPhone(e.target.value)}
              dir="ltr"
              required
            />
            <Input
              label={t('management.counselors.nationalIdLabel')}
              value={eNationalId}
              onChange={(e) => setENationalId(e.target.value)}
              dir="ltr"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('management.counselors.specialtyLabel')}
              value={eTrack}
              onChange={(e) => setETrack(e.target.value as SpecialtyTrack)}
              options={SPECIALTY_TRACKS.map((track) => ({
                value: track,
                label: t(`management.counselors.tracks.${track}`),
              }))}
            />
            <Input
              label={t('management.counselors.maxCapacityLabel')}
              type="number"
              min={1}
              max={200}
              value={eCapacity}
              onChange={(e) => setECapacity(e.target.value)}
              dir="ltr"
              required
            />
          </div>
          <Input
            label={t('management.counselors.bioLabel')}
            value={eBio}
            onChange={(e) => setEBio(e.target.value)}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setEditTarget(null)}
              disabled={editSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={editSubmitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Assign / Reassign Counselor Modal */}
      <Dialog
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title={t('management.counselors.assignments.modalTitle')}
        size="sm"
      >
        <form onSubmit={handleAssignSubmit} className="space-y-4">
          {assignError && <InlineAlert tone="error" title={assignError} />}
          <Select
            label={t('management.counselors.assignments.selectStudentLabel')}
            value={assignStudentId}
            onChange={(e) => setAssignStudentId(e.target.value)}
            options={students.map((s) => ({
              value: s.id,
              label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
            }))}
          />
          <Select
            label={t('management.counselors.assignments.selectCounselorLabel')}
            value={assignCounselorId}
            onChange={(e) => setAssignCounselorId(e.target.value)}
            options={activeCounselors.map((c) => ({
              value: c.userId,
              label: `${c.firstName} ${c.lastName} — ${formatPersianNumber(c.activeStudentCount)}/${formatPersianNumber(c.maxCapacity)}`,
            }))}
          />
          <Input
            label={t('management.counselors.assignments.notesLabel')}
            value={assignNotes}
            onChange={(e) => setAssignNotes(e.target.value)}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setAssignOpen(false)}
              disabled={assignSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={assignSubmitting}
              disabled={!assignStudentId || !assignCounselorId}
            >
              {t('management.counselors.assignments.assignSubmit')}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(unassignTarget)}
        onClose={() => setUnassignTarget(null)}
        onConfirm={handleUnassignConfirm}
        title={t('management.counselors.assignments.unassignConfirmTitle')}
        description={t(
          'management.counselors.assignments.unassignConfirmDescription',
        )}
        confirmLabel={t('management.counselors.unassignButton')}
      />

      <StudentProfileHistoryDialog
        studentId={historyStudentId}
        token={token}
        onClose={() => setHistoryStudentId(null)}
        onUnauthorized={onUnauthorized}
      />
    </div>
  );
}
