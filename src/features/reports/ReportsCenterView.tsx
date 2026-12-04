import {
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  RefreshCw,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  EmptyState,
  ErrorState,
  InlineAlert,
  Input,
  LoadingSkeleton,
  Select,
  useToast,
  type DataTableColumn,
} from '../../components/ui';
import {
  ApiRequestError,
  apiDownloadBlob,
  apiFetch,
} from '../../lib/apiClient';
import {formatCurrency, formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {
  formatJalaliNumeric,
  getJalaliDatePresetRange,
  jalaliToGregorianIso,
  parseJalaliDateString,
} from '../../lib/jalali';
import type {
  AnyReportResponse,
  AsyncVisualState,
  AuthenticatedUser,
  CounselorsReportResponse,
  ExamAnalyticsReportResponse,
  FinanceReportResponse,
  JalaliDatePreset,
  ManagementReportResponse,
  ReportType,
  ReportsMetadataResponse,
  StudentsReportResponse,
  StudyAnalyticsReportResponse,
} from '../../types/foundation';

export interface ReportsCenterViewProps {
  token: string;
  currentUser: AuthenticatedUser;
  onUnauthorized: () => void;
}

function triggerBrowserBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1500);
}

function resolveSubjectName(subjectCode: string | null): string {
  if (!subjectCode) {
    return t('reports.exams.overallSubject');
  }
  const translated = t(`education.subjects.${subjectCode}`);
  return translated.startsWith('education.subjects.')
    ? subjectCode
    : translated;
}

function resolveTrackName(track: string): string {
  const translated = t(`education.tracks.${track}`);
  return translated.startsWith('education.tracks.') ? track : translated;
}

