import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {AppShell} from './components/layout/AppShell';
import {
  Button,
  Dialog,
  InlineAlert,
  Input,
  ToastProvider,
  useToast,
} from './components/ui';
import {AccountLifecycleView} from './features/accounts/AccountLifecycleView';
import {AuditLogsView} from './features/accounts/AuditLogsView';
import {CounselorsAndAssignmentsView} from './features/admin/CounselorsAndAssignmentsView';
import {ManagementDashboardView} from './features/admin/ManagementDashboardView';
import {StudentsManagementView} from './features/admin/StudentsManagementView';
import {LoginPage} from './features/auth/LoginPage';
import {CounselingView} from './features/counseling/CounselingView';
import {ExamsAndAnalysisView} from './features/education/ExamsAndAnalysisView';
import {StudyPlanningView} from './features/education/StudyPlanningView';
import {
  StudyReportsView,
  type PrefillStudyLogTask,
} from './features/education/StudyReportsView';
import {FinanceView} from './features/finance/FinanceView';
import {ParentPortalView} from './features/portals/ParentPortalView';
import {StudentPortalView} from './features/portals/StudentPortalView';
import {ReportsCenterView} from './features/reports/ReportsCenterView';
import {RoleWorkspaceView} from './features/workspace/RoleWorkspaceView';
import {UiShowcaseView} from './features/workspace/UiShowcaseView';
import {ApiRequestError, apiFetch} from './lib/apiClient';
import {t} from './lib/i18n';
import {getNavigationForRole} from './theme/themes';
import type {
  AuthSession,
  PlatformNotification,
  WorkspaceSectionId,
} from './types/foundation';

