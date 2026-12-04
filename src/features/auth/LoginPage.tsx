import {
  ArrowLeft,
  BookOpenCheck,
  KeyRound,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {motion} from 'motion/react';
import {useEffect, useState, type FormEvent} from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  InlineAlert,
  Input,
  LoadingSkeleton,
} from '../../components/ui';
import {ApiRequestError, apiFetch} from '../../lib/apiClient';
import {t} from '../../lib/i18n';
import type {AuthSession} from '../../types/foundation';

export interface LoginPageProps {
  onLoginSuccess: (session: AuthSession) => void;
  sessionExpiredBanner?: boolean;
}

function mapAuthErrorToMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    switch (error.errorCode) {
      case 'INVALID_CREDENTIALS':
        return t('auth.validation.invalidCredentials');
      case 'ACCOUNT_SUSPENDED':
        return t('auth.validation.accountSuspended');
      case 'ACCOUNT_LOCKED':
        return t('auth.validation.accountLocked');
      case 'RATE_LIMITED':
        return t('auth.validation.rateLimited');
      case 'INVALID_BOOTSTRAP_PASSCODE':
        return t('auth.validation.invalidBootstrapPasscode');
      case 'INVALID_OR_EXPIRED_RESET_TOKEN':
        return t('auth.recovery.resetError');
      default:
        return t('states.errorDescription');
    }
  }
  return t('states.errorDescription');
}

