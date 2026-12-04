import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import {gregorianIsoToJalali} from '../../utils/jalali.ts';
import type {AnyReportData} from './reportsService.ts';

type LocaleDict = Record<string, unknown>;

let cachedLocales: {
  reports: LocaleDict;
  education: LocaleDict;
  management: LocaleDict;
  operations: LocaleDict;
} | null = null;

function loadLocaleJson(relPath: string): LocaleDict {
  const fullPath = path.resolve(process.cwd(), 'src', 'locales', 'fa', relPath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as LocaleDict;
}

function getLocales() {
  if (!cachedLocales) {
    cachedLocales = {
      reports: loadLocaleJson('reports.json'),
      education: loadLocaleJson('education.json'),
      management: loadLocaleJson('management.json'),
      operations: loadLocaleJson('operations.json'),
    };
  }
  return cachedLocales;
}

function lookup(
  dict: LocaleDict,
  dotPath: string,
  params?: Record<string, string | number>,
): string {
  const parts = dotPath.split('.');
  let current: unknown = dict;
  for (const part of parts) {
    if (typeof current !== 'object' || current === null) {
      return dotPath;
    }
    current = (current as Record<string, unknown>)[part];
  }
  if (typeof current !== 'string') {
    return dotPath;
  }
  if (!params) {
    return current;
  }
  return Object.entries(params).reduce(
    (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
    current,
  );
}

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) =>
    String.fromCharCode(0x06f0 + Number(d)),
  );
}

export function formatJalaliDisplay(isoOrJalali: string): string {
  if (!isoOrJalali) {
    return '';
  }
  if (isoOrJalali.startsWith('13') || isoOrJalali.startsWith('14')) {
    return toPersianDigits(isoOrJalali.replace(/-/g, '/'));
  }
  try {
    return toPersianDigits(gregorianIsoToJalali(isoOrJalali, '/'));
  } catch {
    return isoOrJalali;
  }
}