export function ReportsCenterView({
  token,
  currentUser,
  onUnauthorized,
}: ReportsCenterViewProps) {
  const {notify} = useToast();

  const initialRange = useMemo(
    () => getJalaliDatePresetRange('current_year'),
    [],
  );

  const [meta, setMeta] = useState<ReportsMetadataResponse | null>(null);
  const [metaState, setMetaState] = useState<AsyncVisualState>('loading');

  const [activeReport, setActiveReport] = useState<ReportType | null>(null);
  const [preset, setPreset] = useState<JalaliDatePreset | 'custom'>(
    'current_year',
  );
  const [jalaliFromInput, setJalaliFromInput] = useState(
    initialRange.jalaliFrom,
  );
  const [jalaliToInput, setJalaliToInput] = useState(initialRange.jalaliTo);
  const [appliedJalaliFrom, setAppliedJalaliFrom] = useState(
    initialRange.jalaliFrom,
  );
  const [appliedJalaliTo, setAppliedJalaliTo] = useState(
    initialRange.jalaliTo,
  );

  const [studentId, setStudentId] = useState('');
  const [counselorUserId, setCounselorUserId] = useState('');
  const [gradeLevelId, setGradeLevelId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [invoiceStatus, setInvoiceStatus] = useState('');

  const [filterError, setFilterError] = useState<string | null>(null);
  const [reportData, setReportData] = useState<AnyReportResponse | null>(null);
  const [reportState, setReportState] = useState<AsyncVisualState>('loading');
  const [exportingFormat, setExportingFormat] = useState<'xlsx' | 'pdf' | null>(
    null,
  );

  const loadMetadata = useCallback(async () => {
    setMetaState('loading');
    try {
      const response = await apiFetch<ReportsMetadataResponse>(
        '/api/reports/meta',
        {
          token,
          onUnauthorized,
        },
      );
      setMeta(response);
      if (response.permittedReports.length > 0) {
        setActiveReport((prev) =>
          prev && response.permittedReports.includes(prev)
            ? prev
            : response.permittedReports[0],
        );
      }
      setJalaliFromInput(response.defaultRange.jalaliFrom);
      setJalaliToInput(response.defaultRange.jalaliTo);
      setAppliedJalaliFrom(response.defaultRange.jalaliFrom);
      setAppliedJalaliTo(response.defaultRange.jalaliTo);
      setMetaState('ready');
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 403) {
        setMetaState('empty');
      } else {
        setMetaState('error');
      }
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  const buildQueryString = useCallback(
    (overrideFrom?: string, overrideTo?: string) => {
      const params = new URLSearchParams();
      params.set('jalaliFrom', overrideFrom ?? appliedJalaliFrom);
      params.set('jalaliTo', overrideTo ?? appliedJalaliTo);
      if (studentId) {
        params.set('studentId', studentId);
      }
      if (counselorUserId) {
        params.set('counselorUserId', counselorUserId);
      }
      if (gradeLevelId) {
        params.set('gradeLevelId', gradeLevelId);
      }
      if (subjectId) {
        params.set('subjectId', subjectId);
      }
      if (invoiceStatus) {
        params.set('invoiceStatus', invoiceStatus);
      }
      return params.toString();
    },
    [
      appliedJalaliFrom,
      appliedJalaliTo,
      studentId,
      counselorUserId,
      gradeLevelId,
      subjectId,
      invoiceStatus,
    ],
  );

  const loadReport = useCallback(
    async (
      targetType: ReportType,
      overrideFrom?: string,
      overrideTo?: string,
    ) => {
      setReportState('loading');
      try {
        const qs = buildQueryString(overrideFrom, overrideTo);
        const response = await apiFetch<AnyReportResponse>(
          `/api/reports/${targetType}?${qs}`,
          {
            token,
            onUnauthorized,
          },
        );
        setReportData(response);
        setReportState('ready');
      } catch {
        setReportState('error');
      }
    },
    [buildQueryString, token, onUnauthorized],
  );

  useEffect(() => {
    if (activeReport && metaState === 'ready') {
      void loadReport(activeReport);
    }
  }, [activeReport, metaState, loadReport]);

  const handlePresetChange = (nextPresetValue: string) => {
    if (nextPresetValue === 'custom') {
      setPreset('custom');
      return;
    }
    const nextPreset = nextPresetValue as JalaliDatePreset;
    setPreset(nextPreset);
    const resolved = getJalaliDatePresetRange(nextPreset);
    setJalaliFromInput(resolved.jalaliFrom);
    setJalaliToInput(resolved.jalaliTo);
    setAppliedJalaliFrom(resolved.jalaliFrom);
    setAppliedJalaliTo(resolved.jalaliTo);
    setFilterError(null);
  };

  const handleApplyFilters = (event: FormEvent) => {
    event.preventDefault();
    setFilterError(null);

    const parsedFrom = parseJalaliDateString(jalaliFromInput);
    if (!parsedFrom) {
      setFilterError(t('reports.filters.invalidJalaliFrom'));
      return;
    }

    const parsedTo = parseJalaliDateString(jalaliToInput);
    if (!parsedTo) {
      setFilterError(t('reports.filters.invalidJalaliTo'));
      return;
    }

    const isoFrom = jalaliToGregorianIso(jalaliFromInput);
    const isoTo = jalaliToGregorianIso(jalaliToInput);

    if (isoFrom > isoTo) {
      setFilterError(t('reports.filters.invalidDateOrder'));
      return;
    }

    setAppliedJalaliFrom(jalaliFromInput.trim());
    setAppliedJalaliTo(jalaliToInput.trim());
    if (activeReport) {
      void loadReport(activeReport, jalaliFromInput.trim(), jalaliToInput.trim());
    }
  };

  const handleExport = async (format: 'xlsx' | 'pdf') => {
    if (!activeReport) {
      return;
    }
    setFilterError(null);
    const parsedFrom = parseJalaliDateString(jalaliFromInput);
    const parsedTo = parseJalaliDateString(jalaliToInput);
    if (!parsedFrom) {
      setFilterError(t('reports.filters.invalidJalaliFrom'));
      return;
    }
    if (!parsedTo) {
      setFilterError(t('reports.filters.invalidJalaliTo'));
      return;
    }
    if (jalaliToGregorianIso(jalaliFromInput) > jalaliToGregorianIso(jalaliToInput)) {
      setFilterError(t('reports.filters.invalidDateOrder'));
      return;
    }

    setExportingFormat(format);
    try {
      const qs = buildQueryString(jalaliFromInput.trim(), jalaliToInput.trim());
      const {blob, filename} = await apiDownloadBlob(
        `/api/reports/${activeReport}/export?format=${format}&${qs}`,
        {
          token,
          fallbackFilename: `nastaran-${activeReport}.${format}`,
          onUnauthorized,
        },
      );
      triggerBrowserBlobDownload(blob, filename);
      notify(t('reports.exports.exportSuccess'), 'success');
    } catch {
      notify(t('reports.exports.exportError'), 'error');
    } finally {
      setExportingFormat(null);
    }
  };

  const previewIsoHint = useMemo(() => {
    try {
      const pFrom = parseJalaliDateString(jalaliFromInput);
      const pTo = parseJalaliDateString(jalaliToInput);
      if (!pFrom || !pTo) {
        return null;
      }
      return t('reports.filters.gregorianHint', {
        from: jalaliToGregorianIso(jalaliFromInput),
        to: jalaliToGregorianIso(jalaliToInput),
      });
    } catch {
      return null;
    }
  }, [jalaliFromInput, jalaliToInput]);

  if (metaState === 'loading') {
    return (
      <div className="space-y-6">
        <Card padding="md">
          <LoadingSkeleton rows={4} />
        </Card>
      </div>
    );
  }

  if (metaState === 'error') {
    return <ErrorState onRetry={() => void loadMetadata()} />;
  }

  if (metaState === 'empty' || !meta || meta.permittedReports.length === 0) {
    return (
      <EmptyState
        title={t('reports.scopeNotice.forbidden')}
        description={t('reports.subtitle')}
      />
    );
  }

  const scopeNoticeKey =
    currentUser.role === 'counselor'
      ? 'reports.scopeNotice.counselor'
      : currentUser.role === 'supervisor'
        ? 'reports.scopeNotice.supervisor'
        : currentUser.role === 'finance'
          ? 'reports.scopeNotice.finance'
          : null;

  return (
    <div className="space-y-6">
      {/* Header & Direct Export Actions */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {t('reports.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {t('reports.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            icon={<FileSpreadsheet className="h-4 w-4" />}
            onClick={() => void handleExport('xlsx')}
            loading={exportingFormat === 'xlsx'}
            disabled={exportingFormat !== null || !activeReport}
          >
            {exportingFormat === 'xlsx'
              ? t('reports.exports.exportingExcel')
              : t('reports.exports.excelButton')}
          </Button>
          <Button
            variant="primary"
            icon={<FileText className="h-4 w-4" />}
            onClick={() => void handleExport('pdf')}
            loading={exportingFormat === 'pdf'}
            disabled={exportingFormat !== null || !activeReport}
          >
            {exportingFormat === 'pdf'
              ? t('reports.exports.exportingPdf')
              : t('reports.exports.pdfButton')}
          </Button>
        </div>
      </div>

      {scopeNoticeKey && (
        <InlineAlert tone="info" title={t(scopeNoticeKey)} />
      )}

      {/* Report Category Switcher */}
      <div
        role="tablist"
        aria-label={t('reports.title')}
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
      >
        {meta.permittedReports.map((reportType) => {
          const isSelected = activeReport === reportType;
          return (
            <button
              key={reportType}
              role="tab"
              aria-selected={isSelected}
              type="button"
              onClick={() => setActiveReport(reportType)}
              className={[
                'px-4 py-2 text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                isSelected
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
              ].join(' ')}
            >
              {t(`reports.tabs.${reportType}`)}
            </button>
          );
        })}
      </div>

      {/* Jalali Date & Dimension Filter Panel */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
            <CardTitle>{t('reports.presets.label')}</CardTitle>
          </div>
          {previewIsoHint && (
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {previewIsoHint}
            </span>
          )}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleApplyFilters} className="space-y-4">
            {filterError && <InlineAlert tone="error" title={filterError} />}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Select
                label={t('reports.presets.label')}
                value={preset}
                onChange={(event) => handlePresetChange(event.target.value)}
                options={[
                  {value: 'today', label: t('reports.presets.today')},
                  {
                    value: 'current_month',
                    label: t('reports.presets.current_month'),
                  },
                  {
                    value: 'last_30_days',
                    label: t('reports.presets.last_30_days'),
                  },
                  {
                    value: 'last_90_days',
                    label: t('reports.presets.last_90_days'),
                  },
                  {
                    value: 'current_year',
                    label: t('reports.presets.current_year'),
                  },
                  {value: 'custom', label: t('reports.presets.custom')},
                ]}
              />

              <Input
                label={t('reports.filters.jalaliFromLabel')}
                dir="ltr"
                value={jalaliFromInput}
                onChange={(event) => {
                  setPreset('custom');
                  setJalaliFromInput(event.target.value);
                }}
                placeholder="1405-01-01"
                className="tabular-nums"
              />

              <Input
                label={t('reports.filters.jalaliToLabel')}
                dir="ltr"
                value={jalaliToInput}
                onChange={(event) => {
                  setPreset('custom');
                  setJalaliToInput(event.target.value);
                }}
                placeholder="1405-09-12"
                className="tabular-nums"
              />

              {activeReport !== 'counselors' && activeReport !== 'management' ? (
                <Select
                  label={t('reports.filters.studentLabel')}
                  value={studentId}
                  onChange={(event) => setStudentId(event.target.value)}
                  options={[
                    {value: '', label: t('reports.filters.allStudents')},
                    ...meta.filters.students.map((st) => ({
                      value: st.id,
                      label: `${st.fullName} (${st.studentCode})`,
                    })),
                  ]}
                />
              ) : (
                <Select
                  label={t('reports.filters.gradeLabel')}
                  value={gradeLevelId}
                  onChange={(event) => setGradeLevelId(event.target.value)}
                  options={[
                    {value: '', label: t('reports.filters.allGrades')},
                    ...meta.filters.gradeLevels.map((g) => ({
                      value: g.id,
                      label: `${g.code} · ${resolveTrackName(g.track)}`,
                    })),
                  ]}
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
              {(activeReport === 'students' ||
                activeReport === 'counselors' ||
                activeReport === 'study' ||
                activeReport === 'exams') &&
                meta.filters.counselors.length > 0 && (
                  <Select
                    label={t('reports.filters.counselorLabel')}
                    value={counselorUserId}
                    onChange={(event) => setCounselorUserId(event.target.value)}
                    options={[
                      {value: '', label: t('reports.filters.allCounselors')},
                      ...meta.filters.counselors.map((c) => ({
                        value: c.userId,
                        label: c.fullName,
                      })),
                    ]}
                  />
                )}

              {(activeReport === 'students' || activeReport === 'exams') &&
                meta.filters.gradeLevels.length > 0 && (
                  <Select
                    label={t('reports.filters.gradeLabel')}
                    value={gradeLevelId}
                    onChange={(event) => setGradeLevelId(event.target.value)}
                    options={[
                      {value: '', label: t('reports.filters.allGrades')},
                      ...meta.filters.gradeLevels.map((g) => ({
                        value: g.id,
                        label: `${g.code} · ${resolveTrackName(g.track)}`,
                      })),
                    ]}
                  />
                )}

              {(activeReport === 'study' || activeReport === 'exams') &&
                meta.filters.subjects.length > 0 && (
                  <Select
                    label={t('reports.filters.subjectLabel')}
                    value={subjectId}
                    onChange={(event) => setSubjectId(event.target.value)}
                    options={[
                      {value: '', label: t('reports.filters.allSubjects')},
                      ...meta.filters.subjects.map((sub) => ({
                        value: sub.id,
                        label: resolveSubjectName(sub.code),
                      })),
                    ]}
                  />
                )}

              {activeReport === 'finance' && (
                <Select
                  label={t('reports.filters.invoiceStatusLabel')}
                  value={invoiceStatus}
                  onChange={(event) => setInvoiceStatus(event.target.value)}
                  options={[
                    {
                      value: '',
                      label: t('reports.filters.allInvoiceStatuses'),
                    },
                    {
                      value: 'unpaid',
                      label: t('operations.finance.statuses.unpaid'),
                    },
                    {
                      value: 'partial',
                      label: t('operations.finance.statuses.partial'),
                    },
                    {
                      value: 'paid',
                      label: t('operations.finance.statuses.paid'),
                    },
                    {
                      value: 'overdue',
                      label: t('operations.finance.statuses.overdue'),
                    },
                    {
                      value: 'void',
                      label: t('operations.finance.statuses.void'),
                    },
                  ]}
                />
              )}

              <div className="flex items-center gap-2 lg:col-start-4 lg:justify-end">
                <Button
                  type="submit"
                  variant="secondary"
                  icon={<Filter className="h-4 w-4" />}
                  loading={reportState === 'loading'}
                >
                  {t('reports.filters.applyButton')}
                </Button>
                {activeReport && (
                  <Button
                    type="button"
                    variant="ghost"
                    icon={<RefreshCw className="h-4 w-4" />}
                    onClick={() => void loadReport(activeReport)}
                    aria-label={t('workspace.audit.refresh')}
                  >
                    {t('workspace.audit.refresh')}
                  </Button>
                )}
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Report Body */}
      {reportState === 'loading' && !reportData ? (
        <Card padding="md">
          <LoadingSkeleton rows={6} />
        </Card>
      ) : reportState === 'error' ? (
        <ErrorState
          onRetry={() => {
            if (activeReport) {
              void loadReport(activeReport);
            }
          }}
        />
      ) : reportData ? (
        <ReportContentRenderer report={reportData} />
      ) : null}
    </div>
  );
}

function KpiCard({
  label,
  value,
  subtext,
}: {
  label: string;
  value: string;
  subtext?: string;
}) {
  return (
    <Card padding="md">
      <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
      <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
        {value}
      </p>
      {subtext && (
        <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
          {subtext}
        </p>
      )}
    </Card>
  );
}

function ReportContentRenderer({report}: {report: AnyReportResponse}) {
  if (report.reportType === 'management') {
    return <ManagementReportSection report={report} />;
  }
  if (report.reportType === 'students') {
    return <StudentsReportSection report={report} />;
  }
  if (report.reportType === 'counselors') {
    return <CounselorsReportSection report={report} />;
  }
  if (report.reportType === 'study') {
    return <StudyReportSection report={report} />;
  }
  if (report.reportType === 'exams') {
    return <ExamReportSection report={report} />;
  }
  return <FinanceReportSection report={report} />;
}

function ManagementReportSection({
  report,
}: {
  report: ManagementReportResponse;
}) {
  const columns: DataTableColumn<ManagementReportResponse['rows'][number]>[] = [
    {
      key: 'grade',
      header: t('reports.management.columns.grade'),
      sortValue: (r) => r.gradeLevelCode,
      render: (r) => <span className="font-semibold">{r.gradeLevelCode}</span>,
    },
    {
      key: 'track',
      header: t('reports.management.columns.track'),
      render: (r) => resolveTrackName(r.track),
    },
    {
      key: 'studentsCount',
      header: t('reports.management.columns.studentsCount'),
      numeric: true,
      sortValue: (r) => r.studentsCount,
      render: (r) => formatPersianNumber(r.studentsCount),
    },
    {
      key: 'activeStudents',
      header: t('reports.management.columns.activeStudents'),
      numeric: true,
      sortValue: (r) => r.activeStudentsCount,
      render: (r) => formatPersianNumber(r.activeStudentsCount),
    },
    {
      key: 'studyHours',
      header: t('reports.management.columns.studyHours'),
      numeric: true,
      sortValue: (r) => r.periodStudyHours,
      render: (r) => formatPersianNumber(r.periodStudyHours),
    },
    {
      key: 'avgCompletion',
      header: t('reports.management.columns.avgCompletion'),
      numeric: true,
      sortValue: (r) => r.averageCompletionPercentage,
      render: (r) =>
        `${formatPersianNumber(r.averageCompletionPercentage)}${t('reports.exports.percentSymbol')}`,
    },
    {
      key: 'examsCount',
      header: t('reports.management.columns.examsCount'),
      numeric: true,
      sortValue: (r) => r.periodExamsTaken,
      render: (r) => formatPersianNumber(r.periodExamsTaken),
    },
    {
      key: 'avgExamPct',
      header: t('reports.management.columns.avgExamPct'),
      numeric: true,
      sortValue: (r) => r.averageExamPercentage,
      render: (r) =>
        `${formatPersianNumber(r.averageExamPercentage)}${t('reports.exports.percentSymbol')}`,
    },
    {
      key: 'interactionsCount',
      header: t('reports.management.columns.interactionsCount'),
      numeric: true,
      sortValue: (r) => r.periodInteractionsCount,
      render: (r) => formatPersianNumber(r.periodInteractionsCount),
    },
  ];

  const maxStudyHours = Math.max(
    1,
    ...report.rows.map((r) => r.periodStudyHours),
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={t('reports.management.kpis.activeStudents')}
          value={formatPersianNumber(report.kpis.activeStudents)}
          subtext={`${t('reports.management.kpis.totalStudents')}: ${formatPersianNumber(report.kpis.totalStudents)}`}
        />
        <KpiCard
          label={t('reports.management.kpis.counselorUtilization')}
          value={`${formatPersianNumber(report.kpis.counselorUtilizationPercentage)}${t('reports.exports.percentSymbol')}`}
          subtext={`${t('reports.management.kpis.activeCounselors')}: ${formatPersianNumber(report.kpis.activeCounselors)}`}
        />
        <KpiCard
          label={t('reports.management.kpis.periodStudyHours')}
          value={formatPersianNumber(report.kpis.periodStudyHours)}
          subtext={`${t('reports.management.kpis.periodAdherence')}: ${formatPersianNumber(report.kpis.periodAdherencePercentage)}${t('reports.exports.percentSymbol')}`}
        />
        <KpiCard
          label={t('reports.management.kpis.periodExamAvg')}
          value={`${formatPersianNumber(report.kpis.periodAverageExamPercentage)}${t('reports.exports.percentSymbol')}`}
          subtext={`${t('reports.management.kpis.periodInteractions')}: ${formatPersianNumber(report.kpis.periodInteractionsCount)}`}
        />
      </div>

      {report.financeSnapshot && (
        <Card>
          <CardHeader>
            <CardTitle>{t('reports.management.financeSnapshotTitle')}</CardTitle>
            <CardDescription className="tabular-nums">
              {t('reports.exports.reportHeaderMeta', {
                from: formatJalaliNumeric(report.dateRange.jalaliFrom),
                to: formatJalaliNumeric(report.dateRange.jalaliTo),
              })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('reports.management.financeSnapshotInvoiced')}
                </p>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {formatCurrency(report.financeSnapshot.totalInvoiced, 'IRT')}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('reports.management.financeSnapshotCollected')}
                </p>
                <p className="mt-1 text-base font-bold text-[var(--status-success)] tabular-nums">
                  {formatCurrency(report.financeSnapshot.totalCollected, 'IRT')}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('reports.management.financeSnapshotOutstanding')}
                </p>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {formatCurrency(
                    report.financeSnapshot.totalOutstanding,
                    'IRT',
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('reports.management.financeSnapshotOverdue')}
                </p>
                <p className="mt-1 text-base font-bold text-[var(--status-danger)] tabular-nums">
                  {formatCurrency(report.financeSnapshot.overdueAmount, 'IRT')}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('reports.management.financeSnapshotRate')}
                </p>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {formatPersianNumber(
                    report.financeSnapshot.collectionRatePercentage,
                  )}
                  {t('reports.exports.percentSymbol')}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {report.rows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('reports.management.chartTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {report.rows.map((row) => (
              <div key={row.gradeLevelId} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-[var(--text-primary)]">
                    {row.gradeLevelCode} · {resolveTrackName(row.track)}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {formatPersianNumber(row.periodStudyHours)}{' '}
                    {t('reports.exports.hoursUnit')} ·{' '}
                    {formatPersianNumber(row.averageExamPercentage)}
                    {t('reports.exports.percentSymbol')}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent-secondary)]"
                    style={{
                      width: `${Math.min(100, Math.round((row.periodStudyHours / maxStudyHours) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card padding="none">
        <DataTable
          key="management"
          rows={report.rows}
          columns={columns}
          getRowKey={(r) => r.gradeLevelId}
          searchableText={(r) => `${r.gradeLevelCode} ${resolveTrackName(r.track)}`}
          state={report.rows.length === 0 ? 'empty' : 'ready'}
        />
      </Card>
    </div>
  );
}

function StudentsReportSection({report}: {report: StudentsReportResponse}) {
  const columns: DataTableColumn<StudentsReportResponse['rows'][number]>[] = [
    {
      key: 'studentCode',
      header: t('reports.students.columns.studentCode'),
      sortValue: (r) => r.studentCode,
      render: (r) => (
        <bdi dir="ltr" className="font-mono text-xs">
          {r.studentCode}
        </bdi>
      ),
    },
    {
      key: 'studentName',
      header: t('reports.students.columns.studentName'),
      sortValue: (r) => r.studentName,
      render: (r) => <span className="font-semibold">{r.studentName}</span>,
    },
    {
      key: 'grade',
      header: t('reports.students.columns.grade'),
      render: (r) => `${r.gradeLevelCode} · ${resolveTrackName(r.track)}`,
    },
    {
      key: 'status',
      header: t('reports.students.columns.status'),
      render: (r) => (
        <span
          className={[
            'text-xs font-medium',
            r.enrollmentStatus === 'active'
              ? 'text-[var(--status-success)]'
              : 'text-[var(--text-muted)]',
          ].join(' ')}
        >
          {t(`management.students.statuses.${r.enrollmentStatus}`)}
        </span>
      ),
    },
    {
      key: 'counselor',
      header: t('reports.students.columns.counselor'),
      render: (r) => r.counselorName ?? t('reports.students.unassigned'),
    },
    {
      key: 'studyHours',
      header: t('reports.students.columns.studyHours'),
      numeric: true,
      sortValue: (r) => r.studyHours,
      render: (r) => formatPersianNumber(r.studyHours),
    },
    {
      key: 'avgCompletion',
      header: t('reports.students.columns.avgCompletion'),
      numeric: true,
      sortValue: (r) => r.averageCompletionPercentage,
      render: (r) =>
        `${formatPersianNumber(r.averageCompletionPercentage)}${t('reports.exports.percentSymbol')}`,
    },
    {
      key: 'avgExamPct',
      header: t('reports.students.columns.avgExamPct'),
      numeric: true,
      sortValue: (r) => r.averageExamPercentage,
      render: (r) =>
        `${formatPersianNumber(r.averageExamPercentage)}${t('reports.exports.percentSymbol')}`,
    },
    {
      key: 'bestTScore',
      header: t('reports.students.columns.bestTScore'),
      numeric: true,
      sortValue: (r) => r.bestTScore ?? 0,
      render: (r) =>
        r.bestTScore !== null ? formatPersianNumber(r.bestTScore) : '—',
    },
    {
      key: 'interactions',
      header: t('reports.students.columns.interactions'),
      numeric: true,
      sortValue: (r) => r.interactionsCount,
      render: (r) => formatPersianNumber(r.interactionsCount),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={t('reports.students.kpis.totalStudents')}
          value={formatPersianNumber(report.kpis.totalStudents)}
          subtext={`${t('reports.students.kpis.activeStudents')}: ${formatPersianNumber(report.kpis.activeStudents)}`}
        />
        <KpiCard
          label={t('reports.students.kpis.avgStudyHours')}
          value={formatPersianNumber(report.kpis.averageStudyHours)}
        />
        <KpiCard
          label={t('reports.students.kpis.avgCompletion')}
          value={`${formatPersianNumber(report.kpis.averageCompletionPercentage)}${t('reports.exports.percentSymbol')}`}
        />
        <KpiCard
          label={t('reports.students.kpis.avgExamPct')}
          value={`${formatPersianNumber(report.kpis.averageExamPercentage)}${t('reports.exports.percentSymbol')}`}
          subtext={`${t('reports.students.kpis.totalInteractions')}: ${formatPersianNumber(report.kpis.totalInteractions)}`}
        />
      </div>

      <Card padding="none">
        <DataTable
          key="students"
          rows={report.rows}
          columns={columns}
          getRowKey={(r) => r.studentId}
          searchableText={(r) =>
            `${r.studentCode} ${r.studentName} ${r.counselorName ?? ''}`
          }
          state={report.rows.length === 0 ? 'empty' : 'ready'}
        />
      </Card>
    </div>
  );
}

function CounselorsReportSection({report}: {report: CounselorsReportResponse}) {
  const columns: DataTableColumn<CounselorsReportResponse['rows'][number]>[] = [
    {
      key: 'counselorName',
      header: t('reports.counselors.columns.counselorName'),
      sortValue: (r) => r.counselorName,
      render: (r) => <span className="font-semibold">{r.counselorName}</span>,
    },
    {
      key: 'track',
      header: t('reports.counselors.columns.track'),
      render: (r) => resolveTrackName(r.specialtyTrack),
    },
    {
      key: 'activeStudents',
      header: t('reports.counselors.columns.activeStudents'),
      numeric: true,
      sortValue: (r) => r.activeStudentsCount,
      render: (r) =>
        `${formatPersianNumber(r.activeStudentsCount)} / ${formatPersianNumber(r.maxCapacity)}`,
    },
    {
      key: 'utilization',
      header: t('reports.counselors.columns.utilization'),
      numeric: true,
      sortValue: (r) => r.utilizationPercentage,
      render: (r) =>
        `${formatPersianNumber(r.utilizationPercentage)}${t('reports.exports.percentSymbol')}`,
    },
    {
      key: 'studyPlans',
      header: t('reports.counselors.columns.studyPlans'),
      numeric: true,
      sortValue: (r) => r.studyPlansCount,
      render: (r) => formatPersianNumber(r.studyPlansCount),
    },
    {
      key: 'reviewedLogs',
      header: t('reports.counselors.columns.reviewedLogs'),
      numeric: true,
      sortValue: (r) => r.reviewedLogsCount,
      render: (r) => formatPersianNumber(r.reviewedLogsCount),
    },
    {
      key: 'interactions',
      header: t('reports.counselors.columns.interactions'),
      numeric: true,
      sortValue: (r) => r.totalInteractionsCount,
      render: (r) => formatPersianNumber(r.totalInteractionsCount),
    },
    {
      key: 'parentMeetings',
      header: t('reports.counselors.columns.parentMeetings'),
      numeric: true,
      sortValue: (r) => r.parentMeetingsCount,
      render: (r) => formatPersianNumber(r.parentMeetingsCount),
    },
    {
      key: 'followUpRate',
      header: t('reports.counselors.columns.followUpRate'),
      numeric: true,
      sortValue: (r) => r.followUpCompletionPercentage,
      render: (r) =>
        `${formatPersianNumber(r.followUpCompletionPercentage)}${t('reports.exports.percentSymbol')}`,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={t('reports.counselors.kpis.totalCounselors')}
          value={formatPersianNumber(report.kpis.totalCounselors)}
        />
        <KpiCard
          label={t('reports.counselors.kpis.utilization')}
          value={`${formatPersianNumber(report.kpis.utilizationPercentage)}${t('reports.exports.percentSymbol')}`}
          subtext={`${formatPersianNumber(report.kpis.totalActiveAssigned)} / ${formatPersianNumber(report.kpis.totalCapacity)}`}
        />
        <KpiCard
          label={t('reports.counselors.kpis.totalInteractions')}
          value={formatPersianNumber(report.kpis.totalInteractions)}
        />
        <KpiCard
          label={t('reports.counselors.kpis.followUpRate')}
          value={`${formatPersianNumber(report.kpis.followUpCompletionPercentage)}${t('reports.exports.percentSymbol')}`}
        />
      </div>

      <Card padding="none">
        <DataTable
          key="counselors"
          rows={report.rows}
          columns={columns}
          getRowKey={(r) => r.counselorUserId}
          searchableText={(r) =>
            `${r.counselorName} ${resolveTrackName(r.specialtyTrack)}`
          }
          state={report.rows.length === 0 ? 'empty' : 'ready'}
        />
      </Card>
    </div>
  );
}

function StudyReportSection({report}: {report: StudyAnalyticsReportResponse}) {
  const columns: DataTableColumn<StudyAnalyticsReportResponse['rows'][number]>[] =
    [
      {
        key: 'studentCode',
        header: t('reports.study.columns.studentCode'),
        sortValue: (r) => r.studentCode,
        render: (r) => (
          <bdi dir="ltr" className="font-mono text-xs">
            {r.studentCode}
          </bdi>
        ),
      },
      {
        key: 'studentName',
        header: t('reports.study.columns.studentName'),
        sortValue: (r) => r.studentName,
        render: (r) => <span className="font-semibold">{r.studentName}</span>,
      },
      {
        key: 'subject',
        header: t('reports.study.columns.subject'),
        sortValue: (r) => resolveSubjectName(r.subjectCode),
        render: (r) => resolveSubjectName(r.subjectCode),
      },
      {
        key: 'plannedHours',
        header: t('reports.study.columns.plannedHours'),
        numeric: true,
        sortValue: (r) => r.plannedHours,
        render: (r) => formatPersianNumber(r.plannedHours),
      },
      {
        key: 'actualHours',
        header: t('reports.study.columns.actualHours'),
        numeric: true,
        sortValue: (r) => r.actualHours,
        render: (r) => formatPersianNumber(r.actualHours),
      },
      {
        key: 'adherence',
        header: t('reports.study.columns.adherence'),
        numeric: true,
        sortValue: (r) => r.adherencePercentage,
        render: (r) =>
          `${formatPersianNumber(r.adherencePercentage)}${t('reports.exports.percentSymbol')}`,
      },
      {
        key: 'completedTests',
        header: t('reports.study.columns.completedTests'),
        numeric: true,
        sortValue: (r) => r.completedTests,
        render: (r) => formatPersianNumber(r.completedTests),
      },
      {
        key: 'avgCompletion',
        header: t('reports.study.columns.avgCompletion'),
        numeric: true,
        sortValue: (r) => r.averageCompletionPercentage,
        render: (r) =>
          `${formatPersianNumber(r.averageCompletionPercentage)}${t('reports.exports.percentSymbol')}`,
      },
      {
        key: 'avgQuality',
        header: t('reports.study.columns.avgQuality'),
        numeric: true,
        sortValue: (r) => r.averageQualityScore,
        render: (r) => formatPersianNumber(r.averageQualityScore),
      },
    ];

  const maxSubjectHours = Math.max(
    1,
    ...report.subjectBreakdown.map((s) =>
      Math.max(s.actualHours, s.plannedHours),
    ),
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={t('reports.study.kpis.actualHours')}
          value={formatPersianNumber(report.kpis.totalActualHours)}
          subtext={`${t('reports.study.kpis.plannedHours')}: ${formatPersianNumber(report.kpis.totalPlannedHours)}`}
        />
        <KpiCard
          label={t('reports.study.kpis.adherence')}
          value={`${formatPersianNumber(report.kpis.adherencePercentage)}${t('reports.exports.percentSymbol')}`}
        />
        <KpiCard
          label={t('reports.study.kpis.completedTests')}
          value={formatPersianNumber(report.kpis.totalCompletedTests)}
        />
        <KpiCard
          label={t('reports.study.kpis.avgQuality')}
          value={formatPersianNumber(report.kpis.averageQualityScore)}
          subtext={`${t('reports.study.kpis.avgCompletion')}: ${formatPersianNumber(report.kpis.averageCompletionPercentage)}${t('reports.exports.percentSymbol')}`}
        />
      </div>

      {report.subjectBreakdown.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('reports.study.chartTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {report.subjectBreakdown.map((item) => (
              <div key={item.subjectId} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-[var(--text-primary)]">
                    {resolveSubjectName(item.subjectCode)}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {formatPersianNumber(item.actualHours)} /{' '}
                    {formatPersianNumber(item.plannedHours)}{' '}
                    {t('reports.exports.hoursUnit')} (
                    {formatPersianNumber(item.adherencePercentage)}
                    {t('reports.exports.percentSymbol')})
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent-primary)]"
                    style={{
                      width: `${Math.min(100, Math.round((item.actualHours / maxSubjectHours) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card padding="none">
        <DataTable
          key="study"
          rows={report.rows}
          columns={columns}
          getRowKey={(r) => r.key}
          searchableText={(r) =>
            `${r.studentCode} ${r.studentName} ${resolveSubjectName(r.subjectCode)}`
          }
          state={report.rows.length === 0 ? 'empty' : 'ready'}
        />
      </Card>
    </div>
  );
}

function ExamReportSection({report}: {report: ExamAnalyticsReportResponse}) {
  const columns: DataTableColumn<ExamAnalyticsReportResponse['rows'][number]>[] =
    [
      {
        key: 'examDate',
        header: t('reports.exams.columns.examDate'),
        numeric: true,
        sortValue: (r) => r.examDate,
        render: (r) => formatJalaliNumeric(r.examDate),
      },
      {
        key: 'examTitle',
        header: t('reports.exams.columns.examTitle'),
        sortValue: (r) => r.examTitle,
        render: (r) => <span className="font-semibold">{r.examTitle}</span>,
      },
      {
        key: 'studentName',
        header: t('reports.exams.columns.studentName'),
        sortValue: (r) => r.studentName,
        render: (r) => `${r.studentName} (${r.studentCode})`,
      },
      {
        key: 'subject',
        header: t('reports.exams.columns.subject'),
        render: (r) => resolveSubjectName(r.subjectCode),
      },
      {
        key: 'percentage',
        header: t('reports.exams.columns.percentage'),
        numeric: true,
        sortValue: (r) => r.percentage,
        render: (r) =>
          `${formatPersianNumber(r.percentage)}${t('reports.exports.percentSymbol')}`,
      },
      {
        key: 'tScore',
        header: t('reports.exams.columns.tScore'),
        numeric: true,
        sortValue: (r) => r.tScore ?? 0,
        render: (r) =>
          r.tScore !== null ? formatPersianNumber(r.tScore) : '—',
      },
      {
        key: 'weakFlag',
        header: t('reports.exams.columns.weakFlag'),
        render: (r) =>
          r.isWeakSubject ? (
            <span className="text-xs font-medium text-[var(--status-warning)]">
              {t('education.exams.weakSubjectBadge')}
            </span>
          ) : (
            <span className="text-xs font-medium text-[var(--status-success)]">
              {t('education.exams.strongSubjectBadge')}
            </span>
          ),
      },
    ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={t('reports.exams.kpis.examsCount')}
          value={formatPersianNumber(report.kpis.examsCount)}
          subtext={`${t('reports.exams.kpis.scoresCount')}: ${formatPersianNumber(report.kpis.totalScoresCount)}`}
        />
        <KpiCard
          label={t('reports.exams.kpis.avgPercentage')}
          value={`${formatPersianNumber(report.kpis.averagePercentage)}${t('reports.exports.percentSymbol')}`}
        />
        <KpiCard
          label={t('reports.exams.kpis.highestTScore')}
          value={
            report.kpis.highestTScore !== null
              ? formatPersianNumber(report.kpis.highestTScore)
              : '—'
          }
        />
        <KpiCard
          label={t('reports.exams.kpis.weakFlagsCount')}
          value={formatPersianNumber(report.kpis.weakSubjectFlagsCount)}
        />
      </div>

      {report.examBreakdown.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('reports.exams.chartTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {report.examBreakdown.map((item) => (
              <div key={item.examId} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-[var(--text-primary)]">
                    {item.examTitle} · {formatJalaliNumeric(item.examDate)}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {formatPersianNumber(item.averagePercentage)}
                    {t('reports.exports.percentSymbol')}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent-secondary)]"
                    style={{
                      width: `${Math.max(0, Math.min(100, item.averagePercentage))}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card padding="none">
        <DataTable
          key="exams"
          rows={report.rows}
          columns={columns}
          getRowKey={(r) => r.scoreId}
          searchableText={(r) =>
            `${r.examTitle} ${r.studentName} ${r.studentCode} ${resolveSubjectName(r.subjectCode)}`
          }
          state={report.rows.length === 0 ? 'empty' : 'ready'}
        />
      </Card>
    </div>
  );
}

function FinanceReportSection({report}: {report: FinanceReportResponse}) {
  const columns: DataTableColumn<FinanceReportResponse['rows'][number]>[] = [
    {
      key: 'invoiceNumber',
      header: t('reports.finance.columns.invoiceNumber'),
      sortValue: (r) => r.invoiceNumber,
      render: (r) => (
        <bdi dir="ltr" className="font-mono text-xs font-semibold">
          {r.invoiceNumber}
        </bdi>
      ),
    },
    {
      key: 'studentName',
      header: t('reports.finance.columns.studentName'),
      sortValue: (r) => r.studentName,
      render: (r) => `${r.studentName} (${r.studentCode})`,
    },
    {
      key: 'issuedDate',
      header: t('reports.finance.columns.issuedDate'),
      numeric: true,
      sortValue: (r) => r.issuedDate,
      render: (r) => formatJalaliNumeric(r.issuedDate),
    },
    {
      key: 'dueDate',
      header: t('reports.finance.columns.dueDate'),
      numeric: true,
      sortValue: (r) => r.dueDate,
      render: (r) => formatJalaliNumeric(r.dueDate),
    },
    {
      key: 'status',
      header: t('reports.finance.columns.status'),
      render: (r) => {
        const colorClass =
          r.effectiveStatus === 'paid'
            ? 'text-[var(--status-success)]'
            : r.effectiveStatus === 'overdue'
              ? 'text-[var(--status-danger)]'
              : r.effectiveStatus === 'partial'
                ? 'text-[var(--status-warning)]'
                : 'text-[var(--text-muted)]';
        return (
          <span className={`text-xs font-medium ${colorClass}`}>
            {t(`operations.finance.statuses.${r.effectiveStatus}`)}
          </span>
        );
      },
    },
    {
      key: 'totalDue',
      header: t('reports.finance.columns.totalDue'),
      numeric: true,
      sortValue: (r) => r.totalDue,
      render: (r) => formatCurrency(r.totalDue, 'IRT'),
    },
    {
      key: 'paidAmount',
      header: t('reports.finance.columns.paidAmount'),
      numeric: true,
      sortValue: (r) => r.paidAmount,
      render: (r) => formatCurrency(r.paidAmount, 'IRT'),
    },
    {
      key: 'remaining',
      header: t('reports.finance.columns.remaining'),
      numeric: true,
      sortValue: (r) => r.remainingBalance,
      render: (r) => formatCurrency(r.remainingBalance, 'IRT'),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={t('reports.finance.kpis.invoicedTotal')}
          value={formatCurrency(report.kpis.totalInvoiced, 'IRT')}
          subtext={`${t('reports.finance.kpis.contractedNet')}: ${formatCurrency(report.kpis.totalContractedNet, 'IRT')}`}
        />
        <KpiCard
          label={t('reports.finance.kpis.collectedTotal')}
          value={formatCurrency(report.kpis.totalCollected, 'IRT')}
          subtext={`${t('reports.finance.kpis.collectionRate')}: ${formatPersianNumber(report.kpis.collectionRatePercentage)}${t('reports.exports.percentSymbol')}`}
        />
        <KpiCard
          label={t('reports.finance.kpis.outstandingTotal')}
          value={formatCurrency(report.kpis.totalOutstanding, 'IRT')}
        />
        <KpiCard
          label={t('reports.finance.kpis.overdueAmount')}
          value={formatCurrency(report.kpis.overdueAmount, 'IRT')}
        />
      </div>

      {report.paymentMethodBreakdown.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Download className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
              <CardTitle>{t('reports.finance.paymentMethodsTitle')}</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {report.paymentMethodBreakdown.map((item) => (
                <div
                  key={item.paymentMethod}
                  className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                >
                  <p className="text-xs text-[var(--text-muted)]">
                    {t(`operations.finance.paymentMethods.${item.paymentMethod}`)}
                  </p>
                  <p className="mt-1 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {formatCurrency(item.totalAmount, 'IRT')}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card padding="none">
        <DataTable
          key="finance"
          rows={report.rows}
          columns={columns}
          getRowKey={(r) => r.invoiceId}
          searchableText={(r) =>
            `${r.invoiceNumber} ${r.contractNumber ?? ''} ${r.studentName} ${r.studentCode}`
          }
          state={report.rows.length === 0 ? 'empty' : 'ready'}
        />
      </Card>
    </div>
  );
}