export function LoginPage({
  onLoginSuccess,
  sessionExpiredBanner = false,
}: LoginPageProps) {
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [passcodeRequired, setPasscodeRequired] = useState(false);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    identifier?: string;
    password?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(
    sessionExpiredBanner ? t('auth.validation.sessionExpired') : null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  /* First-run Admin Bootstrap state */
  const [adminFirstName, setAdminFirstName] = useState('');
  const [adminLastName, setAdminLastName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');

  /* Password Recovery state */
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState<'request' | 'reset'>(
    'request',
  );
  const [recoveryPhone, setRecoveryPhone] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | undefined>();
  const [recoverySubmitting, setRecoverySubmitting] = useState(false);
  const [recoveryDoneMessage, setRecoveryDoneMessage] = useState<string | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    apiFetch<{needsSetup: boolean; passcodeRequired: boolean}>(
      '/api/auth/bootstrap-status',
    )
      .then((res) => {
        if (!active) {
          return;
        }
        setNeedsSetup(res.needsSetup);
        setPasscodeRequired(res.passcodeRequired);
      })
      .catch(() => {
        if (active) {
          setNeedsSetup(false);
        }
      })
      .finally(() => {
        if (active) {
          setBootstrapLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const validateLogin = (): boolean => {
    const errors: {identifier?: string; password?: string} = {};
    const trimmedId = identifier.trim();

    if (!trimmedId) {
      errors.identifier = t('auth.validation.identifierRequired');
    } else if (trimmedId.length < 3) {
      errors.identifier = t('auth.validation.identifierInvalid');
    }

    if (!password) {
      errors.password = t('auth.validation.passwordRequired');
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleLoginSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!validateLogin()) {
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await apiFetch<AuthSession>('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: identifier.trim(),
          password,
          rememberMe,
        },
      });
      onLoginSuccess(session);
    } catch (error) {
      setFormError(mapAuthErrorToMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBootstrapSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (adminPassword.length < 8) {
      setFormError(t('auth.validation.passwordTooShort'));
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await apiFetch<AuthSession>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: {
          firstName: adminFirstName.trim(),
          lastName: adminLastName.trim(),
          username: adminUsername.trim(),
          phone: adminPhone.trim(),
          password: adminPassword,
          ...(passcodeRequired ? {bootstrapPasscode} : {}),
        },
      });
      onLoginSuccess(session);
    } catch (error) {
      setFormError(mapAuthErrorToMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (event: FormEvent) => {
    event.preventDefault();
    setRecoveryError(undefined);

    if (recoveryMode === 'request') {
      const cleaned = recoveryPhone.trim();
      if (!/^09\d{9}$/.test(cleaned)) {
        setRecoveryError(t('auth.recovery.phoneError'));
        return;
      }

      setRecoverySubmitting(true);
      try {
        await apiFetch('/api/auth/forgot-password', {
          method: 'POST',
          body: {phone: cleaned},
        });
        setRecoveryDoneMessage(t('auth.recovery.successBody'));
      } catch (error) {
        setRecoveryError(mapAuthErrorToMessage(error));
      } finally {
        setRecoverySubmitting(false);
      }
      return;
    }

    if (resetNewPassword.length < 8) {
      setRecoveryError(t('auth.validation.passwordTooShort'));
      return;
    }

    setRecoverySubmitting(true);
    try {
      await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: {
          resetToken: resetToken.trim(),
          newPassword: resetNewPassword,
        },
      });
      setRecoveryDoneMessage(t('auth.recovery.resetSuccess'));
    } catch (error) {
      setRecoveryError(mapAuthErrorToMessage(error));
    } finally {
      setRecoverySubmitting(false);
    }
  };

  const openRecovery = () => {
    setRecoveryMode('request');
    setRecoveryPhone('');
    setResetToken('');
    setResetNewPassword('');
    setRecoveryError(undefined);
    setRecoveryDoneMessage(null);
    setRecoveryOpen(true);
  };

  return (
    <div
      data-theme="admin"
      className="min-h-screen grid lg:grid-cols-12 bg-[var(--bg-canvas)] text-[var(--text-primary)]"
    >
      <main className="lg:col-span-5 flex flex-col justify-between px-6 py-8 sm:px-12 lg:px-14 xl:px-16 bg-[var(--bg-surface)] border-e border-[var(--border-subtle)]">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#0f172a] text-[#b4925a] flex items-center justify-center shrink-0">
              <BookOpenCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
                {t('common.app.brandName')}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t('common.app.brandFull')}
              </p>
            </div>
          </div>
        </div>

        <motion.div
          initial={{opacity: 0, y: 12}}
          animate={{opacity: 1, y: 0}}
          transition={{duration: 0.4, ease: [0.16, 1, 0.3, 1]}}
          className="w-full max-w-md mx-auto my-10 space-y-6"
        >
          {bootstrapLoading ? (
            <LoadingSkeleton rows={4} />
          ) : needsSetup ? (
            <>
              <div className="space-y-2">
                <h1 className="text-2xl font-bold text-[var(--text-primary)]">
                  {t('auth.bootstrap.title')}
                </h1>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  {t('auth.bootstrap.subtitle')}
                </p>
              </div>

              {formError && <InlineAlert tone="error" title={formError} />}

              <form onSubmit={handleBootstrapSubmit} noValidate className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label={t('auth.bootstrap.firstNameLabel')}
                    value={adminFirstName}
                    onChange={(event) => setAdminFirstName(event.target.value)}
                    required
                  />
                  <Input
                    label={t('auth.bootstrap.lastNameLabel')}
                    value={adminLastName}
                    onChange={(event) => setAdminLastName(event.target.value)}
                    required
                  />
                </div>
                <Input
                  label={t('auth.bootstrap.usernameLabel')}
                  value={adminUsername}
                  onChange={(event) => setAdminUsername(event.target.value)}
                  dir="ltr"
                  placeholder="admin"
                  required
                />
                <Input
                  label={t('auth.bootstrap.phoneLabel')}
                  value={adminPhone}
                  onChange={(event) => setAdminPhone(event.target.value)}
                  dir="ltr"
                  placeholder="09123456789"
                  required
                />
                <Input
                  label={t('auth.bootstrap.passwordLabel')}
                  type="password"
                  enablePasswordToggle
                  value={adminPassword}
                  onChange={(event) => setAdminPassword(event.target.value)}
                  required
                />
                {passcodeRequired && (
                  <Input
                    label={t('auth.bootstrap.passcodeLabel')}
                    type="password"
                    enablePasswordToggle
                    value={bootstrapPasscode}
                    onChange={(event) => setBootstrapPasscode(event.target.value)}
                    required
                  />
                )}
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={isSubmitting}
                  icon={<UserPlus className="h-4 w-4" />}
                >
                  {t('auth.bootstrap.submit')}
                </Button>
              </form>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                  {t('auth.form.title')}
                </h1>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  {t('auth.form.subtitle')}
                </p>
              </div>

              {formError && <InlineAlert tone="error" title={formError} />}

              <form onSubmit={handleLoginSubmit} noValidate className="space-y-5">
                <Input
                  label={t('auth.form.identifierLabel')}
                  placeholder={t('auth.form.identifierPlaceholder')}
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  error={fieldErrors.identifier}
                  dir="ltr"
                  autoComplete="username"
                  required
                />

                <Input
                  label={t('auth.form.passwordLabel')}
                  placeholder={t('auth.form.passwordPlaceholder')}
                  type="password"
                  enablePasswordToggle
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  error={fieldErrors.password}
                  autoComplete="current-password"
                  required
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Checkbox
                    label={t('auth.form.rememberMe')}
                    checked={rememberMe}
                    onChange={(event) => setRememberMe(event.target.checked)}
                  />

                  <button
                    type="button"
                    onClick={openRecovery}
                    className="text-xs font-medium text-[var(--accent-primary)] hover:underline underline-offset-4 cursor-pointer"
                  >
                    {t('auth.form.forgotPassword')}
                  </button>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={isSubmitting}
                  icon={<ArrowLeft className="h-4 w-4" />}
                >
                  {isSubmitting
                    ? t('auth.form.submitting')
                    : t('auth.form.submit')}
                </Button>
              </form>
            </>
          )}
        </motion.div>

        <footer className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)] pt-4 border-t border-[var(--border-subtle)]">
          <span>{t('common.app.copyright')}</span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#b4925a]" aria-hidden="true" />
            <span>{t('common.app.brandName')}</span>
          </span>
        </footer>
      </main>

      <aside className="hidden lg:flex lg:col-span-7 relative overflow-hidden bg-[#0f172a]">
        {!imageFailed ? (
          <img
            src="/src/assets/images/login_sanctuary_hero_1796170194592.jpg"
            alt={t('common.app.brandFull')}
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-[#0f172a] via-[#1e293b] to-[#3b2f1e]"
          />
        )}

        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-slate-950/20"
        />

        <div className="relative z-10 flex flex-col justify-between p-14 xl:p-16 text-white w-full">
          <div className="text-xs font-medium text-[#e6cfab] tracking-wide">
            {t('auth.hero.eyebrow')}
          </div>

          <div className="max-w-xl space-y-6">
            <h2 className="text-3xl xl:text-4xl font-bold leading-snug text-white">
              {t('auth.hero.headline')}
            </h2>
            <p className="text-base text-slate-200/95 leading-loose">
              {t('auth.hero.quote')}
            </p>
            <div className="pt-4 border-t border-white/15 text-xs text-slate-300">
              {t('auth.hero.caption')}
            </div>
          </div>
        </div>
      </aside>

      <Dialog
        open={recoveryOpen}
        onClose={() => setRecoveryOpen(false)}
        title={t('auth.recovery.title')}
        description={t('auth.recovery.description')}
        size="sm"
      >
        {recoveryDoneMessage ? (
          <div className="space-y-5">
            <InlineAlert tone="success" title={recoveryDoneMessage} />
            <Button
              variant="primary"
              fullWidth
              onClick={() => setRecoveryOpen(false)}
            >
              {t('auth.recovery.backToLogin')}
            </Button>
          </div>
        ) : (
          <form onSubmit={handleRecoverySubmit} noValidate className="space-y-4">
            {recoveryError && <InlineAlert tone="error" title={recoveryError} />}

            {recoveryMode === 'request' ? (
              <Input
                label={t('auth.recovery.phoneLabel')}
                placeholder={t('auth.recovery.phonePlaceholder')}
                value={recoveryPhone}
                onChange={(event) => setRecoveryPhone(event.target.value)}
                dir="ltr"
                required
              />
            ) : (
              <>
                <Input
                  label={t('auth.recovery.tokenLabel')}
                  value={resetToken}
                  onChange={(event) => setResetToken(event.target.value)}
                  dir="ltr"
                  required
                />
                <Input
                  label={t('auth.recovery.newPasswordLabel')}
                  type="password"
                  enablePasswordToggle
                  value={resetNewPassword}
                  onChange={(event) => setResetNewPassword(event.target.value)}
                  required
                />
              </>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setRecoveryError(undefined);
                  setRecoveryMode((prev) =>
                    prev === 'request' ? 'reset' : 'request',
                  );
                }}
                className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                {t('auth.recovery.haveTokenToggle')}
              </button>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  onClick={() => setRecoveryOpen(false)}
                  disabled={recoverySubmitting}
                >
                  {t('actions.cancel')}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={recoverySubmitting}
                  icon={<KeyRound className="h-4 w-4" />}
                >
                  {recoveryMode === 'request'
                    ? t('auth.recovery.submit')
                    : t('auth.recovery.resetSubmit')}
                </Button>
              </div>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
