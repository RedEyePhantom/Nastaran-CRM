import type {LogLevel} from '../config/env.ts';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /password|passcode|secret|token|authorization|cookie|set-cookie|hmac|database_url|pgpassword|encryption_key|credential/i;

function sanitizeStringValue(value: string): string {
  // Redact embedded credentials in URLs such as postgres://user:pass@host
  let cleaned = value.replace(
    /([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^:\s/@]+:)([^@\s]+)(@)/g,
    '$1[REDACTED]$3',
  );
  // Redact Bearer tokens if accidentally passed in metadata strings
  cleaned = cleaned.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]');
  return cleaned;
}

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (depth > 5) {
    return '[TRUNCATED]';
  }
  if (typeof value === 'string') {
    return sanitizeStringValue(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeStringValue(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeLogValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeLogValue(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  service: string;
  env: string;
  correlationId?: string;
  message: string;
  [key: string]: unknown;
}

export interface StructuredLogger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export function createStructuredLogger(options?: {
  level?: LogLevel;
  env?: string;
  service?: string;
  silent?: boolean;
  writer?: (line: string, level: LogLevel) => void;
}): StructuredLogger {
  const rawEnv = (options?.env ?? process.env.NODE_ENV ?? 'development').toLowerCase();
  const minLevel: LogLevel =
    options?.level ??
    ((process.env.LOG_LEVEL?.trim().toLowerCase() as LogLevel) || 'info');
  const threshold = LEVEL_PRIORITY[minLevel] ?? LEVEL_PRIORITY.info;
  const service = options?.service ?? 'nastaran-crm';
  const isSilent =
    options?.silent ??
    (process.env.LOG_SILENT === 'true' ||
      (rawEnv === 'test' && process.env.LOG_IN_TESTS !== 'true'));

  const writeLine =
    options?.writer ??
    ((line: string, level: LogLevel) => {
      if (level === 'error' || level === 'warn') {
        process.stderr.write(`${line}\n`);
      } else {
        process.stdout.write(`${line}\n`);
      }
    });

  const emit = (
    level: LogLevel,
    message: string,
    meta?: Record<string, unknown>,
  ): void => {
    if (isSilent || (LEVEL_PRIORITY[level] ?? 20) < threshold) {
      return;
    }

    const sanitizedMeta =
      meta && Object.keys(meta).length > 0
        ? (sanitizeLogValue(meta) as Record<string, unknown>)
        : {};

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      service,
      env: rawEnv,
      ...sanitizedMeta,
      message: sanitizeStringValue(message),
    };

    writeLine(JSON.stringify(entry), level);
  };

  return {
    debug: (message, meta) => emit('debug', message, meta),
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
  };
}

export const logger = createStructuredLogger();
