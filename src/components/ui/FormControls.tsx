import {Eye, EyeOff} from 'lucide-react';
import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import {t} from '../../lib/i18n';

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  error?: string;
  helperText?: string;
  required?: boolean;
  children: ReactNode;
}

export function FormField({
  label,
  htmlFor,
  error,
  helperText,
  required = false,
  children,
}: FormFieldProps) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={htmlFor}
        className="block text-sm font-medium text-[var(--text-primary)]"
      >
        <span>{label}</span>
        {required && (
          <span className="text-[var(--status-danger)] ms-1" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
          {error}
        </p>
      ) : helperText ? (
        <p className="text-xs text-[var(--text-muted)]">{helperText}</p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  enablePasswordToggle?: boolean;
}

export function Input({
  label,
  error,
  helperText,
  enablePasswordToggle = false,
  type = 'text',
  id,
  required,
  className = '',
  dir,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [showPassword, setShowPassword] = useState(false);

  const isPasswordField = type === 'password' && enablePasswordToggle;
  const resolvedType = isPasswordField
    ? showPassword
      ? 'text'
      : 'password'
    : type;

  const inputElement = (
    <div className="relative flex items-center">
      <input
        id={inputId}
        type={resolvedType}
        required={required}
        dir={dir}
        aria-invalid={Boolean(error) || undefined}
        className={[
          'w-full min-h-11 rounded-xl bg-[var(--bg-surface)] px-3.5 py-2 text-sm text-[var(--text-primary)]',
          'border transition-colors duration-150 placeholder:text-[var(--text-muted)]',
          'focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/20 focus:border-[var(--accent-primary)]',
          error
            ? 'border-[var(--status-danger)] focus:ring-[var(--status-danger)]/20 focus:border-[var(--status-danger)]'
            : 'border-[var(--border-strong)] hover:border-[var(--text-muted)]',
          isPasswordField ? 'pe-11' : '',
          dir === 'ltr' ? 'text-left' : 'text-right',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...props}
      />
      {isPasswordField && (
        <button
          type="button"
          onClick={() => setShowPassword((prev) => !prev)}
          aria-label={
            showPassword ? t('auth.form.hidePassword') : t('auth.form.showPassword')
          }
          className="absolute end-2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          {showPassword ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      )}
    </div>
  );

  if (!label) {
    return inputElement;
  }

  return (
    <FormField
      label={label}
      htmlFor={inputId}
      error={error}
      helperText={helperText}
      required={required}
    >
      {inputElement}
    </FormField>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  options: SelectOption[];
}

export function Select({
  label,
  error,
  helperText,
  options,
  id,
  required,
  className = '',
  ...props
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;

  const element = (
    <select
      id={selectId}
      required={required}
      aria-invalid={Boolean(error) || undefined}
      className={[
        'w-full min-h-11 rounded-xl bg-[var(--bg-surface)] px-3.5 py-2 text-sm text-[var(--text-primary)]',
        'border transition-colors duration-150 cursor-pointer',
        'focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/20 focus:border-[var(--accent-primary)]',
        error ? 'border-[var(--status-danger)]' : 'border-[var(--border-strong)]',
        className,
      ].join(' ')}
      {...props}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );

  if (!label) {
    return element;
  }

  return (
    <FormField
      label={label}
      htmlFor={selectId}
      error={error}
      helperText={helperText}
      required={required}
    >
      {element}
    </FormField>
  );
}

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export function Textarea({
  label,
  error,
  helperText,
  id,
  required,
  className = '',
  ...props
}: TextareaProps) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;

  const element = (
    <textarea
      id={textareaId}
      required={required}
      aria-invalid={Boolean(error) || undefined}
      className={[
        'w-full min-h-24 rounded-xl bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]',
        'border transition-colors duration-150 placeholder:text-[var(--text-muted)]',
        'focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/20 focus:border-[var(--accent-primary)]',
        error ? 'border-[var(--status-danger)]' : 'border-[var(--border-strong)]',
        className,
      ].join(' ')}
      {...props}
    />
  );

  if (!label) {
    return element;
  }

  return (
    <FormField
      label={label}
      htmlFor={textareaId}
      error={error}
      helperText={helperText}
      required={required}
    >
      {element}
    </FormField>
  );
}

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
}

export function Checkbox({
  label,
  id,
  className = '',
  ...props
}: CheckboxProps) {
  const generatedId = useId();
  const checkboxId = id ?? generatedId;

  return (
    <label
      htmlFor={checkboxId}
      className="inline-flex items-center gap-2.5 min-h-9 cursor-pointer select-none text-sm text-[var(--text-secondary)]"
    >
      <input
        id={checkboxId}
        type="checkbox"
        className={[
          'h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)] cursor-pointer',
          className,
        ].join(' ')}
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}
