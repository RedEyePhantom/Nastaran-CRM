import {Pencil, ShieldAlert, UserCheck, UserPlus, UserX} from 'lucide-react';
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
import {t} from '../../lib/i18n';
import {ALL_SYSTEM_ROLES} from '../../theme/themes';
import type {
  AccountStatus,
  AsyncVisualState,
  AuthenticatedUser,
  UserRole,
} from '../../types/foundation';

export interface AccountLifecycleViewProps {
  token: string;
  currentUser: AuthenticatedUser;
  onUnauthorized: () => void;
}

const ACCOUNT_STATUSES: AccountStatus[] = ['active', 'suspended', 'locked'];
const SUPERVISOR_MANAGED_ROLES: UserRole[] = ['counselor', 'student', 'parent'];

export function AccountLifecycleView({
  token,
  currentUser,
  onUnauthorized,
}: AccountLifecycleViewProps) {
  const {notify} = useToast();
  const [users, setUsers] = useState<AuthenticatedUser[]>([]);
  const [listState, setListState] = useState<AsyncVisualState>('loading');

  const [roleFilter, setRoleFilter] = useState<string>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('counselor');
  const [password, setPassword] = useState('');

  const [editTarget, setEditTarget] = useState<AuthenticatedUser | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editPhone, setEditPhone] = useState('');

  const [suspendTarget, setSuspendTarget] = useState<AuthenticatedUser | null>(
    null,
  );
  const [roleTarget, setRoleTarget] = useState<AuthenticatedUser | null>(null);
  const [nextRole, setNextRole] = useState<UserRole>('counselor');

  const creatableRoles: UserRole[] =
    currentUser.role === 'admin'
      ? ALL_SYSTEM_ROLES
      : SUPERVISOR_MANAGED_ROLES;

  const loadUsers = useCallback(async () => {
    setListState('loading');
    try {
      const data = await apiFetch<{users: AuthenticatedUser[]}>('/api/users', {
        token,
        onUnauthorized,
      });
      setUsers(data.users);
      setListState(data.users.length === 0 ? 'empty' : 'ready');
    } catch {
      setListState('error');
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const filteredUsers = useMemo(() => {
    if (roleFilter === 'all') {
      return users;
    }
    return users.filter((u) => u.role === roleFilter);
  }, [users, roleFilter]);

  const canManageRow = (row: AuthenticatedUser) => {
    if (currentUser.role === 'admin') {
      return true;
    }
    if (currentUser.role === 'supervisor') {
      return (
        row.id === currentUser.id ||
        SUPERVISOR_MANAGED_ROLES.includes(row.role)
      );
    }
    return false;
  };

  const handleCreateSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setCreateError(null);

    if (!/^[a-zA-Z0-9._-]{4,64}$/.test(username.trim())) {
      setCreateError(t('management.students.errors.invalidUsername'));
      return;
    }
    if (!/^09\d{9}$/.test(phone.trim())) {
      setCreateError(t('management.students.errors.invalidPhone'));
      return;
    }
    if (password.length < 8) {
      setCreateError(t('management.students.errors.passwordShort'));
      return;
    }

    setCreateSubmitting(true);

    try {
      await apiFetch<{user: AuthenticatedUser}>('/api/users', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          username: username.trim(),
          phone: phone.trim(),
          role,
          password,
        },
      });
      setCreateOpen(false);
      setFirstName('');
      setLastName('');
      setUsername('');
      setPhone('');
      setPassword('');
      notify(t('workspace.accounts.createSuccess'), 'success');
      await loadUsers();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.errorCode === 'USER_CONFLICT') {
          setCreateError(t('workspace.accounts.conflictError'));
        } else if (error.status === 403) {
          setCreateError(t('workspace.accounts.forbiddenError'));
        } else {
          setCreateError(t('states.errorDescription'));
        }
      } else {
        setCreateError(t('states.errorDescription'));
      }
    } finally {
      setCreateSubmitting(false);
    }
  };

  const openEditIdentity = (user: AuthenticatedUser) => {
    setEditTarget(user);
    setEditError(null);
    setEditFirstName(user.firstName);
    setEditLastName(user.lastName);
    setEditPhone(user.phone);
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
      await apiFetch(`/api/admin/staff/${editTarget.id}`, {
        method: 'PATCH',
        token,
        onUnauthorized,
        body: {
          firstName: editFirstName.trim(),
          lastName: editLastName.trim(),
          phone: editPhone.trim(),
        },
      });
      setEditTarget(null);
      notify(t('management.staff.editSuccess'), 'success');
      await loadUsers();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.errorCode === 'USER_CONFLICT') {
          setEditError(t('workspace.accounts.conflictError'));
        } else if (error.status === 403) {
          setEditError(t('workspace.accounts.forbiddenError'));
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

  const handleStatusChange = async (
    target: AuthenticatedUser,
    nextStatus: 'active' | 'suspended',
  ) => {
    try {
      await apiFetch(`/api/users/${target.id}/status`, {
        method: 'PATCH',
        token,
        onUnauthorized,
        body: {status: nextStatus},
      });
      notify(t('workspace.accounts.statusUpdated'), 'success');
      await loadUsers();
    } catch {
      notify(t('workspace.accounts.forbiddenError'), 'error');
    }
  };

  const handleRoleUpdate = async (event: FormEvent) => {
    event.preventDefault();
    if (!roleTarget) {
      return;
    }

    try {
      await apiFetch(`/api/users/${roleTarget.id}/role`, {
        method: 'PATCH',
        token,
        onUnauthorized,
        body: {role: nextRole},
      });
      setRoleTarget(null);
      notify(t('workspace.accounts.roleUpdated'), 'success');
      await loadUsers();
    } catch {
      notify(t('workspace.accounts.forbiddenError'), 'error');
    }
  };

  const columns: DataTableColumn<AuthenticatedUser>[] = [
    {
      key: 'name',
      header: t('workspace.accounts.columns.name'),
      sortValue: (row) => `${row.firstName} ${row.lastName}`,
      render: (row) => (
        <span className="font-medium">
          {row.firstName} {row.lastName}
        </span>
      ),
    },
    {
      key: 'username',
      header: t('workspace.accounts.columns.username'),
      render: (row) => <bdi dir="ltr">{row.username}</bdi>,
    },
    {
      key: 'phone',
      header: t('workspace.accounts.columns.phone'),
      numeric: true,
      render: (row) => <bdi dir="ltr">{row.phone}</bdi>,
    },
    {
      key: 'role',
      header: t('workspace.accounts.columns.role'),
      render: (row) => t(`navigation.roles.${row.role}`),
    },
    {
      key: 'status',
      header: t('workspace.accounts.columns.status'),
      render: (row) => (
        <span
          className={
            row.status === 'active'
              ? 'text-[var(--status-success)] font-medium'
              : row.status === 'suspended'
                ? 'text-[var(--status-danger)] font-medium'
                : 'text-[var(--status-warning)] font-medium'
          }
        >
          {t(`workspace.accounts.statuses.${row.status}`)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('workspace.accounts.columns.actions'),
      align: 'end',
      render: (row) => {
        const isSelf = row.id === currentUser.id;
        const allowedToEdit = canManageRow(row);
        return (
          <div className="inline-flex items-center gap-1.5">
            {allowedToEdit && (
              <Button
                variant="ghost"
                size="sm"
                icon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => openEditIdentity(row)}
              >
                {t('management.staff.editButton')}
              </Button>
            )}
            {currentUser.role === 'admin' && !isSelf && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setRoleTarget(row);
                  setNextRole(row.role);
                }}
              >
                {t('workspace.accounts.actions.changeRole')}
              </Button>
            )}
            {!isSelf &&
              allowedToEdit &&
              (row.status === 'active' ? (
                <Button
                  variant="danger"
                  size="sm"
                  icon={<UserX className="h-3.5 w-3.5" />}
                  onClick={() => setSuspendTarget(row)}
                >
                  {t('workspace.accounts.actions.suspend')}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<UserCheck className="h-3.5 w-3.5" />}
                  onClick={() => handleStatusChange(row, 'active')}
                >
                  {t('workspace.accounts.actions.activate')}
                </Button>
              ))}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {t('workspace.accounts.pageTitle')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {t('workspace.accounts.pageSubtitle')}
          </p>
        </div>

        <Button
          variant="primary"
          icon={<UserPlus className="h-4 w-4" />}
          onClick={() => {
            setCreateError(null);
            setCreateOpen(true);
          }}
        >
          {t('workspace.accounts.createButton')}
        </Button>
      </div>

      <div className="flex justify-end">
        <div className="w-full sm:w-64">
          <Select
            aria-label={t('workspace.accounts.roleLabel')}
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            options={[
              {value: 'all', label: t('management.staff.roleFilterAll')},
              ...ALL_SYSTEM_ROLES.map((r) => ({
                value: r,
                label: t(`navigation.roles.${r}`),
              })),
            ]}
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('navigation.nav.staff')}</CardTitle>
        </CardHeader>
        <DataTable
          rows={filteredUsers}
          columns={columns}
          getRowKey={(row) => row.id}
          filterOptions={[
            {value: 'all', label: t('management.staff.statusFilterAll')},
            ...ACCOUNT_STATUSES.map((status) => ({
              value: status,
              label: t(`workspace.accounts.statuses.${status}`),
            })),
          ]}
          filterPredicate={(row, activeFilter) => row.status === activeFilter}
          searchableText={(row) =>
            `${row.firstName} ${row.lastName} ${row.username} ${row.phone}`
          }
          state={listState}
          onRetry={loadUsers}
          onEmptyAction={() => setCreateOpen(true)}
        />
      </Card>

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('workspace.accounts.modalTitle')}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {createError && <InlineAlert tone="error" title={createError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('workspace.accounts.firstNameLabel')}
              value={firstName}
              onChange={(event) => setFirstName(event.target.value)}
              required
            />
            <Input
              label={t('workspace.accounts.lastNameLabel')}
              value={lastName}
              onChange={(event) => setLastName(event.target.value)}
              required
            />
          </div>
          <Input
            label={t('workspace.accounts.usernameLabel')}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            dir="ltr"
            required
          />
          <Input
            label={t('workspace.accounts.phoneLabel')}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            dir="ltr"
            placeholder="09123456789"
            required
          />
          <Select
            label={t('workspace.accounts.roleLabel')}
            value={role}
            onChange={(event) => setRole(event.target.value as UserRole)}
            options={creatableRoles.map((r) => ({
              value: r,
              label: t(`navigation.roles.${r}`),
            }))}
          />
          <Input
            label={t('workspace.accounts.passwordLabel')}
            type="password"
            enablePasswordToggle
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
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

      {/* Edit Staff Identity Modal */}
      <Dialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={t('management.staff.editModalTitle')}
        size="sm"
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && <InlineAlert tone="error" title={editError} />}
          <Input
            label={t('workspace.accounts.firstNameLabel')}
            value={editFirstName}
            onChange={(event) => setEditFirstName(event.target.value)}
            required
          />
          <Input
            label={t('workspace.accounts.lastNameLabel')}
            value={editLastName}
            onChange={(event) => setEditLastName(event.target.value)}
            required
          />
          <Input
            label={t('workspace.accounts.phoneLabel')}
            value={editPhone}
            onChange={(event) => setEditPhone(event.target.value)}
            dir="ltr"
            required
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

      <Dialog
        open={Boolean(roleTarget)}
        onClose={() => setRoleTarget(null)}
        title={t('workspace.accounts.changeRoleModalTitle')}
        size="sm"
      >
        <form onSubmit={handleRoleUpdate} className="space-y-4">
          <Select
            label={t('workspace.accounts.roleLabel')}
            value={nextRole}
            onChange={(event) => setNextRole(event.target.value as UserRole)}
            options={ALL_SYSTEM_ROLES.map((r) => ({
              value: r,
              label: t(`navigation.roles.${r}`),
            }))}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setRoleTarget(null)}>
              {t('actions.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              icon={<ShieldAlert className="h-4 w-4" />}
            >
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        onConfirm={() => {
          const target = suspendTarget;
          setSuspendTarget(null);
          if (target) {
            handleStatusChange(target, 'suspended');
          }
        }}
        title={t('workspace.accounts.confirmSuspendTitle')}
        description={t('workspace.accounts.confirmSuspendDescription')}
        confirmLabel={t('workspace.accounts.actions.suspend')}
      />
    </div>
  );
}
