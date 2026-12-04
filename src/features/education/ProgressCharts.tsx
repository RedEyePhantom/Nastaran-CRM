import {AlertTriangle, CheckCircle2, TrendingDown, TrendingUp} from 'lucide-react';
import {
  formatMinutesAsPersianDuration,
  formatPersianNumber,
} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {formatJalaliDate} from '../../lib/jalali';
import type {
  ExamTrendPoint,
  StudyProgressPoint,
  SubjectAnalyticsItem,
} from '../../types/foundation';

export function StudyProgressChart({
  series,
}: {
  series: StudyProgressPoint[];
}) {
  if (series.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-[var(--text-muted)]">
        {t('education.studyReports.chartEmpty')}
      </div>
    );
  }

  const maxMinutes = Math.max(
    60,
    ...series.map((p) => Math.max(p.actualMinutes, p.plannedMinutes)),
  );

  const chartWidth = 680;
  const chartHeight = 220;
  const padX = 28;
  const padTop = 20;
  const padBottom = 38;
  const plotHeight = chartHeight - padTop - padBottom;
  const slotWidth = (chartWidth - padX * 2) / Math.max(series.length, 1);
  const barWidth = Math.min(28, Math.max(10, slotWidth * 0.45));

  const completionPoints = series
    .map((point, index) => {
      const cx = padX + index * slotWidth + slotWidth / 2;
      const cy =
        padTop + plotHeight - (point.averageCompletionPercentage / 100) * plotHeight;
      return `${cx},${cy}`;
    })
    .join(' ');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-5">
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-xs bg-[var(--accent-primary)] inline-block" />
            <span>{t('education.studyReports.chartActualLegend')}</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-xs bg-[var(--border-strong)] inline-block" />
            <span>{t('education.studyReports.chartPlannedLegend')}</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-0.5 w-4 bg-[var(--status-success)] inline-block" />
            <span>{t('education.studyReports.chartCompletionLegend')}</span>
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full min-w-[460px] h-56 overflow-visible"
          role="img"
          aria-label={t('education.studyReports.chartTitle')}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotHeight * (1 - ratio);
            return (
              <line
                key={ratio}
                x1={padX}
                y1={y}
                x2={chartWidth - padX}
                y2={y}
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
              />
            );
          })}

          {series.map((point, index) => {
            const centerX = padX + index * slotWidth + slotWidth / 2;
            const plannedHeight = (point.plannedMinutes / maxMinutes) * plotHeight;
            const actualHeight = (point.actualMinutes / maxMinutes) * plotHeight;
            const plannedY = padTop + plotHeight - plannedHeight;
            const actualY = padTop + plotHeight - actualHeight;

            return (
              <g key={point.date}>
                {point.plannedMinutes > 0 && (
                  <rect
                    x={centerX - barWidth / 2 - 3}
                    y={plannedY}
                    width={barWidth}
                    height={Math.max(2, plannedHeight)}
                    rx={4}
                    fill="var(--border-strong)"
                    opacity={0.45}
                  >
                    <title>
                      {`${formatJalaliDate(point.date, 'short')} — ${formatMinutesAsPersianDuration(point.plannedMinutes)}`}
                    </title>
                  </rect>
                )}
                <rect
                  x={centerX - barWidth / 2 + (point.plannedMinutes > 0 ? 3 : 0)}
                  y={actualY}
                  width={barWidth}
                  height={Math.max(2, actualHeight)}
                  rx={4}
                  fill="var(--accent-primary)"
                  opacity={0.92}
                >
                  <title>
                    {`${formatJalaliDate(point.date, 'short')} — ${formatMinutesAsPersianDuration(point.actualMinutes)} (${t('education.common.percentValue', {value: formatPersianNumber(point.averageCompletionPercentage)})})`}
                  </title>
                </rect>
                <text
                  x={centerX}
                  y={chartHeight - 12}
                  textAnchor="middle"
                  className="fill-[var(--text-muted)] text-[10px]"
                >
                  {formatJalaliDate(point.date, 'short').slice(5)}
                </text>
              </g>
            );
          })}

          {series.length > 1 && (
            <polyline
              fill="none"
              stroke="var(--status-success)"
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={completionPoints}
            />
          )}

          {series.map((point, index) => {
            const cx = padX + index * slotWidth + slotWidth / 2;
            const cy =
              padTop +
              plotHeight -
              (point.averageCompletionPercentage / 100) * plotHeight;
            return (
              <circle
                key={`${point.date}-pt`}
                cx={cx}
                cy={cy}
                r={3.5}
                fill="var(--bg-surface)"
                stroke="var(--status-success)"
                strokeWidth={2}
              >
                <title>
                  {`${formatJalaliDate(point.date, 'short')} — ${t('education.common.percentValue', {value: formatPersianNumber(point.averageCompletionPercentage)})}`}
                </title>
              </circle>
            );
          })}
        </svg>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--border-subtle)] text-xs tabular-nums">
        {series.slice(-4).map((point) => (
          <div key={point.date} className="space-y-0.5">
            <p className="text-[var(--text-muted)]">
              {formatJalaliDate(point.date, 'short')}
            </p>
            <p className="font-semibold text-[var(--text-primary)]">
              {formatMinutesAsPersianDuration(point.actualMinutes)}
            </p>
            <p className="text-[var(--status-success)]">
              {t('education.common.percentValue', {
                value: formatPersianNumber(point.averageCompletionPercentage),
              })}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ExamTrendLineChart({
  trend,
}: {
  trend: ExamTrendPoint[];
}) {
  if (trend.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-[var(--text-muted)]">
        {t('education.exams.emptyAnalyticsDescription')}
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padX = 36;
  const padTop = 22;
  const padBottom = 38;
  const plotHeight = height - padTop - padBottom;
  const stepX =
    trend.length > 1 ? (width - padX * 2) / (trend.length - 1) : 0;

  const normalizePercentY = (pct: number) => {
    const clamped = Math.max(-33.33, Math.min(100, pct));
    const ratio = (clamped + 33.33) / 133.33;
    return padTop + plotHeight * (1 - ratio);
  };

  const points = trend
    .map((pt, idx) => {
      const x = trend.length === 1 ? width / 2 : padX + idx * stepX;
      const y = normalizePercentY(pt.overallPercentage);
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="space-y-4">
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[420px] h-52 overflow-visible"
          role="img"
          aria-label={t('education.exams.trendChartTitle')}
        >
          {[0, 25, 50, 75, 100].map((mark) => {
            const y = normalizePercentY(mark);
            return (
              <g key={mark}>
                <line
                  x1={padX}
                  y1={y}
                  x2={width - padX}
                  y2={y}
                  stroke="var(--border-subtle)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padX - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-[var(--text-muted)] text-[10px]"
                >
                  {formatPersianNumber(mark)}
                </text>
              </g>
            );
          })}

          {trend.length > 1 && (
            <polyline
              fill="none"
              stroke="var(--accent-primary)"
              strokeWidth={2.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={points}
            />
          )}

          {trend.map((pt, idx) => {
            const x = trend.length === 1 ? width / 2 : padX + idx * stepX;
            const y = normalizePercentY(pt.overallPercentage);
            return (
              <g key={pt.examId}>
                <circle
                  cx={x}
                  cy={y}
                  r={5}
                  fill="var(--bg-surface)"
                  stroke="var(--accent-primary)"
                  strokeWidth={2.5}
                >
                  <title>
                    {`${pt.examTitle} (${formatJalaliDate(pt.examDate, 'short')}) — ${t('education.common.percentValue', {value: formatPersianNumber(pt.overallPercentage)})}`}
                  </title>
                </circle>
                <text
                  x={x}
                  y={y - 10}
                  textAnchor="middle"
                  className="fill-[var(--text-primary)] text-[10px] font-semibold"
                >
                  {t('education.common.percentValue', {
                    value: formatPersianNumber(pt.overallPercentage),
                  })}
                </text>
                <text
                  x={x}
                  y={height - 12}
                  textAnchor="middle"
                  className="fill-[var(--text-muted)] text-[10px]"
                >
                  {formatJalaliDate(pt.examDate, 'short')}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
        {trend.map((pt) => (
          <div
            key={pt.examId}
            className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
          >
            <div>
              <span className="font-semibold text-[var(--text-primary)]">
                {pt.examTitle}
              </span>
              <span className="text-[var(--text-muted)] ms-2">
                {pt.examProvider} · {formatJalaliDate(pt.examDate, 'short')}
              </span>
            </div>
            <div className="flex items-center gap-4">
              <span className="font-semibold text-[var(--accent-primary)]">
                {t('education.common.percentValue', {
                  value: formatPersianNumber(pt.overallPercentage),
                })}
              </span>
              {pt.tScore !== null && (
                <span className="text-[var(--text-secondary)]">
                  {t('education.exams.columns.tScore')}: {formatPersianNumber(pt.tScore)}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SubjectMasteryChart({
  subjects,
}: {
  subjects: SubjectAnalyticsItem[];
}) {
  if (subjects.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-[var(--text-muted)]">
        {t('education.exams.emptyAnalyticsDescription')}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {subjects.map((item) => {
        const barWidth = Math.max(4, Math.min(100, Math.round(item.latestPercentage)));
        return (
          <div key={item.subjectId} className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                {item.isWeakLatest ? (
                  <AlertTriangle
                    className="h-3.5 w-3.5 text-[var(--status-warning)] shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="font-semibold text-[var(--text-primary)]">
                  {t(`education.subjects.${item.subjectCode}`)}
                </span>
                <span
                  className={
                    item.isWeakLatest
                      ? 'text-[var(--status-warning)] font-medium'
                      : 'text-[var(--status-success)]'
                  }
                >
                  {item.isWeakLatest
                    ? t('education.exams.weakSubjectBadge')
                    : t('education.exams.strongSubjectBadge')}
                </span>
              </div>

              <div className="flex items-center gap-3 tabular-nums text-[var(--text-muted)]">
                <span>
                  {t('education.exams.studyHoursLabel', {
                    duration: formatMinutesAsPersianDuration(item.totalStudyMinutes),
                  })}
                </span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {t('education.common.percentValue', {
                    value: formatPersianNumber(item.latestPercentage),
                  })}
                </span>
              </div>
            </div>

            <div className="h-2.5 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${barWidth}%`,
                  backgroundColor: item.isWeakLatest
                    ? 'var(--status-warning)'
                    : 'var(--accent-primary)',
                }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
              <span className="inline-flex items-center gap-1">
                {item.deltaPercentage === null ? (
                  <span>{t('education.exams.deltaFirst')}</span>
                ) : item.deltaPercentage >= 0 ? (
                  <>
                    <TrendingUp
                      className="h-3 w-3 text-[var(--status-success)]"
                      aria-hidden="true"
                    />
                    <span className="text-[var(--status-success)]">
                      {t('education.exams.deltaPositive', {
                        delta: formatPersianNumber(item.deltaPercentage),
                      })}
                    </span>
                  </>
                ) : (
                  <>
                    <TrendingDown
                      className="h-3 w-3 text-[var(--status-danger)]"
                      aria-hidden="true"
                    />
                    <span className="text-[var(--status-danger)]">
                      {t('education.exams.deltaNegative', {
                        delta: formatPersianNumber(item.deltaPercentage),
                      })}
                    </span>
                  </>
                )}
              </span>

              {item.latestTScore !== null && (
                <span>
                  {t('education.exams.columns.tScore')}:{' '}
                  {formatPersianNumber(item.latestTScore)}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
