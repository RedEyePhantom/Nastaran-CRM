import {useState, type FormEvent} from 'react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  InlineAlert,
  Input,
  LoadingSkeleton,
  Select,
  useToast,
} from '../../components/ui';
import {formatCurrency, formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate} from '../../lib/jalali';
import type {ThemeKey} from '../../types/foundation';

export interface UiShowcaseViewProps {
  activeTheme: ThemeKey;
}

export function UiShowcaseView({activeTheme}: UiShowcaseViewProps) {
  const {notify} = useToast();
  const [sampleTitle, setSampleTitle] = useState('');
  const [sampleTrack, setSampleTrack] = useState('experimental');
  const [notifyParent, setNotifyParent] = useState(true);
  const [sampleError, setSampleError] = useState<string | undefined>();
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleSampleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (sampleTitle.trim().length < 4) {
      setSampleError(t('workspace.showcase.sampleFieldError'));
      return;
    }
    setSampleError(undefined);
    notify(t('states.successSaved'), 'success');
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
          {t('workspace.showcase.pageTitle')}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {t('workspace.showcase.pageSubtitle')}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            {t('workspace.showcase.tokensSection')} ·{' '}
            {t(`navigation.themes.${activeTheme}`)}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs">
              <div className="h-6 w-full rounded-md bg-[var(--bg-canvas)] border border-[var(--border-strong)] mb-2" />
              <span className="text-[var(--text-muted)]">bg-canvas</span>
            </div>
            <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
              <div className="h-6 w-full rounded-md bg-[var(--bg-sidebar)] mb-2" />
              <span className="text-[var(--text-muted)]">bg-sidebar</span>
            </div>
            <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
              <div className="h-6 w-full rounded-md bg-[var(--accent-primary)] mb-2" />
              <span className="text-[var(--text-muted)]">accent-primary</span>
            </div>
            <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
              <div className="h-6 w-full rounded-md bg-[var(--accent-secondary)] mb-2" />
              <span className="text-[var(--text-muted)]">accent-secondary</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('workspace.showcase.buttonsSection')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <Button variant="primary">{t('workspace.showcase.btnPrimary')}</Button>
            <Button variant="secondary">{t('workspace.showcase.btnSecondary')}</Button>
            <Button variant="ghost">{t('workspace.showcase.btnGhost')}</Button>
            <Button variant="danger">{t('workspace.showcase.btnDanger')}</Button>
            <Button variant="primary" loading>
              {t('workspace.showcase.btnLoading')}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('workspace.showcase.dialogsSection')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => setModalOpen(true)}>
              {t('workspace.showcase.openModal')}
            </Button>
            <Button variant="danger" onClick={() => setConfirmOpen(true)}>
              {t('workspace.showcase.openConfirm')}
            </Button>
            <Button
              variant="primary"
              onClick={() => notify(t('states.successSaved'), 'success')}
            >
              {t('workspace.showcase.triggerToast')}
            </Button>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('workspace.showcase.formsSection')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSampleSubmit} noValidate className="space-y-4">
              <Input
                label={t('workspace.showcase.sampleFieldLabel')}
                placeholder={t('workspace.showcase.sampleFieldPlaceholder')}
                helperText={t('workspace.showcase.sampleFieldHelper')}
                value={sampleTitle}
                onChange={(event) => setSampleTitle(event.target.value)}
                error={sampleError}
                required
              />
              <Select
                label={t('workspace.showcase.sampleSelectLabel')}
                value={sampleTrack}
                onChange={(event) => setSampleTrack(event.target.value)}
                options={[
                  {value: 'experimental', label: t('workspace.showcase.gradeG12')},
                  {value: 'math', label: t('workspace.showcase.gradeG11')},
                ]}
              />
              <Checkbox
                label={t('workspace.showcase.sampleCheckboxLabel')}
                checked={notifyParent}
                onChange={(event) => setNotifyParent(event.target.checked)}
              />
              <Button type="submit" variant="primary">
                {t('workspace.showcase.validateFormBtn')}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('workspace.showcase.formattersSection')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)]">
                {t('workspace.showcase.jalaliLabel')}
              </span>
              <span className="font-semibold tabular-nums">
                {formatJalaliDate(new Date(), 'weekday')}
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)]">
                {t('workspace.showcase.currencyLabel')}
              </span>
              <span className="font-semibold tabular-nums">
                {formatCurrency(450000000, 'IRT')} ({formatPersianNumber(450000000)}{' '}
                {t('common.currency.rial')})
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[var(--text-muted)]">
                {t('workspace.showcase.phoneLabel')}
              </span>
              <bdi dir="ltr" className="font-semibold tabular-nums">
                +98 912 345 6789
              </bdi>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('workspace.showcase.statesSection')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <InlineAlert tone="success" title={t('states.successSaved')} />
            <InlineAlert tone="info" title={t('workspace.shared.phase2BannerTitle')} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-2">
            <div className="rounded-xl border border-[var(--border-subtle)] p-4">
              <LoadingSkeleton rows={3} />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)]">
              <EmptyState onAction={() => notify(t('states.successSaved'), 'info')} />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)]">
              <ErrorState onRetry={() => notify(t('states.successSaved'), 'success')} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('workspace.showcase.openModal')}
      >
        <p className="text-sm text-[var(--text-secondary)]">
          {t('workspace.shared.phase2BannerDescription')}
        </p>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          notify(t('states.successSaved'), 'success');
        }}
        title={t('states.confirmDeleteTitle')}
        description={t('states.confirmDeleteDescription')}
        confirmLabel={t('states.confirmDeleteAction')}
      />
    </div>
  );
}
