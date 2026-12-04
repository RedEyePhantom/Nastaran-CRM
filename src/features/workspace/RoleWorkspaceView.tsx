import {ShieldCheck} from 'lucide-react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
} from '../../components/ui';
import {formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import type {
  AuthenticatedUser,
  WorkspaceSectionId,
} from '../../types/foundation';

export interface RoleWorkspaceViewProps {
  user: AuthenticatedUser;
  permissions: string[];
  activeSection: WorkspaceSectionId;
}

export function RoleWorkspaceView({
  user,
  permissions,
  activeSection,
}: RoleWorkspaceViewProps) {
  if (activeSection !== 'overview') {
    return (
      <div className="space-y-6">
        <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
          {t(`navigation.nav.${activeSection}`)}
        </h1>
        <Card>
          <EmptyState
            title={t('workspace.shared.upcomingModuleTitle')}
            description={t('workspace.shared.upcomingModuleDescription')}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
          {t('navigation.nav.overview')} · {user.firstName} {user.lastName}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {t(`navigation.roles.${user.role}`)}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t('workspace.overview.identityCardTitle')}</CardTitle>
              <CardDescription>
                {t('workspace.overview.protectedCheckDescription')}
              </CardDescription>
            </div>
            <ShieldCheck
              className="h-5 w-5 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)]">
                {t('workspace.overview.usernameLabel')}
              </span>
              <bdi dir="ltr" className="font-semibold">
                {user.username}
              </bdi>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)]">
                {t('workspace.overview.roleLabel')}
              </span>
              <span className="font-semibold">
                {t(`navigation.roles.${user.role}`)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)]">
                {t('workspace.overview.statusLabel')}
              </span>
              <span className="font-semibold text-[var(--status-success)]">
                {t(`workspace.accounts.statuses.${user.status}`)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[var(--text-muted)]">
                {t('workspace.overview.permissionsLabel')}
              </span>
              <span className="font-semibold tabular-nums">
                {formatPersianNumber(permissions.length)}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('workspace.overview.protectedCheckTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-x-3 gap-y-2 text-xs text-[var(--text-secondary)]">
              {permissions.map((perm, idx) => (
                <span key={perm} className="inline-flex items-center gap-2">
                  <bdi dir="ltr">{perm}</bdi>
                  {idx < permissions.length - 1 && (
                    <span aria-hidden="true" className="text-[var(--text-muted)]">
                      ·
                    </span>
                  )}
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
