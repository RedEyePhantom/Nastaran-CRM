import {History, Pencil, UserCheck, UserPlus} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  Checkbox,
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
import type {
  AdminCatalogs,
  AdminCounselorItem,
  AdminStudentItem,
  AsyncVisualState,
  EnrollmentStatus,
  RelationshipType,
} from '../../types/foundation';
import {StudentProfileHistoryDialog} from './StudentProfileHistoryDialog';

export interface StudentsManagementViewProps {
  token: string;
  onUnauthorized: () => void;
}

const ENROLLMENT_STATUSES: EnrollmentStatus[] = [
  'active',
  'paused',
  'graduated',
  'withdrawn',
];

export function StudentsManagementView({
  token,
  onUnauthorized,
}: StudentsManagementViewProps) {
  const {notify} = useToast();

  const [students, setStudents] = useState<AdminStudentItem[]>([]);
  const [counselors, setCounselors] = useState<AdminCounselorItem[]>([]);
  const [catalogs, setCatalogs] = useState<AdminCatalogs>({
    academicYears: [],
    gradeLevels: [],
  });
  const [listState, setListState] = useState<AsyncVisualState>('loading');

  const [assignmentFilter, setAssignmentFilter] = useState<string>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');

  /* Enroll Modal State */
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrollSubmitting, setEnrollSubmitting] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [academicYearId, setAcademicYearId] = useState('');
  const [gradeLevelId, setGradeLevelId] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [targetMajor, setTargetMajor] = useState('');
  const [dailyGoal, setDailyGoal] = useState('360');
  const [initialCounselorId, setInitialCounselorId] = useState('');

  const [includeGuardian, setIncludeGuardian] = useState(false);
  const [gFirstName, setGFirstName] = useState('');
  const [gLastName, setGLastName] = useState('');
  const [gUsername, setGUsername] = useState('');
  const [gPhone, setGPhone] = useState('');
  const [gPassword, setGPassword] = useState('');
  const [gRelationship, setGRelationship] =
    useState<RelationshipType>('mother');
  const [gOccupation, setGOccupation] = useState('');
  const [gCanViewFinance, setGCanViewFinance] = useState(true);

  /* Edit Modal State */
  const [editTarget, setEditTarget] = useState<AdminStudentItem | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editGradeId, setEditGradeId] = useState('');
  const [editSchool, setEditSchool] = useState('');
  const [editTargetMajor, setEditTargetMajor] = useState('');
  const [editStatus, setEditStatus] = useState<EnrollmentStatus>('active');
  const [editDailyGoal, setEditDailyGoal] = useState('360');

  /* Quick Assign Counselor Modal State */
  const [assignTarget, setAssignTarget] = useState<AdminStudentItem | null>(
    null,
  );
  const [assignCounselorId, setAssignCounselorId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [assignSubmitting, setAssignSubmitting] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  /* History Modal State */
  const [historyStudentId, setHistoryStudentId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setListState('loading');
    try {
      const [studentsRes, catalogsRes, counselorsRes] = await Promise.all([
        apiFetch<{students: AdminStudentItem[]}>('/api/admin/students', {
          token,
          onUnauthorized,
        }),
        apiFetch<AdminCatalogs>('/api/admin/catalogs', {
          token,
          onUnauthorized,
        }),
        apiFetch<{counselors: AdminCounselorItem[]}>('/api/admin/counselors', {
          token,
          onUnauthorized,
        }),
      ]);

      setStudents(studentsRes.students);
      setCatalogs(catalogsRes);
      setCounselors(counselorsRes.counselors);

      const defaultYear =
        catalogsRes.academicYears.find((y) => y.isActive)?.id ??
        catalogsRes.academicYears[0]?.id ??
        '';
      const defaultGrade = catalogsRes.gradeLevels[0]?.id ?? '';
      setAcademicYearId((prev) => prev || defaultYear);
      setGradeLevelId((prev) => prev || defaultGrade);

      setListState(studentsRes.students.length === 0 ? 'empty' : 'ready');
    } catch {
      setListState('error');
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (assignmentFilter === 'assigned' && !s.counselorUserId) {
        return false;
      }
      if (assignmentFilter === 'unassigned' && s.counselorUserId) {
        return false;
      }
      if (gradeFilter !== 'all' && s.gradeLevelId !== gradeFilter) {
        return false;
      }
      return true;
    });
  }, [students, assignmentFilter, gradeFilter]);

  const activeCounselors = useMemo(
    () => counselors.filter((c) => c.status === 'active'),
    [counselors],
  );

  const resetEnrollForm = () => {
    setEnrollError(null);
    setFirstName('');
    setLastName('');
    setUsername('');
    setPhone('');
    setPassword('');
    setStudentCode('');
    setSchoolName('');
    setTargetMajor('');
    setDailyGoal('360');
    setInitialCounselorId('');
    setIncludeGuardian(false);
    setGFirstName('');
    setGLastName('');
    setGUsername('');
    setGPhone('');
    setGPassword('');
    setGOccupation('');
    setGCanViewFinance(true);
  };

  const handleEnrollSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setEnrollError(null);

    if (!/^[a-zA-Z0-9._-]{4,64}$/.test(username.trim())) {
      setEnrollError(t('management.students.errors.invalidUsername'));
      return;
    }
    if (!/^09\d{9}$/.test(phone.trim())) {
      setEnrollError(t('management.students.errors.invalidPhone'));
      return;
    }
    if (password.length < 8) {
      setEnrollError(t('management.students.errors.passwordShort'));
      return;
    }
    if (!/^[A-Za-z0-9_-]{3,24}$/.test(studentCode.trim())) {
      setEnrollError(t('management.students.errors.studentCodeRequired'));
      return;
    }
    if (includeGuardian) {
      if (!/^[a-zA-Z0-9._-]{4,64}$/.test(gUsername.trim())) {
        setEnrollError(t('management.students.errors.invalidUsername'));
        return;
      }
      if (!/^09\d{9}$/.test(gPhone.trim())) {
        setEnrollError(t('management.students.errors.invalidPhone'));
        return;
      }
      if (gPassword.length < 8) {
        setEnrollError(t('management.students.errors.passwordShort'));
        return;
      }
      if (
        gUsername.trim().toLowerCase() === username.trim().toLowerCase() ||
        gPhone.trim() === phone.trim()
      ) {
        setEnrollError(t('management.students.errors.guardianMatchError'));
        return;
      }
    }

    setEnrollSubmitting(true);
    try {
      await apiFetch('/api/admin/students', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          username: username.trim(),
          phone: phone.trim(),
          password,
          studentCode: studentCode.trim(),
          academicYearId,
          gradeLevelId,
          schoolName: schoolName.trim() || null,
          targetMajor: targetMajor.trim() || null,
          dailyStudyGoalMinutes: Number.parseInt(dailyGoal, 10) || 360,
          counselorUserId: initialCounselorId || null,
          guardian: includeGuardian
            ? {
                firstName: gFirstName.trim(),
                lastName: gLastName.trim(),
                username: gUsername.trim(),
                phone: gPhone.trim(),
                password: gPassword,
                relationshipType: gRelationship,
                canViewFinance: gCanViewFinance,
                occupation: gOccupation.trim() || null,
              }
            : null,
        },
      });
      setEnrollOpen(false);
      resetEnrollForm();
      notify(t('management.students.enrollSuccess'), 'success');
      await loadAll();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.errorCode === 'STUDENT_CODE_CONFLICT') {
          setEnrollError(t('management.students.errors.studentCodeConflict'));
        } else if (error.errorCode === 'USER_CONFLICT') {
          setEnrollError(t('management.students.errors.userConflict'));
        } else if (error.errorCode === 'COUNSELOR_AT_CAPACITY') {
          setEnrollError(t('management.students.errors.counselorCapacity'));
        } else {
          setEnrollError(t('states.errorDescription'));
        }
      } else {
        setEnrollError(t('states.errorDescription'));
      }
    } finally {
      setEnrollSubmitting(false);
    }
  };

  const openEditModal = (student: AdminStudentItem) => {
    setEditTarget(student);
    setEditError(null);
    setEditFirstName(student.firstName);
    setEditLastName(student.lastName);
    setEditPhone(student.phone);
    setEditGradeId(student.gradeLevelId);
    setEditSchool(student.schoolName ?? '');
    setEditTargetMajor(student.targetMajor ?? '');
    setEditStatus(student.enrollmentStatus);
    setEditDailyGoal(String(student.dailyStudyGoalMinutes));
  };

  const handleEditSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editTarget) {
      return;
    }
    setEditError(null);

    if (!/^09\d{9}$/.test(editPhone.trim())) {
      setEditError(t('management.students.errors.invalidPhone'));
      return;
    }

    setEditSubmitting(true);
    try {
      await apiFetch(`/api/admin/students/${editTarget.id}`, {
        method: 'PATCH',
        token,
        onUnauthorized,
        body: {
          firstName: editFirstName.trim(),
          lastName: editLastName.trim(),
          phone: editPhone.trim(),
          gradeLevelId: editGradeId,
          schoolName: editSchool.trim() || null,
          targetMajor: editTargetMajor.trim() || null,
          enrollmentStatus: editStatus,
          dailyStudyGoalMinutes: Number.parseInt(editDailyGoal, 10) || 0,
        },
      });
      setEditTarget(null);
      notify(t('management.students.updateSuccess'), 'success');
      await loadAll();
    } catch (error) {
      if (error instanceof ApiRequestError && error.errorCode === 'USER_CONFLICT') {
        setEditError(t('management.students.errors.userConflict'));
      } else {
        setEditError(t('states.errorDescription'));
      }
    } finally {
      setEditSubmitting(false);
    }
  };

  const openQuickAssign = (student: AdminStudentItem) => {
    setAssignTarget(student);
    setAssignError(null);
    setAssignCounselorId(
      student.counselorUserId ?? activeCounselors[0]?.userId ?? '',
    );
    setAssignNotes('');
  };

  const handleQuickAssignSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!assignTarget || !assignCounselorId) {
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
          studentId: assignTarget.id,
          counselorUserId: assignCounselorId,
          notes: assignNotes.trim() || null,
        },
      });
      setAssignTarget(null);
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

  const columns: DataTableColumn<AdminStudentItem>[] = [
    {
      key: 'code',
      header: t('management.students.columns.code'),
      numeric: true,
      sortValue: (r) => r.studentCode,
      render: (r) => <bdi dir="ltr">{r.studentCode}</bdi>,
    },
    {
      key: 'name',
      header: t('management.students.columns.name'),
      sortValue: (r) => `${r.firstName} ${r.lastName}`,
      render: (r) => (
        <div>
          <p className="font-semibold text-[var(--text-primary)]">
            {r.firstName} {r.lastName}
          </p>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            <bdi dir="ltr">{r.phone}</bdi>
            {r.schoolName ? ` · ${r.schoolName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'grade',
      header: t('management.students.columns.grade'),
      render: (r) => (
        <div>
          <p>{t(`management.grades.${r.gradeLevelCode}`)}</p>
          {r.targetMajor && (
            <p className="text-xs text-[var(--text-muted)]">{r.targetMajor}</p>
          )}
        </div>
      ),
    },
    {
      key: 'counselor',
      header: t('management.students.columns.counselor'),
      render: (r) =>
        r.counselorName ? (
          <span className="font-medium text-[var(--text-primary)]">
            {r.counselorName}
          </span>
        ) : (
          <span className="text-xs text-[var(--status-warning)]">
            {t('management.students.unassignedLabel')}
          </span>
        ),
    },
    {
      key: 'guardian',
      header: t('management.students.columns.guardian'),
      render: (r) =>
        r.guardianName ? (
          <span className="text-xs text-[var(--text-secondary)]">
            {r.guardianName}
          </span>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">
            {t('management.students.noGuardianLabel')}
          </span>
        ),
    },
    {
      key: 'status',
      header: t('management.students.columns.status'),
      render: (r) => (
        <span
          className={
            r.enrollmentStatus === 'active'
              ? 'text-[var(--status-success)] font-medium'
              : r.enrollmentStatus === 'paused'
                ? 'text-[var(--status-warning)] font-medium'
                : r.enrollmentStatus === 'withdrawn'
                  ? 'text-[var(--status-danger)] font-medium'
                  : 'text-[var(--text-secondary)] font-medium'
          }
        >
          {t(`management.students.statuses.${r.enrollmentStatus}`)}
        </span>
      ),
    },
    {
      key: 'goal',
      header: t('management.students.columns.goal'),
      numeric: true,
      render: (r) =>
        t('management.students.minutesPerDay', {
          minutes: formatPersianNumber(r.dailyStudyGoalMinutes),
        }),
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
            variant="ghost"
            size="sm"
            icon={<UserCheck className="h-3.5 w-3.5" />}
            onClick={() => openQuickAssign(r)}
          >
            {t('management.students.assignButton')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<Pencil className="h-3.5 w-3.5" />}
            onClick={() => openEditModal(r)}
          >
            {t('actions.edit')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {t('management.students.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {t('management.students.subtitle')}
          </p>
        </div>

        <Button
          variant="primary"
          icon={<UserPlus className="h-4 w-4" />}
          onClick={() => {
            resetEnrollForm();
            setEnrollOpen(true);
          }}
        >
          {t('management.students.enrollButton')}
        </Button>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-subtle)]">
          {[
            {value: 'all', label: t('actions.all')},
            {value: 'assigned', label: t('management.students.filterAssigned')},
            {value: 'unassigned', label: t('management.students.filterUnassigned')},
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setAssignmentFilter(opt.value)}
              className={[
                'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                assignmentFilter === opt.value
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
            aria-label={t('management.students.gradeLevelLabel')}
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            options={[
              {value: 'all', label: t('management.students.gradeFilterAll')},
              ...catalogs.gradeLevels.map((g) => ({
                value: g.id,
                label: t(`management.grades.${g.code}`),
              })),
            ]}
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('navigation.nav.students')}</CardTitle>
        </CardHeader>
        <DataTable
          rows={filteredStudents}
          columns={columns}
          getRowKey={(row) => row.id}
          filterOptions={[
            {value: 'all', label: t('management.students.filterAll')},
            ...ENROLLMENT_STATUSES.map((status) => ({
              value: status,
              label: t(`management.students.statuses.${status}`),
            })),
          ]}
          filterPredicate={(row, activeFilter) =>
            row.enrollmentStatus === activeFilter
          }
          searchableText={(row) =>
            `${row.firstName} ${row.lastName} ${row.studentCode} ${row.phone} ${row.schoolName ?? ''} ${row.targetMajor ?? ''} ${row.counselorName ?? ''}`
          }
          state={listState}
          onRetry={loadAll}
          onEmptyAction={() => {
            resetEnrollForm();
            setEnrollOpen(true);
          }}
          emptyActionLabel={t('management.students.enrollButton')}
        />
      </Card>

      {/* Enroll Student Dialog */}
      <Dialog
        open={enrollOpen}
        onClose={() => setEnrollOpen(false)}
        title={t('management.students.enrollModalTitle')}
        size="lg"
      >
        <form onSubmit={handleEnrollSubmit} className="space-y-5">
          {enrollError && <InlineAlert tone="error" title={enrollError} />}

          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-[var(--text-muted)]">
              {t('management.students.sectionIdentity')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('workspace.accounts.firstNameLabel')}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required
              />
              <Input
                label={t('workspace.accounts.lastNameLabel')}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                required
              />
              <Input
                label={t('workspace.accounts.usernameLabel')}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                dir="ltr"
                required
              />
              <Input
                label={t('workspace.accounts.phoneLabel')}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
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
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <Input
                label={t('management.students.studentCodeLabel')}
                value={studentCode}
                onChange={(e) => setStudentCode(e.target.value)}
                dir="ltr"
                placeholder="STU-1405-001"
                required
              />
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
            <h3 className="text-xs font-semibold text-[var(--text-muted)]">
              {t('management.students.sectionAcademic')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label={t('management.students.academicYearLabel')}
                value={academicYearId}
                onChange={(e) => setAcademicYearId(e.target.value)}
                options={catalogs.academicYears.map((y) => ({
                  value: y.id,
                  label: y.code,
                }))}
              />
              <Select
                label={t('management.students.gradeLevelLabel')}
                value={gradeLevelId}
                onChange={(e) => setGradeLevelId(e.target.value)}
                options={catalogs.gradeLevels.map((g) => ({
                  value: g.id,
                  label: t(`management.grades.${g.code}`),
                }))}
              />
              <Input
                label={t('management.students.schoolNameLabel')}
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
              />
              <Input
                label={t('management.students.targetMajorLabel')}
                value={targetMajor}
                onChange={(e) => setTargetMajor(e.target.value)}
              />
              <Input
                label={t('management.students.dailyGoalLabel')}
                type="number"
                min={0}
                max={960}
                value={dailyGoal}
                onChange={(e) => setDailyGoal(e.target.value)}
                dir="ltr"
                required
              />
              <Select
                label={t('management.students.initialCounselorLabel')}
                value={initialCounselorId}
                onChange={(e) => setInitialCounselorId(e.target.value)}
                options={[
                  {value: '', label: t('management.students.noInitialCounselor')},
                  ...activeCounselors.map((c) => ({
                    value: c.userId,
                    label: `${c.firstName} ${c.lastName} (${formatPersianNumber(c.activeStudentCount)}/${formatPersianNumber(c.maxCapacity)})`,
                  })),
                ]}
              />
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
            <Checkbox
              label={t('management.students.includeGuardianLabel')}
              checked={includeGuardian}
              onChange={(e) => setIncludeGuardian(e.target.checked)}
            />

            {includeGuardian && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <Input
                  label={t('management.students.guardianFirstNameLabel')}
                  value={gFirstName}
                  onChange={(e) => setGFirstName(e.target.value)}
                  required
                />
                <Input
                  label={t('management.students.guardianLastNameLabel')}
                  value={gLastName}
                  onChange={(e) => setGLastName(e.target.value)}
                  required
                />
                <Input
                  label={t('management.students.guardianUsernameLabel')}
                  value={gUsername}
                  onChange={(e) => setGUsername(e.target.value)}
                  dir="ltr"
                  required
                />
                <Input
                  label={t('management.students.guardianPhoneLabel')}
                  value={gPhone}
                  onChange={(e) => setGPhone(e.target.value)}
                  dir="ltr"
                  placeholder="09123456780"
                  required
                />
                <Input
                  label={t('management.students.guardianPasswordLabel')}
                  type="password"
                  enablePasswordToggle
                  value={gPassword}
                  onChange={(e) => setGPassword(e.target.value)}
                  required
                />
                <Select
                  label={t('management.students.guardianRelationshipLabel')}
                  value={gRelationship}
                  onChange={(e) =>
                    setGRelationship(e.target.value as RelationshipType)
                  }
                  options={[
                    {value: 'mother', label: t('management.students.relationships.mother')},
                    {value: 'father', label: t('management.students.relationships.father')},
                    {
                      value: 'legal_guardian',
                      label: t('management.students.relationships.legal_guardian'),
                    },
                  ]}
                />
                <Input
                  label={t('management.students.guardianOccupationLabel')}
                  value={gOccupation}
                  onChange={(e) => setGOccupation(e.target.value)}
                />
                <div className="flex items-end pb-1">
                  <Checkbox
                    label={t('management.students.guardianFinanceLabel')}
                    checked={gCanViewFinance}
                    onChange={(e) => setGCanViewFinance(e.target.checked)}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setEnrollOpen(false)}
              disabled={enrollSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={enrollSubmitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Student Dialog */}
      <Dialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={t('management.students.editModalTitle')}
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && <InlineAlert tone="error" title={editError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('workspace.accounts.firstNameLabel')}
              value={editFirstName}
              onChange={(e) => setEditFirstName(e.target.value)}
              required
            />
            <Input
              label={t('workspace.accounts.lastNameLabel')}
              value={editLastName}
              onChange={(e) => setEditLastName(e.target.value)}
              required
            />
          </div>
          <Input
            label={t('workspace.accounts.phoneLabel')}
            value={editPhone}
            onChange={(e) => setEditPhone(e.target.value)}
            dir="ltr"
            required
          />
          <Select
            label={t('management.students.gradeLevelLabel')}
            value={editGradeId}
            onChange={(e) => setEditGradeId(e.target.value)}
            options={catalogs.gradeLevels.map((g) => ({
              value: g.id,
              label: t(`management.grades.${g.code}`),
            }))}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('management.students.schoolNameLabel')}
              value={editSchool}
              onChange={(e) => setEditSchool(e.target.value)}
            />
            <Input
              label={t('management.students.targetMajorLabel')}
              value={editTargetMajor}
              onChange={(e) => setEditTargetMajor(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('management.students.enrollmentStatusLabel')}
              value={editStatus}
              onChange={(e) =>
                setEditStatus(e.target.value as EnrollmentStatus)
              }
              options={ENROLLMENT_STATUSES.map((s) => ({
                value: s,
                label: t(`management.students.statuses.${s}`),
              }))}
            />
            <Input
              label={t('management.students.dailyGoalLabel')}
              type="number"
              min={0}
              max={960}
              value={editDailyGoal}
              onChange={(e) => setEditDailyGoal(e.target.value)}
              dir="ltr"
              required
            />
          </div>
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

      {/* Quick Assign Counselor Dialog */}
      <Dialog
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={t('management.counselors.assignments.modalTitle')}
        size="sm"
      >
        <form onSubmit={handleQuickAssignSubmit} className="space-y-4">
          {assignError && <InlineAlert tone="error" title={assignError} />}
          {assignTarget && (
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {assignTarget.firstName} {assignTarget.lastName} (
              <bdi dir="ltr">{assignTarget.studentCode}</bdi>)
            </p>
          )}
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
              onClick={() => setAssignTarget(null)}
              disabled={assignSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={assignSubmitting}
              disabled={!assignCounselorId}
            >
              {t('management.counselors.assignments.assignSubmit')}
            </Button>
          </div>
        </form>
      </Dialog>

      <StudentProfileHistoryDialog
        studentId={historyStudentId}
        token={token}
        onClose={() => setHistoryStudentId(null)}
        onUnauthorized={onUnauthorized}
      />
    </div>
  );
}
