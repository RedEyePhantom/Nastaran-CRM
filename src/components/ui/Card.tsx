import type {HTMLAttributes, ReactNode} from 'react';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const paddingClasses = {
  none: '',
  sm: 'p-4',
  md: 'p-6',
  lg: 'p-7',
};

export function Card({
  children,
  padding = 'none',
  className = '',
  ...props
}: CardProps) {
  return (
    <section
      className={[
        'rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]',
        'shadow-[var(--shadow-surface)]',
        paddingClasses[padding],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </section>
  );
}

export function CardHeader({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={[
        'px-6 py-5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-4',
        className,
      ].join(' ')}
    >
      {children}
    </div>
  );
}

export function CardTitle({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <h2
      className={[
        'text-base font-semibold text-[var(--text-primary)] tracking-tight',
        className,
      ].join(' ')}
    >
      {children}
    </h2>
  );
}

export function CardDescription({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p className={['text-xs text-[var(--text-muted)] mt-1', className].join(' ')}>
      {children}
    </p>
  );
}

export function CardContent({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={['p-6', className].join(' ')}>{children}</div>;
}

export function CardFooter({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={[
        'px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/50 rounded-b-2xl flex items-center justify-end gap-3',
        className,
      ].join(' ')}
    >
      {children}
    </div>
  );
}