export function sanitizeSpreadsheetText(value: unknown): string {
  const raw = String(value ?? '');
  if (!raw) {
    return '';
  }
  // Neutralize spreadsheet formula injection payloads
  if (/^[=+\-@\t\r]/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

function formatIranCurrency(amountIrr: number): number {
  return Math.round(amountIrr / 10);
}

function formatIranCurrencyLabel(amountIrr: number, unit: string): string {
  const toman = formatIranCurrency(amountIrr);
  const formatted = new Intl.NumberFormat('fa-IR').format(toman);
  return `${formatted} ${unit}`;
}

interface ExportTableModel {
  title: string;
  kpis: Array<{label: string; value: string | number; numericFormat?: string}>;
  columns: Array<{
    key: string;
    header: string;
    type: 'text' | 'number' | 'decimal' | 'percent' | 'currency';
    width: number;
  }>;
  rows: Array<Record<string, string | number>>;
}

function resolveSubjectLabel(subjectCode: string | null): string {
  const locales = getLocales();
  if (!subjectCode) {
    return lookup(locales.reports, 'exams.overallSubject');
  }
  const res = lookup(locales.education, `subjects.${subjectCode}`);
  return res.startsWith('subjects.') ? subjectCode : res;
}

function resolveTrackLabel(track: string): string {
  const locales = getLocales();
  const res = lookup(locales.education, `tracks.${track}`);
  return res.startsWith('tracks.') ? track : res;
}

function resolveEnrollmentStatus(status: string): string {
  const locales = getLocales();
  const res = lookup(locales.management, `students.statuses.${status}`);
  return res.startsWith('students.statuses.') ? status : res;
}

function resolveAccountStatus(status: string): string {
  const locales = getLocales();
  const res = lookup(locales.management, `staff.statuses.${status}`);
  return res.startsWith('staff.statuses.') ? status : res;
}

function resolveInvoiceStatus(status: string): string {
  const locales = getLocales();
  const res = lookup(locales.operations, `finance.statuses.${status}`);
  return res.startsWith('finance.statuses.') ? status : res;
}

function buildExportModel(report: AnyReportData): ExportTableModel {
  const locales = getLocales();
  const R = locales.reports;
  const tomanUnit = lookup(R, 'exports.tomanUnit');
  const yesLabel = lookup(R, 'exports.yes');
  const noLabel = lookup(R, 'exports.no');
  const title = lookup(R, `tabs.${report.reportType}`);

  if (report.reportType === 'students') {
    const unassignedLabel = lookup(R, 'students.unassigned');
    return {
      title,
      kpis: [
        {label: lookup(R, 'students.kpis.totalStudents'), value: report.kpis.totalStudents},
        {label: lookup(R, 'students.kpis.activeStudents'), value: report.kpis.activeStudents},
        {
          label: lookup(R, 'students.kpis.avgStudyHours'),
          value: report.kpis.averageStudyHours,
          numericFormat: '0.0',
        },
        {
          label: lookup(R, 'students.kpis.avgCompletion'),
          value: `${toPersianDigits(report.kpis.averageCompletionPercentage)}${lookup(R, 'exports.percentSymbol')}`,
        },
        {
          label: lookup(R, 'students.kpis.avgExamPct'),
          value: `${toPersianDigits(report.kpis.averageExamPercentage)}${lookup(R, 'exports.percentSymbol')}`,
        },
        {
          label: lookup(R, 'students.kpis.totalInteractions'),
          value: report.kpis.totalInteractions,
        },
      ],
      columns: [
        {key: 'studentCode', header: lookup(R, 'students.columns.studentCode'), type: 'text', width: 16},
        {key: 'studentName', header: lookup(R, 'students.columns.studentName'), type: 'text', width: 22},
        {key: 'gradeLevelCode', header: lookup(R, 'students.columns.grade'), type: 'text', width: 20},
        {key: 'enrollmentStatus', header: lookup(R, 'students.columns.status'), type: 'text', width: 14},
        {key: 'counselorName', header: lookup(R, 'students.columns.counselor'), type: 'text', width: 20},
        {key: 'studyHours', header: lookup(R, 'students.columns.studyHours'), type: 'decimal', width: 14},
        {key: 'studySessionsCount', header: lookup(R, 'students.columns.sessionsCount'), type: 'number', width: 14},
        {key: 'averageCompletionPercentage', header: lookup(R, 'students.columns.avgCompletion'), type: 'percent', width: 14},
        {key: 'examsTakenCount', header: lookup(R, 'students.columns.examsCount'), type: 'number', width: 14},
        {key: 'averageExamPercentage', header: lookup(R, 'students.columns.avgExamPct'), type: 'percent', width: 14},
        {key: 'bestTScore', header: lookup(R, 'students.columns.bestTScore'), type: 'number', width: 14},
        {key: 'interactionsCount', header: lookup(R, 'students.columns.interactions'), type: 'number', width: 14},
      ],
      rows: report.rows.map((r) => ({
        studentCode: r.studentCode,
        studentName: r.studentName,
        gradeLevelCode: `${r.gradeLevelCode} (${resolveTrackLabel(r.track)})`,
        enrollmentStatus: resolveEnrollmentStatus(r.enrollmentStatus),
        counselorName: r.counselorName ?? unassignedLabel,
        studyHours: r.studyHours,
        studySessionsCount: r.studySessionsCount,
        averageCompletionPercentage: r.averageCompletionPercentage,
        examsTakenCount: r.examsTakenCount,
        averageExamPercentage: r.averageExamPercentage,
        bestTScore: r.bestTScore ?? 0,
        interactionsCount: r.interactionsCount,
      })),
    };
  }

  if (report.reportType === 'counselors') {
    return {
      title,
      kpis: [
        {label: lookup(R, 'counselors.kpis.totalCounselors'), value: report.kpis.totalCounselors},
        {label: lookup(R, 'counselors.kpis.totalAssigned'), value: report.kpis.totalActiveAssigned},
        {label: lookup(R, 'counselors.kpis.totalCapacity'), value: report.kpis.totalCapacity},
        {
          label: lookup(R, 'counselors.kpis.utilization'),
          value: `${toPersianDigits(report.kpis.utilizationPercentage)}${lookup(R, 'exports.percentSymbol')}`,
        },
        {label: lookup(R, 'counselors.kpis.totalInteractions'), value: report.kpis.totalInteractions},
        {
          label: lookup(R, 'counselors.kpis.followUpRate'),
          value: `${toPersianDigits(report.kpis.followUpCompletionPercentage)}${lookup(R, 'exports.percentSymbol')}`,
        },
      ],
      columns: [
        {key: 'counselorName', header: lookup(R, 'counselors.columns.counselorName'), type: 'text', width: 22},
        {key: 'specialtyTrack', header: lookup(R, 'counselors.columns.track'), type: 'text', width: 18},
        {key: 'status', header: lookup(R, 'counselors.columns.status'), type: 'text', width: 14},
        {key: 'activeStudentsCount', header: lookup(R, 'counselors.columns.activeStudents'), type: 'number', width: 14},
        {key: 'maxCapacity', header: lookup(R, 'counselors.columns.maxCapacity'), type: 'number', width: 14},
        {key: 'utilizationPercentage', header: lookup(R, 'counselors.columns.utilization'), type: 'percent', width: 14},
        {key: 'studyPlansCount', header: lookup(R, 'counselors.columns.studyPlans'), type: 'number', width: 15},
        {key: 'reviewedLogsCount', header: lookup(R, 'counselors.columns.reviewedLogs'), type: 'number', width: 15},
        {key: 'totalInteractionsCount', header: lookup(R, 'counselors.columns.interactions'), type: 'number', width: 14},
        {key: 'parentMeetingsCount', header: lookup(R, 'counselors.columns.parentMeetings'), type: 'number', width: 14},
        {key: 'followUpCompletionPercentage', header: lookup(R, 'counselors.columns.followUpRate'), type: 'percent', width: 14},
      ],
      rows: report.rows.map((r) => ({
        counselorName: r.counselorName,
        specialtyTrack: resolveTrackLabel(r.specialtyTrack),
        status: resolveAccountStatus(r.status),
        activeStudentsCount: r.activeStudentsCount,
        maxCapacity: r.maxCapacity,
        utilizationPercentage: r.utilizationPercentage,
        studyPlansCount: r.studyPlansCount,
        reviewedLogsCount: r.reviewedLogsCount,
        totalInteractionsCount: r.totalInteractionsCount,
        parentMeetingsCount: r.parentMeetingsCount,
        followUpCompletionPercentage: r.followUpCompletionPercentage,
      })),
    };
  }

  if (report.reportType === 'study') {
    return {
      title,
      kpis: [
        {
          label: lookup(R, 'study.kpis.plannedHours'),
          value: report.kpis.totalPlannedHours,
          numericFormat: '0.0',
        },
        {
          label: lookup(R, 'study.kpis.actualHours'),
          value: report.kpis.totalActualHours,
          numericFormat: '0.0',
        },
        {
          label: lookup(R, 'study.kpis.adherence'),
          value: `${toPersianDigits(report.kpis.adherencePercentage)}${lookup(R, 'exports.percentSymbol')}`,
        },
        {label: lookup(R, 'study.kpis.completedTests'), value: report.kpis.totalCompletedTests},
        {
          label: lookup(R, 'study.kpis.avgCompletion'),
          value: `${toPersianDigits(report.kpis.averageCompletionPercentage)}${lookup(R, 'exports.percentSymbol')}`,
        },
        {
          label: lookup(R, 'study.kpis.avgQuality'),
          value: report.kpis.averageQualityScore,
          numericFormat: '0.0',
        },
      ],
      columns: [
        {key: 'studentCode', header: lookup(R, 'study.columns.studentCode'), type: 'text', width: 16},
        {key: 'studentName', header: lookup(R, 'study.columns.studentName'), type: 'text', width: 22},
        {key: 'subjectCode', header: lookup(R, 'study.columns.subject'), type: 'text', width: 20},
        {key: 'plannedHours', header: lookup(R, 'study.columns.plannedHours'), type: 'decimal', width: 14},
        {key: 'actualHours', header: lookup(R, 'study.columns.actualHours'), type: 'decimal', width: 14},
        {key: 'adherencePercentage', header: lookup(R, 'study.columns.adherence'), type: 'percent', width: 14},
        {key: 'completedTests', header: lookup(R, 'study.columns.completedTests'), type: 'number', width: 14},
        {key: 'logsCount', header: lookup(R, 'study.columns.logsCount'), type: 'number', width: 14},
        {key: 'averageCompletionPercentage', header: lookup(R, 'study.columns.avgCompletion'), type: 'percent', width: 14},
        {key: 'averageQualityScore', header: lookup(R, 'study.columns.avgQuality'), type: 'decimal', width: 14},
      ],
      rows: report.rows.map((r) => ({
        studentCode: r.studentCode,
        studentName: r.studentName,
        subjectCode: resolveSubjectLabel(r.subjectCode),
        plannedHours: r.plannedHours,
        actualHours: r.actualHours,
        adherencePercentage: r.adherencePercentage,
        completedTests: r.completedTests,
        logsCount: r.logsCount,
        averageCompletionPercentage: r.averageCompletionPercentage,
        averageQualityScore: r.averageQualityScore,
      })),
    };
  }

  if (report.reportType === 'exams') {
    return {
      title,
      kpis: [
        {label: lookup(R, 'exams.kpis.examsCount'), value: report.kpis.examsCount},
        {label: lookup(R, 'exams.kpis.scoresCount'), value: report.kpis.totalScoresCount},
        {
          label: lookup(R, 'exams.kpis.avgPercentage'),
          value: `${toPersianDigits(report.kpis.averagePercentage)}${lookup(R, 'exports.percentSymbol')}`,
        },
        {
          label: lookup(R, 'exams.kpis.highestTScore'),
          value: report.kpis.highestTScore ?? 0,
        },
        {
          label: lookup(R, 'exams.kpis.weakFlagsCount'),
          value: report.kpis.weakSubjectFlagsCount,
        },
      ],
      columns: [
        {key: 'examDate', header: lookup(R, 'exams.columns.examDate'), type: 'text', width: 16},
        {key: 'examTitle', header: lookup(R, 'exams.columns.examTitle'), type: 'text', width: 24},
        {key: 'studentCode', header: lookup(R, 'exams.columns.studentCode'), type: 'text', width: 15},
        {key: 'studentName', header: lookup(R, 'exams.columns.studentName'), type: 'text', width: 20},
        {key: 'gradeLevelCode', header: lookup(R, 'exams.columns.grade'), type: 'text', width: 14},
        {key: 'subjectCode', header: lookup(R, 'exams.columns.subject'), type: 'text', width: 20},
        {key: 'percentage', header: lookup(R, 'exams.columns.percentage'), type: 'percent', width: 12},
        {key: 'tScore', header: lookup(R, 'exams.columns.tScore'), type: 'number', width: 12},
        {key: 'cohortRank', header: lookup(R, 'exams.columns.cohortRank'), type: 'number', width: 12},
        {key: 'isWeakSubject', header: lookup(R, 'exams.columns.weakFlag'), type: 'text', width: 14},
      ],
      rows: report.rows.map((r) => ({
        examDate: formatJalaliDisplay(r.examDate),
        examTitle: r.examTitle,
        studentCode: r.studentCode,
        studentName: r.studentName,
        gradeLevelCode: r.gradeLevelCode,
        subjectCode: resolveSubjectLabel(r.subjectCode),
        percentage: r.percentage,
        tScore: r.tScore ?? 0,
        cohortRank: r.cohortRank ?? 0,
        isWeakSubject: r.isWeakSubject ? yesLabel : noLabel,
      })),
    };
  }

  if (report.reportType === 'finance') {
    return {
      title,
      kpis: [
        {
          label: lookup(R, 'finance.kpis.contractedNet'),
          value: formatIranCurrency(report.kpis.totalContractedNet),
          numericFormat: '#,##0',
        },
        {
          label: lookup(R, 'finance.kpis.invoicedTotal'),
          value: formatIranCurrency(report.kpis.totalInvoiced),
          numericFormat: '#,##0',
        },
        {
          label: lookup(R, 'finance.kpis.collectedTotal'),
          value: formatIranCurrency(report.kpis.totalCollected),
          numericFormat: '#,##0',
        },
        {
          label: lookup(R, 'finance.kpis.outstandingTotal'),
          value: formatIranCurrency(report.kpis.totalOutstanding),
          numericFormat: '#,##0',
        },
        {
          label: lookup(R, 'finance.kpis.overdueAmount'),
          value: formatIranCurrency(report.kpis.overdueAmount),
          numericFormat: '#,##0',
        },
        {
          label: lookup(R, 'finance.kpis.collectionRate'),
          value: `${toPersianDigits(report.kpis.collectionRatePercentage)}${lookup(R, 'exports.percentSymbol')}`,
        },
      ],
      columns: [
        {key: 'invoiceNumber', header: lookup(R, 'finance.columns.invoiceNumber'), type: 'text', width: 18},
        {key: 'contractNumber', header: lookup(R, 'finance.columns.contractNumber'), type: 'text', width: 18},
        {key: 'studentCode', header: lookup(R, 'finance.columns.studentCode'), type: 'text', width: 15},
        {key: 'studentName', header: lookup(R, 'finance.columns.studentName'), type: 'text', width: 22},
        {key: 'issuedDate', header: lookup(R, 'finance.columns.issuedDate'), type: 'text', width: 15},
        {key: 'dueDate', header: lookup(R, 'finance.columns.dueDate'), type: 'text', width: 15},
        {key: 'effectiveStatus', header: lookup(R, 'finance.columns.status'), type: 'text', width: 16},
        {key: 'totalDue', header: lookup(R, 'finance.columns.totalDue'), type: 'currency', width: 20},
        {key: 'paidAmount', header: lookup(R, 'finance.columns.paidAmount'), type: 'currency', width: 20},
        {key: 'remainingBalance', header: lookup(R, 'finance.columns.remaining'), type: 'currency', width: 20},
      ],
      rows: report.rows.map((r) => ({
        invoiceNumber: r.invoiceNumber,
        contractNumber: r.contractNumber ?? '—',
        studentCode: r.studentCode,
        studentName: r.studentName,
        issuedDate: formatJalaliDisplay(r.issuedDate),
        dueDate: formatJalaliDisplay(r.dueDate),
        effectiveStatus: resolveInvoiceStatus(r.effectiveStatus),
        totalDue: formatIranCurrency(r.totalDue),
        paidAmount: formatIranCurrency(r.paidAmount),
        remainingBalance: formatIranCurrency(r.remainingBalance),
      })),
    };
  }

  // management
  const managementKpis: ExportTableModel['kpis'] = [
    {label: lookup(R, 'management.kpis.totalStudents'), value: report.kpis.totalStudents},
    {label: lookup(R, 'management.kpis.activeStudents'), value: report.kpis.activeStudents},
    {label: lookup(R, 'management.kpis.activeCounselors'), value: report.kpis.activeCounselors},
    {
      label: lookup(R, 'management.kpis.counselorUtilization'),
      value: `${toPersianDigits(report.kpis.counselorUtilizationPercentage)}${lookup(R, 'exports.percentSymbol')}`,
    },
    {
      label: lookup(R, 'management.kpis.periodStudyHours'),
      value: report.kpis.periodStudyHours,
      numericFormat: '0.0',
    },
    {
      label: lookup(R, 'management.kpis.periodExamAvg'),
      value: `${toPersianDigits(report.kpis.periodAverageExamPercentage)}${lookup(R, 'exports.percentSymbol')}`,
    },
    {
      label: lookup(R, 'management.kpis.periodInteractions'),
      value: report.kpis.periodInteractionsCount,
    },
  ];

  if (report.financeSnapshot) {
    managementKpis.push({
      label: `${lookup(R, 'management.financeSnapshotCollected')} (${tomanUnit})`,
      value: formatIranCurrency(report.financeSnapshot.totalCollected),
      numericFormat: '#,##0',
    });
    managementKpis.push({
      label: `${lookup(R, 'management.financeSnapshotOutstanding')} (${tomanUnit})`,
      value: formatIranCurrency(report.financeSnapshot.totalOutstanding),
      numericFormat: '#,##0',
    });
  }

  return {
    title,
    kpis: managementKpis,
    columns: [
      {key: 'gradeLevelCode', header: lookup(R, 'management.columns.grade'), type: 'text', width: 20},
      {key: 'track', header: lookup(R, 'management.columns.track'), type: 'text', width: 20},
      {key: 'studentsCount', header: lookup(R, 'management.columns.studentsCount'), type: 'number', width: 15},
      {key: 'activeStudentsCount', header: lookup(R, 'management.columns.activeStudents'), type: 'number', width: 15},
      {key: 'periodStudyHours', header: lookup(R, 'management.columns.studyHours'), type: 'decimal', width: 15},
      {key: 'averageCompletionPercentage', header: lookup(R, 'management.columns.avgCompletion'), type: 'percent', width: 15},
      {key: 'periodExamsTaken', header: lookup(R, 'management.columns.examsCount'), type: 'number', width: 16},
      {key: 'averageExamPercentage', header: lookup(R, 'management.columns.avgExamPct'), type: 'percent', width: 16},
      {key: 'periodInteractionsCount', header: lookup(R, 'management.columns.interactionsCount'), type: 'number', width: 16},
    ],
    rows: report.rows.map((r) => ({
      gradeLevelCode: r.gradeLevelCode,
      track: resolveTrackLabel(r.track),
      studentsCount: r.studentsCount,
      activeStudentsCount: r.activeStudentsCount,
      periodStudyHours: r.periodStudyHours,
      averageCompletionPercentage: r.averageCompletionPercentage,
      periodExamsTaken: r.periodExamsTaken,
      averageExamPercentage: r.averageExamPercentage,
      periodInteractionsCount: r.periodInteractionsCount,
    })),
  };
}

export async function generateExcelReportBuffer(
  report: AnyReportData,
): Promise<Buffer> {
  const locales = getLocales();
  const R = locales.reports;
  const model = buildExportModel(report);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'NASTARAN CRM';
  workbook.created = new Date();

  // Sheet 1: Summary KPIs (RTL)
  const summarySheet = workbook.addWorksheet(
    lookup(R, 'exports.summarySheetName'),
    {views: [{rightToLeft: true}]},
  );
  summarySheet.columns = [
    {key: 'metric', width: 38},
    {key: 'value', width: 28},
  ];

  const titleRow = summarySheet.addRow([
    sanitizeSpreadsheetText(
      `${lookup(R, 'brandName')} — ${model.title}`,
    ),
    '',
  ]);
  titleRow.font = {bold: true, size: 13};
  summarySheet.mergeCells('A1:B1');

  summarySheet.addRow([
    sanitizeSpreadsheetText(
      lookup(R, 'exports.reportHeaderMeta', {
        from: formatJalaliDisplay(report.dateRange.jalaliFrom),
        to: formatJalaliDisplay(report.dateRange.jalaliTo),
      }),
    ),
    sanitizeSpreadsheetText(
      lookup(R, 'exports.preparedByLabel', {name: report.actorName}),
    ),
  ]);
  summarySheet.addRow([
    sanitizeSpreadsheetText(
      lookup(R, 'exports.generatedAtLabel', {
        date: formatJalaliDisplay(report.generatedJalaliDate),
      }),
    ),
    sanitizeSpreadsheetText(
      lookup(R, 'exports.totalRowsLabel', {
        count: toPersianDigits(model.rows.length),
      }),
    ),
  ]);
  summarySheet.addRow([]);

  const summaryHeader = summarySheet.addRow([
    lookup(R, 'exports.kpiHeaderMetric'),
    lookup(R, 'exports.kpiHeaderValue'),
  ]);
  summaryHeader.font = {bold: true, color: {argb: 'FFFFFFFF'}};
  summaryHeader.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: {argb: 'FF1E3A5F'},
  };

  for (const kpi of model.kpis) {
    const val =
      typeof kpi.value === 'number'
        ? kpi.value
        : sanitizeSpreadsheetText(kpi.value);
    const added = summarySheet.addRow([sanitizeSpreadsheetText(kpi.label), val]);
    if (typeof kpi.value === 'number') {
      added.getCell(2).numFmt = kpi.numericFormat ?? '#,##0';
    }
    added.alignment = {horizontal: 'right', vertical: 'middle'};
  }

  // Sheet 2: Detailed Table (RTL)
  const detailsSheet = workbook.addWorksheet(
    lookup(R, 'exports.detailsSheetName'),
    {views: [{rightToLeft: true}]},
  );
  detailsSheet.columns = model.columns.map((c) => ({
    header: sanitizeSpreadsheetText(c.header),
    key: c.key,
    width: c.width,
  }));

  const headerRow = detailsSheet.getRow(1);
  headerRow.font = {bold: true, color: {argb: 'FFFFFFFF'}};
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: {argb: 'FF1E3A5F'},
  };
  headerRow.alignment = {horizontal: 'right', vertical: 'middle'};
  headerRow.height = 24;

  for (const row of model.rows) {
    const safeRecord: Record<string, string | number> = {};
    for (const col of model.columns) {
      const rawVal = row[col.key];
      safeRecord[col.key] =
        typeof rawVal === 'number' ? rawVal : sanitizeSpreadsheetText(rawVal);
    }
    const added = detailsSheet.addRow(safeRecord);
    added.alignment = {horizontal: 'right', vertical: 'middle'};

    model.columns.forEach((col, idx) => {
      const cell = added.getCell(idx + 1);
      if (col.type === 'number' || col.type === 'currency') {
        cell.numFmt = '#,##0';
      } else if (col.type === 'decimal' || col.type === 'percent') {
        cell.numFmt = '0.0';
      }
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LTR_TOKEN_RE = /[A-Za-z0-9\u06F0-\u06F9\u0660-\u0669][A-Za-z0-9\u06F0-\u06F9\u0660-\u0669/.,:%_-]*/g;

/**
 * pdfkit's fontkit shapes Arabic/Persian contextual forms accurately, then
 * reverses the whole glyph array for RTL strings. Pre-reversing LTR tokens
 * (dates, IDs, Latin codes, formatted numbers) inside mixed RTL strings ensures
 * they appear in readable left-to-right order inside the final PDF output.
 */
export function preparePdfRtlText(input: string): string {
  if (!input || !ARABIC_SCRIPT_RE.test(input)) {
    return input;
  }
  return input.replace(LTR_TOKEN_RE, (token) =>
    Array.from(token).reverse().join(''),
  );
}

function formatPdfCellValue(
  raw: string | number,
  type: ExportTableModel['columns'][number]['type'],
  locales: ReturnType<typeof getLocales>,
): string {
  if (typeof raw === 'string') {
    return raw;
  }
  if (type === 'currency') {
    return new Intl.NumberFormat('fa-IR').format(raw);
  }
  if (type === 'percent') {
    return `${toPersianDigits(raw)}${lookup(locales.reports, 'exports.percentSymbol')}`;
  }
  if (type === 'decimal') {
    return toPersianDigits(raw);
  }
  return new Intl.NumberFormat('fa-IR').format(raw);
}

export async function generatePdfReportBuffer(
  report: AnyReportData,
): Promise<Buffer> {
  const locales = getLocales();
  const R = locales.reports;
  const model = buildExportModel(report);

  const regularFontPath = path.resolve(
    process.cwd(),
    'node_modules/vazirmatn/fonts/ttf/Vazirmatn-Regular.ttf',
  );
  const boldFontPath = path.resolve(
    process.cwd(),
    'node_modules/vazirmatn/fonts/ttf/Vazirmatn-Bold.ttf',
  );

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 32,
      info: {
        Title: `NASTARAN CRM - ${report.reportType}`,
        Author: 'NASTARAN CRM',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', (err) => reject(err));
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    doc.registerFont('Vazir', regularFontPath);
    doc.registerFont('VazirBold', boldFontPath);

    const pageWidth = doc.page.width - 64;
    const startX = 32;

    const renderPageHeader = () => {
      doc
        .rect(startX, 24, pageWidth, 56)
        .fill('#1E3A5F');

      doc
        .fillColor('#FFFFFF')
        .font('VazirBold')
        .fontSize(14)
        .text(
          preparePdfRtlText(`${lookup(R, 'brandName')} — ${model.title}`),
          startX + 12,
          34,
          {width: pageWidth - 24, align: 'right'},
        );

      const metaLine = `${lookup(R, 'exports.reportHeaderMeta', {
        from: formatJalaliDisplay(report.dateRange.jalaliFrom),
        to: formatJalaliDisplay(report.dateRange.jalaliTo),
      })}   |   ${lookup(R, 'exports.preparedByLabel', {
        name: report.actorName,
      })}`;

      doc
        .fillColor('#E2E8F0')
        .font('Vazir')
        .fontSize(9.5)
        .text(preparePdfRtlText(metaLine), startX + 12, 57, {
          width: pageWidth - 24,
          align: 'right',
        });
    };

    renderPageHeader();

    // Render KPI summary cards cleanly (up to 3 per row)
    let cursorY = 92;
    const kpiCols = 3;
    const kpiGap = 8;
    const kpiBoxWidth = (pageWidth - kpiGap * (kpiCols - 1)) / kpiCols;
    const kpiBoxHeight = 40;

    model.kpis.forEach((kpi, index) => {
      const colIdx = index % kpiCols;
      const rowIdx = Math.floor(index / kpiCols);
      // RTL horizontal placement
      const boxX =
        startX + (kpiCols - 1 - colIdx) * (kpiBoxWidth + kpiGap);
      const boxY = cursorY + rowIdx * (kpiBoxHeight + 8);

      doc
        .roundedRect(boxX, boxY, kpiBoxWidth, kpiBoxHeight, 4)
        .fillAndStroke('#F8FAFC', '#CBD5E1');

      doc
        .fillColor('#475569')
        .font('Vazir')
        .fontSize(8.5)
        .text(preparePdfRtlText(kpi.label), boxX + 8, boxY + 6, {
          width: kpiBoxWidth - 16,
          align: 'right',
        });

      const kpiValText =
        typeof kpi.value === 'number'
          ? new Intl.NumberFormat('fa-IR').format(kpi.value)
          : kpi.value;

      doc
        .fillColor('#0F172A')
        .font('VazirBold')
        .fontSize(11)
        .text(preparePdfRtlText(kpiValText), boxX + 8, boxY + 20, {
          width: kpiBoxWidth - 16,
          align: 'right',
        });
    });

    const kpiRowsCount = Math.ceil(model.kpis.length / kpiCols);
    cursorY += kpiRowsCount * (kpiBoxHeight + 8) + 10;

    // Render RTL Data Table
    const totalColWeight = model.columns.reduce((s, c) => s + c.width, 0);
    const colWidths = model.columns.map(
      (c) => (c.width / totalColWeight) * pageWidth,
    );

    const drawTableHeader = (y: number) => {
      doc.rect(startX, y, pageWidth, 24).fill('#334155');
      let rightEdge = startX + pageWidth;
      model.columns.forEach((col, i) => {
        const w = colWidths[i];
        const cellX = rightEdge - w;
        doc
          .fillColor('#FFFFFF')
          .font('VazirBold')
          .fontSize(8)
          .text(preparePdfRtlText(col.header), cellX + 4, y + 7, {
            width: w - 8,
            align: 'right',
            lineBreak: false,
          });
        rightEdge = cellX;
      });
      return y + 24;
    };

    cursorY = drawTableHeader(cursorY);
    const maxPageY = doc.page.height - 40;
    const rowHeight = 20;

    if (model.rows.length === 0) {
      doc
        .fillColor('#64748B')
        .font('Vazir')
        .fontSize(10)
        .text(preparePdfRtlText(lookup(R, 'emptyTitle')), startX, cursorY + 14, {
          width: pageWidth,
          align: 'center',
        });
    } else {
      model.rows.forEach((row, rowIndex) => {
        if (cursorY + rowHeight > maxPageY) {
          doc.addPage();
          renderPageHeader();
          cursorY = drawTableHeader(92);
        }

        if (rowIndex % 2 === 1) {
          doc.rect(startX, cursorY, pageWidth, rowHeight).fill('#F8FAFC');
        }
        doc
          .moveTo(startX, cursorY + rowHeight)
          .lineTo(startX + pageWidth, cursorY + rowHeight)
          .strokeColor('#E2E8F0')
          .lineWidth(0.5)
          .stroke();

        let rightEdge = startX + pageWidth;
        model.columns.forEach((col, i) => {
          const w = colWidths[i];
          const cellX = rightEdge - w;
          const rawVal = row[col.key] ?? '';
          const formatted = formatPdfCellValue(rawVal, col.type, locales);
          doc
            .fillColor('#0F172A')
            .font('Vazir')
            .fontSize(8)
            .text(
              preparePdfRtlText(formatted.slice(0, 32)),
              cellX + 4,
              cursorY + 5,
              {
                width: w - 8,
                align: 'right',
                lineBreak: false,
              },
            );
          rightEdge = cellX;
        });

        cursorY += rowHeight;
      });
    }

    doc.end();
  });
}

export function buildReportExportFilename(
  report: AnyReportData,
  format: 'xlsx' | 'pdf',
): string {
  const safeFrom = report.dateRange.jalaliFrom.replace(/[^0-9-]/g, '');
  const safeTo = report.dateRange.jalaliTo.replace(/[^0-9-]/g, '');
  return `nastaran-${report.reportType}-${safeFrom}-to-${safeTo}.${format}`;
}