function AuthenticatedWorkspace() {
  const {notify} = useToast();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [sessionExpiredBanner, setSessionExpiredBanner] = useState(false);
  const [activeSection, setActiveSection] =
    useState<WorkspaceSectionId>('overview');
  const [prefillStudyTask, setPrefillStudyTask] =
    useState<PrefillStudyLogTask | null>(null);
  const [notifications, setNotifications] = useState<PlatformNotification[]>(
    [],
  );
  const [unreadCount, setUnreadCount] = useState(0);

  const [changePwdOpen, setChangePwdOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSubmitting, setPwdSubmitting] = useState(false);
  const [colorMode, setColorMode] = useState<'system' | 'light' | 'dark'>(
    'system',
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  const activeTheme = session?.theme ?? 'admin';
  const resolvedColorMode =
    colorMode === 'system' ? (systemPrefersDark ? 'dark' : 'light') : colorMode;

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    document.documentElement.lang = 'fa';
    document.documentElement.dir = 'rtl';
    document.documentElement.setAttribute('data-theme', activeTheme);
    document.documentElement.setAttribute('data-color-mode', resolvedColorMode);
    document.title = t('common.app.title');
  }, [activeTheme, resolvedColorMode]);

  const handleCycleColorMode = useCallback(() => {
    setColorMode((prev) =>
      prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system',
    );
  }, []);

  const handleUnauthorized = useCallback(() => {
    setSession(null);
    setNotifications([]);
    setUnreadCount(0);
    setSessionExpiredBanner(true);
    setActiveSection('overview');
  }, []);

  const loadNotifications = useCallback(async () => {
    if (!session) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      const data = await apiFetch<{
        notifications: PlatformNotification[];
        unreadCount: number;
      }>('/api/operations/notifications', {
        token: session.accessToken,
        onUnauthorized: handleUnauthorized,
      });
      setNotifications(data.notifications ?? []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch {
      // Non-fatal if notifications inbox is temporarily unavailable
    }
  }, [session, handleUnauthorized]);

  useEffect(() => {
    if (session) {
      void loadNotifications();
    }
  }, [session, activeSection, loadNotifications]);

  const handleMarkNotificationRead = async (notificationId: string) => {
    if (!session) {
      return;
    }
    try {
      await apiFetch(`/api/operations/notifications/${notificationId}/read`, {
        method: 'PATCH',
        token: session.accessToken,
        onUnauthorized: handleUnauthorized,
      });
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === notificationId
            ? {...item, isRead: true, readAt: new Date().toISOString()}
            : item,
        ),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      // Ignore transient error
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!session) {
      return;
    }
    try {
      await apiFetch('/api/operations/notifications/read-all', {
        method: 'POST',
        token: session.accessToken,
        onUnauthorized: handleUnauthorized,
      });
      setNotifications((prev) =>
        prev.map((item) => ({
          ...item,
          isRead: true,
          readAt: item.readAt ?? new Date().toISOString(),
        })),
      );
      setUnreadCount(0);
    } catch {
      // Ignore transient error
    }
  };

  const handleNavigateActionUrl = (url: string) => {
    if (!session) {
      return;
    }
    const map: Record<string, WorkspaceSectionId> = {
      '/counseling': 'counseling',
      '/finance': 'finance',
      '/planning': 'planning',
      '/exams': 'exams',
      '/study-reports': 'studyReports',
    };
    const targetSection = map[url];
    if (!targetSection) {
      return;
    }
    const allowed = getNavigationForRole(session.user.role);
    if (allowed.some((item) => item.id === targetSection)) {
      setActiveSection(targetSection);
    }
  };

  const handleLoginSuccess = (nextSession: AuthSession) => {
    setSessionExpiredBanner(false);
    setSession(nextSession);
    setActiveSection('overview');
  };

  const handleSignOut = async () => {
    const token = session?.accessToken;
    setSession(null);
    setNotifications([]);
    setUnreadCount(0);
    setActiveSection('overview');
    if (token) {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        token,
      }).catch(() => {});
    }
  };

  const handlePrimaryAction = () => {
    if (!session) {
      return;
    }
    const allowed = getNavigationForRole(session.user.role);
    if (
      session.user.role === 'admin' &&
      allowed.some((n) => n.id === 'staff')
    ) {
      setActiveSection('staff');
      return;
    }
    if (
      session.user.role === 'counselor' &&
      allowed.some((n) => n.id === 'planning')
    ) {
      setActiveSection('planning');
      return;
    }
    if (
      session.user.role === 'student' &&
      allowed.some((n) => n.id === 'studyReports')
    ) {
      setActiveSection('studyReports');
      return;
    }
    if (
      session.user.role === 'parent' &&
      allowed.some((n) => n.id === 'exams')
    ) {
      setActiveSection('exams');
      return;
    }
    setChangePwdOpen(true);
  };

  const handleChangePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!session) {
      return;
    }
    setPwdError(null);

    if (newPassword.length < 8) {
      setPwdError(t('auth.validation.passwordTooShort'));
      return;
    }

    setPwdSubmitting(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        token: session.accessToken,
        onUnauthorized: handleUnauthorized,
        body: {
          currentPassword,
          newPassword,
        },
      });
      setChangePwdOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      notify(t('auth.form.changePasswordSuccess'), 'success');
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.errorCode === 'INVALID_CURRENT_PASSWORD'
      ) {
        setPwdError(t('auth.validation.invalidCurrentPassword'));
      } else {
        setPwdError(t('states.errorDescription'));
      }
    } finally {
      setPwdSubmitting(false);
    }
  };

  if (!session) {
    return (
      <LoginPage
        onLoginSuccess={handleLoginSuccess}
        sessionExpiredBanner={sessionExpiredBanner}
      />
    );
  }

  return (
    <>
      <AppShell
        user={session.user}
        activeTheme={session.theme}
        activeSection={activeSection}
        onSectionChange={setActiveSection}
        primaryActionLabel={t(`workspace.${session.theme}.primaryCta`)}
        onPrimaryAction={handlePrimaryAction}
        onOpenChangePassword={() => {
          setPwdError(null);
          setChangePwdOpen(true);
        }}
        onSignOut={handleSignOut}
        notifications={notifications}
        unreadNotificationCount={unreadCount}
        onMarkNotificationRead={(id) => void handleMarkNotificationRead(id)}
        onMarkAllNotificationsRead={() => void handleMarkAllNotificationsRead()}
        onNavigateActionUrl={handleNavigateActionUrl}
        colorMode={colorMode}
        onCycleColorMode={handleCycleColorMode}
      >
        {activeSection === 'overview' &&
        (session.user.role === 'admin' ||
          session.user.role === 'supervisor') ? (
          <ManagementDashboardView
            token={session.accessToken}
            currentUser={session.user}
            onNavigate={setActiveSection}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'overview' && session.user.role === 'student' ? (
          <StudentPortalView
            token={session.accessToken}
            onNavigate={setActiveSection}
            onMarkNotificationRead={(id) => void handleMarkNotificationRead(id)}
            onMarkAllNotificationsRead={() =>
              void handleMarkAllNotificationsRead()
            }
            onNotificationsChanged={() => void loadNotifications()}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'overview' && session.user.role === 'parent' ? (
          <ParentPortalView
            token={session.accessToken}
            onNavigate={setActiveSection}
            onMarkNotificationRead={(id) => void handleMarkNotificationRead(id)}
            onMarkAllNotificationsRead={() =>
              void handleMarkAllNotificationsRead()
            }
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'students' &&
          (session.user.role === 'admin' ||
            session.user.role === 'supervisor') ? (
          <StudentsManagementView
            token={session.accessToken}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'counselors' &&
          (session.user.role === 'admin' ||
            session.user.role === 'supervisor') ? (
          <CounselorsAndAssignmentsView
            token={session.accessToken}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'planning' &&
          ['admin', 'supervisor', 'counselor', 'student'].includes(
            session.user.role,
          ) ? (
          <StudyPlanningView
            token={session.accessToken}
            onUnauthorized={handleUnauthorized}
            onQuickLogTask={(task) => {
              setPrefillStudyTask(task);
              setActiveSection('studyReports');
            }}
          />
        ) : activeSection === 'studyReports' &&
          ['admin', 'supervisor', 'counselor', 'student', 'parent'].includes(
            session.user.role,
          ) ? (
          <StudyReportsView
            token={session.accessToken}
            onUnauthorized={handleUnauthorized}
            prefillTask={prefillStudyTask}
            onConsumePrefillTask={() => setPrefillStudyTask(null)}
          />
        ) : activeSection === 'exams' &&
          ['admin', 'supervisor', 'counselor', 'student', 'parent'].includes(
            session.user.role,
          ) ? (
          <ExamsAndAnalysisView
            token={session.accessToken}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'counseling' &&
          ['admin', 'supervisor', 'counselor', 'parent'].includes(
            session.user.role,
          ) ? (
          <CounselingView
            token={session.accessToken}
            currentUser={session.user}
            notifications={notifications}
            onMarkNotificationRead={(id) => void handleMarkNotificationRead(id)}
            onMarkAllNotificationsRead={() =>
              void handleMarkAllNotificationsRead()
            }
            onNotificationsChanged={() => void loadNotifications()}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'finance' &&
          ['admin', 'parent', 'finance'].includes(session.user.role) ? (
          <FinanceView
            token={session.accessToken}
            onNotificationsChanged={() => void loadNotifications()}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'reports' &&
          ['admin', 'supervisor', 'counselor', 'finance'].includes(
            session.user.role,
          ) ? (
          <ReportsCenterView
            token={session.accessToken}
            currentUser={session.user}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'staff' &&
          (session.user.role === 'admin' ||
            session.user.role === 'supervisor') ? (
          <AccountLifecycleView
            token={session.accessToken}
            currentUser={session.user}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'settings' && session.user.role === 'admin' ? (
          <AuditLogsView
            token={session.accessToken}
            onUnauthorized={handleUnauthorized}
          />
        ) : activeSection === 'uiShowcase' ? (
          <UiShowcaseView activeTheme={session.theme} />
        ) : (
          <RoleWorkspaceView
            user={session.user}
            permissions={session.permissions}
            activeSection={activeSection}
          />
        )}
      </AppShell>

      <Dialog
        open={changePwdOpen}
        onClose={() => setChangePwdOpen(false)}
        title={t('auth.form.changePasswordTitle')}
        size="sm"
      >
        <form onSubmit={handleChangePassword} className="space-y-4">
          {pwdError && <InlineAlert tone="error" title={pwdError} />}
          <Input
            label={t('auth.form.currentPasswordLabel')}
            type="password"
            enablePasswordToggle
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
          />
          <Input
            label={t('auth.form.newPasswordLabel')}
            type="password"
            enablePasswordToggle
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setChangePwdOpen(false)}
              disabled={pwdSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={pwdSubmitting}>
              {t('auth.form.changePasswordSubmit')}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthenticatedWorkspace />
    </ToastProvider>
  );
}
