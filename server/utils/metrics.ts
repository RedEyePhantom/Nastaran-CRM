import crypto from 'node:crypto';
import type {NextFunction, Request, Response} from 'express';

const DURATION_BUCKETS_MS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000] as const;

function escapePromLabel(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/"/g, '\\"');
}

function normalizeRouteLabel(req: Request): string {
  const raw = req.baseUrl
    ? `${req.baseUrl}${req.route?.path ?? ''}`
    : req.path || '/';
  // Collapse UUIDs and numeric IDs to keep Prometheus label cardinality bounded
  return raw
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      ':id',
    )
    .replace(/\/\d+(?=\/|$)/g, '/:num');
}

function timingSafeTokenMatch(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function isPrivateOrLoopbackIp(rawIp: string | undefined): boolean {
  if (!rawIp) {
    return false;
  }
  const ip = rawIp.trim().replace(/^::ffff:/, '');
  if (ip === '127.0.0.1' || ip === '::1') {
    return true;
  }
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) {
    return true;
  }
  const match172 = /^172\.(\d+)\./.exec(ip);
  if (match172) {
    const secondOctet = Number.parseInt(match172[1], 10);
    return secondOctet >= 16 && secondOctet <= 31;
  }
  return false;
}

export function isMetricsAuthorized(
  req: Request,
  configuredToken: string | null,
  isProduction: boolean,
): boolean {
  if (configuredToken) {
    const authHeader = req.headers.authorization;
    const bearer =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
    const customHeader =
      typeof req.headers['x-metrics-token'] === 'string'
        ? req.headers['x-metrics-token'].trim()
        : '';

    const candidate = bearer || customHeader;
    if (!candidate) {
      return false;
    }
    return timingSafeTokenMatch(candidate, configuredToken);
  }

  if (isProduction) {
    return isPrivateOrLoopbackIp(req.ip || req.socket.remoteAddress);
  }

  return true;
}

export class MetricsRegistry {
  private readonly requestCounts = new Map<string, number>();
  private readonly durationBucketCounts = new Array<number>(
    DURATION_BUCKETS_MS.length + 1,
  ).fill(0);
  private durationSumMs = 0;
  private durationTotalCount = 0;
  private authFailuresTotal = 0;
  private rateLimitedTotal = 0;
  private dbReadyGauge = 0;

  public setDbReady(ready: boolean): void {
    this.dbReadyGauge = ready ? 1 : 0;
  }

  public recordRequest(
    method: string,
    route: string,
    statusCode: number,
    durationMs: number,
  ): void {
    const statusClass = `${Math.floor(statusCode / 100)}xx`;
    const key = `${method.toUpperCase()}|${route}|${statusClass}`;
    this.requestCounts.set(key, (this.requestCounts.get(key) ?? 0) + 1);

    this.durationSumMs += durationMs;
    this.durationTotalCount += 1;
    let placed = false;
    for (let i = 0; i < DURATION_BUCKETS_MS.length; i += 1) {
      if (durationMs <= DURATION_BUCKETS_MS[i]) {
        this.durationBucketCounts[i] += 1;
        placed = true;
        break;
      }
    }
    if (!placed) {
      this.durationBucketCounts[DURATION_BUCKETS_MS.length] += 1;
    }

    if (
      route.startsWith('/api/auth') &&
      (statusCode === 401 || statusCode === 403)
    ) {
      this.authFailuresTotal += 1;
    }
    if (statusCode === 429) {
      this.rateLimitedTotal += 1;
    }
  }

  public renderPrometheusText(): string {
    const mem = process.memoryUsage();
    const lines: string[] = [
      '# HELP nastaran_http_requests_total Total HTTP requests handled by NASTARAN CRM',
      '# TYPE nastaran_http_requests_total counter',
    ];

    const sortedKeys = [...this.requestCounts.keys()].sort();
    for (const key of sortedKeys) {
      const [method, route, statusClass] = key.split('|');
      const count = this.requestCounts.get(key) ?? 0;
      lines.push(
        `nastaran_http_requests_total{method="${escapePromLabel(method)}",route="${escapePromLabel(route)}",status_class="${escapePromLabel(statusClass)}"} ${count}`,
      );
    }

    lines.push(
      '# HELP nastaran_http_request_duration_ms HTTP request duration in milliseconds',
      '# TYPE nastaran_http_request_duration_ms histogram',
    );
    let cumulative = 0;
    for (let i = 0; i < DURATION_BUCKETS_MS.length; i += 1) {
      cumulative += this.durationBucketCounts[i];
      lines.push(
        `nastaran_http_request_duration_ms_bucket{le="${DURATION_BUCKETS_MS[i]}"} ${cumulative}`,
      );
    }
    cumulative += this.durationBucketCounts[DURATION_BUCKETS_MS.length];
    lines.push(`nastaran_http_request_duration_ms_bucket{le="+Inf"} ${cumulative}`);
    lines.push(
      `nastaran_http_request_duration_ms_sum ${Number(this.durationSumMs.toFixed(3))}`,
    );
    lines.push(
      `nastaran_http_request_duration_ms_count ${this.durationTotalCount}`,
    );

    lines.push(
      '# HELP nastaran_auth_failures_total Failed authentication attempts on /api/auth',
      '# TYPE nastaran_auth_failures_total counter',
      `nastaran_auth_failures_total ${this.authFailuresTotal}`,
      '# HELP nastaran_rate_limited_total Requests rejected with HTTP 429',
      '# TYPE nastaran_rate_limited_total counter',
      `nastaran_rate_limited_total ${this.rateLimitedTotal}`,
      '# HELP nastaran_db_ready Database readiness status (1 = ready, 0 = degraded)',
      '# TYPE nastaran_db_ready gauge',
      `nastaran_db_ready ${this.dbReadyGauge}`,
      '# HELP nastaran_process_uptime_seconds Process uptime in seconds',
      '# TYPE nastaran_process_uptime_seconds gauge',
      `nastaran_process_uptime_seconds ${Math.floor(process.uptime())}`,
      '# HELP nastaran_process_resident_memory_bytes Process resident set size in bytes',
      '# TYPE nastaran_process_resident_memory_bytes gauge',
      `nastaran_process_resident_memory_bytes ${mem.rss}`,
      '# HELP nastaran_process_heap_used_bytes V8 heap used in bytes',
      '# TYPE nastaran_process_heap_used_bytes gauge',
      `nastaran_process_heap_used_bytes ${mem.heapUsed}`,
    );

    return `${lines.join('\n')}\n`;
  }

  public createMiddleware() {
    return (req: Request, res: Response, next: NextFunction): void => {
      const startNs = process.hrtime.bigint();
      res.on('finish', () => {
        const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
        const routeLabel = normalizeRouteLabel(req);
        this.recordRequest(req.method, routeLabel, res.statusCode, elapsedMs);
      });
      next();
    };
  }
}
