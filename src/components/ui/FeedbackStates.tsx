import {
  AlertCircle,
  CheckCircle2,
  Inbox,
  Info,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import {t} from '../../lib/i18n';
import {Button} from './Button';

export type AlertTone = 'success' | 'error' | 'warning' | 'info';

const toneStyles: Record<AlertTone, string> = {
  success:
    'bg-[var(--status-success-bg)] text-[var(--status-success)] border-[var(--status-success)]/20',
  error:
    'bg-[var(--status-danger-bg)] text-[var(--status-danger)] border-[var(--status-danger)]/20',
  warning:
    'bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning)]/20',
  info: 'bg-[var(--status-info-bg)] text-[var(--status-info)] border-[var(--status-info)]/20',
};

function ToneIcon({tone}: {tone: AlertTone}) {
  if (tone === 'success') {
    return <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  if (tone === 'error' || tone === 'warning') {
    return <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  return <Info className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

export function InlineAlert({
  tone,
  title,
  description,
  className = '',
}: {
  tone: AlertTone;
  title: string;
  description?: string;
  className?: string;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={[
        'rounded-xl border px-4 py-3.5 flex items-start gap-3',
        toneStyles[tone],
        className,
      ].join(' ')}
    >
      <div className="mt-0.5">
        <ToneIcon tone={tone} />
      </div>
      <div className="space-y-0.5 text-sm">
        <p className="font-semibold">{title}</p>
        {description && <p className="text-xs opacity-90">{description}</p>}
      </div>
    </div>
  );
}

export function LoadingSkeleton({rows = 4}: {rows?: number}) {
  return (
    <div
      className="space-y-3 py-4"
      aria-busy="true"
      aria-label={t('states.loadingTitle')}
    >
      {Array.from({length: rows}).map((_, index) => (
        <div
          key={index}
          className="h-11 w-full rounded-xl bg-[var(--bg-surface-subtle)] animate-pulse"
        />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6">
      <div className="h-12 w-12 rounded-2xl bg-[var(--bg-surface-subtle)] text-[var(--text-muted)] flex items-center justify-center mb-4">
        <Inbox className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
        {title ?? t('states.emptyTitle')}
      </h3>
      <p className="text-xs text-[var(--text-muted)] max-w-md mt-1.5 leading-relaxed">
        {description ?? t('states.emptyDescription')}
      </p>
      {onAction && (
        <div className="mt-5">
          <Button variant="secondary" size="sm" onClick={onAction}>
            {actionLabel ?? t('states.emptyAction')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function ErrorState({
  title,
  description,
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center text-center py-12 px-6"
    >
      <div className="h-12 w-12 rounded-2xl bg-[var(--status-danger-bg)] text-[var(--status-danger)] flex items-center justify-center mb-4">
        <AlertCircle className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
        {title ?? t('states.errorTitle')}
      </h3>
      <p className="text-xs text-[var(--text-muted)] max-w-md mt-1.5 leading-relaxed">
        {description ?? t('states.errorDescription')}
      </p>
      {onRetry && (
        <div className="mt-5">
          <Button
            variant="secondary"
            size="sm"
            onClick={onRetry}
            icon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            {t('actions.retry')}
          </Button>
        </div>
      )}
    </div>
  );
}

interface ToastItem {
  id: number;
  tone: AlertTone;
  message: string;
}

interface ToastContextValue {
  notify: (message: string, tone?: AlertTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({children}: {children: ReactNode}) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback((message: string, tone: AlertTone = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, {id, tone, message}]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4000);
  }, []);

  return (
    <ToastContext.Provider value={{notify}}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 left-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            className={[
              'pointer-events-auto rounded-xl border px-4 py-3 shadow-[var(--shadow-elevated)] flex items-center justify-between gap-3 bg-[var(--bg-surface)]',
              toneStyles[item.tone],
            ].join(' ')}
          >
            <div className="flex items-center gap-2.5 text-xs font-medium">
              <ToneIcon tone={item.tone} />
              <span>{item.message}</span>
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label={t('actions.close')}
              className="p-1 rounded-md hover:bg-black/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      notify: () => {},
    };
  }
  return ctx;
}
