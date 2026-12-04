import {
  BarChart3,
  Bell,
  BookOpen,
  BookOpenCheck,
  CalendarDays,
  Check,
  CheckCheck,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Palette,
  PhoneCall,
  Settings,
  Shield,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {useEffect, useState, type ReactNode} from 'react';
import {formatCurrency, formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate} from '../../lib/jalali';
import {getNavigationForRole} from '../../theme/themes';
import type {
  AuthenticatedUser,
  PlatformNotification,
  ThemeKey,
  WorkspaceSectionId,
} from '../../types/foundation';
import {Button, ConfirmDialog} from '../ui';

const SECTION_ICONS: Record<WorkspaceSectionId, ReactNode> = {
  overview: <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />,
  students: <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />,
  counselors: <Users className="h-4 w-4 shrink-0" aria-hidden="true" />,
  planning: <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />,
  studyReports: <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />,
  exams: <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />,
  counseling: <PhoneCall className="h-4 w-4 shrink-0" aria-hidden="true" />,
  finance: <Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />,
  staff: <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />,
  reports: <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />,
  settings: <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />,
  uiShowcase: <Palette className="h-4 w-4 shrink-0" aria-hidden="true" />,
};

export interface AppShellProps {
  user: AuthenticatedUser;
  activeTheme: ThemeKey;
  activeSection: WorkspaceSectionId;
  onSectionChange: (section: WorkspaceSectionId) => void;
  primaryActionLabel: string;
  onPrimaryAction: () => void;
  onOpenChangePassword: () => void;
  onSignOut: () => void;
  notifications?: PlatformNotification[];
  unreadNotificationCount?: number;
  onMarkNotificationRead?: (notificationId: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onNavigateActionUrl?: (url: string) => void;
  colorMode?: 'system' | 'light' | 'dark';
  onCycleColorMode?: () => void;
  children: ReactNode;
}

function resolveNotificationTitle(notification: PlatformNotification): string {
  const customTitle = notification.messagePayload?.customTitle;
  if (typeof customTitle === 'string' && customTitle.trim().length > 0) {
    return customTitle;
  }
  const translated = t(notification.titleKey);
  return translated === notification.titleKey ? notification.titleKey : translated;
}

function resolveNotificationSubtitle(notification: PlatformNotification): string {
  const payload = notification.messagePayload ?? {};
  const parts: string[] = [];
  if (typeof payload.note === 'string' && payload.note.trim().length > 0) {
    parts.push(payload.note);
  }
  if (typeof payload.studentName === 'string' && payload.studentName.trim().length > 0) {
    parts.push(payload.studentName);
  }
  if (typeof payload.invoiceNumber === 'string' && payload.invoiceNumber.trim().length > 0) {
    parts.push(payload.invoiceNumber);
  }
  if (typeof payload.amountPaid === 'number' && payload.amountPaid > 0) {
    parts.push(formatCurrency(payload.amountPaid, 'IRT'));
  } else if (typeof payload.totalDue === 'number' && payload.totalDue > 0) {
    parts.push(formatCurrency(payload.totalDue, 'IRT'));
  }
  return parts.join(' — ');
}

export function AppShell({
  user,
  activeTheme,
  activeSection,
  onSectionChange,
  primaryActionLabel,
  onPrimaryAction,
  onOpenChangePassword,
  onSignOut,
  notifications = [],
  unreadNotificationCount = 0,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNavigateActionUrl,
  colorMode = 'system',
  onCycleColorMode,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  useEffect(() => {
    if (!notificationsOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotificationsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [notificationsOpen]);

  const navItems = getNavigationForRole(user.role);
  const workspaceItems = navItems.filter(
    (item) => item.sectionGroup === 'workspace',
  );
  const foundationItems = navItems.filter(
    (item) => item.sectionGroup === 'foundation',
  );
  const activeNavItem =
    navItems.find((item) => item.id === activeSection) ?? navItems[0];

  const isLightSidebar = activeTheme === 'student' || activeTheme === 'parent';
  const initials = `${user.firstName.charAt(0)}${user.lastName.charAt(0)}`.toUpperCase();

  const handleNavClick = (sectionId: WorkspaceSectionId) => {
    onSectionChange(sectionId);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div
      className={[
        'h-full flex flex-col justify-between bg-[var(--bg-sidebar)] text-[var(--text-sidebar)]',
        isLightSidebar ? 'border-e border-[var(--border-subtle)]' : '',
      ].join(' ')}
    >
      <div className="p-5 space-y-6 overflow-y-auto">
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-3">
            <div
              className={[
                'h-9 w-9 rounded-xl flex items-center justify-center shrink-0',
                isLightSidebar
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'bg-white/10 text-[var(--accent-secondary)]',
              ].join(' ')}
            >
              <BookOpenCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-base font-bold tracking-tight truncate">
                {t('common.app.brandName')}
              </p>
              <p className="text-[11px] text-[var(--text-sidebar-muted)] truncate">
                {t(`navigation.themes.${activeTheme}`)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label={t('actions.closeMenu')}
            className="lg:hidden p-2 rounded-lg hover:bg-[var(--bg-sidebar-hover)] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label={t('navigation.sections.workspace')} className="space-y-5">
          <div className="space-y-1">
            <p className="px-3 text-[11px] font-medium text-[var(--text-sidebar-muted)]">
              {t('navigation.sections.workspace')}
            </p>
            {workspaceItems.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={[
                    'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-colors cursor-pointer text-start',
                    isActive
                      ? 'bg-[var(--bg-sidebar-active)] font-semibold'
                      : 'text-[var(--text-sidebar-muted)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--text-sidebar)]',
                  ].join(' ')}
                >
                  {SECTION_ICONS[item.id]}
                  <span className="truncate">{t(item.labelKey)}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1 pt-3 border-t border-white/10">
            <p className="px-3 text-[11px] font-medium text-[var(--text-sidebar-muted)]">
              {t('navigation.sections.foundation')}
            </p>
            {foundationItems.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={[
                    'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-colors cursor-pointer text-start',
                    isActive
                      ? 'bg-[var(--bg-sidebar-active)] font-semibold'
                      : 'text-[var(--text-sidebar-muted)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--text-sidebar)]',
                  ].join(' ')}
                >
                  {SECTION_ICONS[item.id]}
                  <span className="truncate">{t(item.labelKey)}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      <div className="p-4 border-t border-black/10 space-y-3">
        <button
          type="button"
          onClick={onOpenChangePassword}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[var(--text-sidebar-muted)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--text-sidebar)] transition-colors cursor-pointer"
        >
          <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t('navigation.actions.changePassword')}</span>
        </button>

        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={[
                'h-9 w-9 rounded-xl flex items-center justify-center text-xs font-bold shrink-0',
                isLightSidebar
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  : 'bg-white/12 text-white',
              ].join(' ')}
            >
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">
                {user.firstName} {user.lastName}
              </p>
              <p className="text-[11px] text-[var(--text-sidebar-muted)] truncate">
                {t(`navigation.roles.${user.role}`)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSignOutConfirmOpen(true)}
            aria-label={t('actions.signOut')}
            title={t('actions.signOut')}
            className="p-2 rounded-lg text-[var(--text-sidebar-muted)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--text-sidebar)] transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      data-theme={activeTheme}
      className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-lg focus:bg-[var(--accent-primary)] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-[var(--accent-primary-contrast)]"
      >
        {t('actions.skipToContent')}
      </a>
      <aside className="hidden lg:block w-68 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
            role="presentation"
          />
          <aside className="relative z-50 w-72 max-w-[85vw] h-full shadow-[var(--shadow-elevated)]">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-8 bg-[var(--bg-surface)]/95 backdrop-blur-xs border-b border-[var(--border-subtle)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('actions.openMenu')}
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer shrink-0"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[var(--text-muted)] hidden sm:inline whitespace-nowrap">
                {t(`navigation.themes.${activeTheme}`)}
              </span>
              <span className="text-[var(--text-muted)] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-[var(--text-primary)] truncate">
                {t(activeNavItem.labelKey)}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden xl:inline text-xs text-[var(--text-muted)] whitespace-nowrap">
              {formatJalaliDate(new Date(), 'weekday')}
            </span>

            {onCycleColorMode && (
              <button
                type="button"
                onClick={onCycleColorMode}
                aria-label={t(
                  colorMode === 'dark'
                    ? 'navigation.actions.colorModeDark'
                    : colorMode === 'light'
                      ? 'navigation.actions.colorModeLight'
                      : 'navigation.actions.colorModeSystem',
                )}
                title={t(
                  colorMode === 'dark'
                    ? 'navigation.actions.colorModeDark'
                    : colorMode === 'light'
                      ? 'navigation.actions.colorModeLight'
                      : 'navigation.actions.colorModeSystem',
                )}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors cursor-pointer"
              >
                {colorMode === 'dark' ? (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                ) : colorMode === 'light' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Monitor className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen((prev) => !prev)}
                aria-label={t('operations.notifications.bellLabel')}
                aria-haspopup="true"
                aria-expanded={notificationsOpen}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute -top-1.5 -end-1.5 min-w-5 h-5 px-1 rounded-md bg-[var(--status-danger)] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {formatPersianNumber(unreadNotificationCount)}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div
                  role="region"
                  aria-label={t('operations.notifications.inboxTitle')}
                  className="absolute end-0 mt-2 w-80 sm:w-96 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-elevated)] z-50 overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {t('operations.notifications.inboxTitle')}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                        {t('operations.notifications.unreadBadge', {
                          count: formatPersianNumber(unreadNotificationCount),
                        })}
                      </p>
                    </div>
                    {unreadNotificationCount > 0 && onMarkAllNotificationsRead && (
                      <button
                        type="button"
                        onClick={() => onMarkAllNotificationsRead()}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t('operations.notifications.markAllRead')}</span>
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center">
                        <p className="text-xs font-medium text-[var(--text-primary)]">
                          {t('operations.notifications.emptyTitle')}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] mt-1">
                          {t('operations.notifications.emptyDescription')}
                        </p>
                      </div>
                    ) : (
                      notifications.slice(0, 12).map((item) => {
                        const subtitle = resolveNotificationSubtitle(item);
                        return (
                          <div
                            key={item.id}
                            className={[
                              'px-4 py-3 flex items-start justify-between gap-3 transition-colors',
                              item.isRead
                                ? 'bg-[var(--bg-surface)]'
                                : 'bg-[var(--accent-soft)]/35',
                            ].join(' ')}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (!item.isRead && onMarkNotificationRead) {
                                  onMarkNotificationRead(item.id);
                                }
                                if (item.actionUrl && onNavigateActionUrl) {
                                  onNavigateActionUrl(item.actionUrl);
                                  setNotificationsOpen(false);
                                }
                              }}
                              className="text-start flex-1 min-w-0 cursor-pointer"
                            >
                              <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                                <span>
                                  {t(`operations.notifications.categories.${item.category}`)}
                                </span>
                                <span aria-hidden="true">•</span>
                                <span className="tabular-nums">
                                  {formatJalaliDate(item.createdAt, 'short')}
                                </span>
                              </div>
                              <p
                                className={[
                                  'text-xs mt-1 leading-relaxed',
                                  item.isRead
                                    ? 'text-[var(--text-secondary)] font-normal'
                                    : 'text-[var(--text-primary)] font-semibold',
                                ].join(' ')}
                              >
                                {resolveNotificationTitle(item)}
                              </p>
                              {subtitle && (
                                <p className="text-[11px] text-[var(--text-muted)] mt-0.5 line-clamp-2">
                                  {subtitle}
                                </p>
                              )}
                            </button>

                            {!item.isRead && onMarkNotificationRead && (
                              <button
                                type="button"
                                onClick={() => onMarkNotificationRead(item.id)}
                                aria-label={t('operations.notifications.markRead')}
                                title={t('operations.notifications.markRead')}
                                className="p-1.5 rounded-lg text-[var(--accent-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer shrink-0"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <Button
              variant="primary"
              size="md"
              onClick={onPrimaryAction}
              icon={<BarChart3 className="h-4 w-4" />}
            >
              {primaryActionLabel}
            </Button>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6 focus:outline-none"
        >
          {children}
        </main>
      </div>

      <ConfirmDialog
        open={signOutConfirmOpen}
        onClose={() => setSignOutConfirmOpen(false)}
        onConfirm={() => {
          setSignOutConfirmOpen(false);
          onSignOut();
        }}
        title={t('actions.signOut')}
        description={t('auth.form.subtitle')}
        confirmLabel={t('actions.signOut')}
        destructive={false}
      />
    </div>
  );
}
