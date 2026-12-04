import {render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import App from '../src/App';
import {t} from '../src/lib/i18n';
import type {
  AuthenticatedUser,
  FinanceReportResponse,
  ManagementReportResponse,
  ReportsMetadataResponse,
  StudentsReportResponse,
} from '../src/types/foundation';

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

describe('NASTARAN CRM Phase 8 Reporting & Export Center UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupReportsMockBackend(role: 'admin' | 'finance') {
    const requestedUrls: string[] = [];
    const user: AuthenticatedUser =
      role === 'admin'
        ? {
            id: '11111111-1111-4111-8111-111111111111',
            username: 'admin_main',
            phone: '09120000001',
            firstName: 'Parisa',
            lastName: 'Farhadi',
            role: 'admin',
            status: 'active',
            failedLoginCount: 0,
            lockedUntil: null,
            lastLoginAt: null,
            createdAt: new Date().toISOString(),
          }
        : {
            id: '22222222-2222-4222-8222-222222222222',
            username: 'finance_main',
            phone: '09120000002',
            firstName: 'Neda',
            lastName: 'Bahrami',
            role: 'finance',
            status: 'active',
            failedLoginCount: 0,
            lockedUntil: null,
            lastLoginAt: null,
            createdAt: new Date().toISOString(),
          };

    const meta: ReportsMetadataResponse = {
      permittedReports:
        role === 'admin'
          ? ['management', 'students', 'counselors', 'study', 'exams', 'finance']
          : ['finance'],
      defaultRange: {
        jalaliFrom: '1405-01-01',
        jalaliTo: '1405-09-12',
        fromDate: '2026-03-21',
        toDate: '2026-12-03',
      },
      filters: {
        students: [
          {
            id: '33333333-3333-4333-8333-333333333331',
            studentCode: 'STU-801',
            fullName: 'Sara Karimi',
            gradeLevelId: '44444444-4444-4444-8444-444444444441',
            gradeLevelCode: 'grade_12_exp',
          },
        ],
        counselors:
          role === 'admin'
            ? [
                {
                  userId: '55555555-5555-4555-8555-555555555551',
                  fullName: 'Maryam Kazemi',
                  status: 'active',
                },
              ]
            : [],
        gradeLevels:
          role === 'admin'
            ? [
                {
                  id: '44444444-4444-4444-8444-444444444441',
                  code: 'grade_12_exp',
                  track: 'experimental_science',
                },
              ]
            : [],
        subjects: [],
      },
    };

    const managementReport: ManagementReportResponse = {
      reportType: 'management',
      dateRange: {
        fromDate: '2026-03-21',
        toDate: '2026-12-03',
        jalaliFrom: '1405-01-01',
        jalaliTo: '1405-09-12',
        preset: 'current_year',
      },
      generatedAt: new Date().toISOString(),
      generatedJalaliDate: '1405/09/12',
      actorName: 'Parisa Farhadi',
      actorRole: 'admin',
      appliedFilters: {
        studentId: null,
        counselorUserId: null,
        gradeLevelId: null,
        subjectId: null,
        invoiceStatus: null,
      },
      kpis: {
        totalStudents: 12,
        activeStudents: 10,
        unassignedStudents: 1,
        activeCounselors: 3,
        counselorUtilizationPercentage: 65,
        periodStudyHours: 142.5,
        periodAdherencePercentage: 88,
        periodAverageExamPercentage: 74.2,
        periodInteractionsCount: 19,
        overdueFollowUpsCount: 1,
      },
      financeSnapshot: {
        totalInvoiced: 120_000_000,
        totalCollected: 90_000_000,
        totalOutstanding: 30_000_000,
        overdueAmount: 10_000_000,
        collectionRatePercentage: 75,
      },
      rows: [
        {
          gradeLevelId: '44444444-4444-4444-8444-444444444441',
          gradeLevelCode: 'grade_12_exp',
          track: 'experimental_science',
          studentsCount: 12,
          activeStudentsCount: 10,
          periodStudyMinutes: 8550,
          periodStudyHours: 142.5,
          averageCompletionPercentage: 86.5,
          periodExamsTaken: 4,
          averageExamPercentage: 74.2,
          periodInteractionsCount: 19,
        },
      ],
    };

    const studentsReport: StudentsReportResponse = {
      reportType: 'students',
      dateRange: {
        fromDate: '2026-10-23',
        toDate: '2026-12-02',
        jalaliFrom: '1405-08-01',
        jalaliTo: '1405-09-11',
        preset: 'custom',
      },
      generatedAt: new Date().toISOString(),
      generatedJalaliDate: '1405/09/12',
      actorName: 'Parisa Farhadi',
      actorRole: 'admin',
      appliedFilters: {
        studentId: null,
        counselorUserId: null,
        gradeLevelId: null,
        subjectId: null,
        invoiceStatus: null,
      },
      kpis: {
        totalStudents: 1,
        activeStudents: 1,
        averageStudyHours: 24.5,
        averageCompletionPercentage: 91,
        averageExamPercentage: 82.4,
        totalInteractions: 4,
      },
      rows: [
        {
          studentId: '33333333-3333-4333-8333-333333333331',
          studentCode: 'STU-801',
          studentName: 'Sara Karimi',
          gradeLevelCode: 'grade_12_exp',
          track: 'experimental_science',
          enrollmentStatus: 'active',
          counselorUserId: '55555555-5555-4555-8555-555555555551',
          counselorName: 'Maryam Kazemi',
          studyMinutes: 1470,
          studyHours: 24.5,
          studySessionsCount: 8,
          averageCompletionPercentage: 91,
          examsTakenCount: 2,
          averageExamPercentage: 82.4,
          bestTScore: 6890,
          interactionsCount: 4,
        },
      ],
    };

    const financeReport: FinanceReportResponse = {
      reportType: 'finance',
      dateRange: {
        fromDate: '2026-03-21',
        toDate: '2026-12-03',
        jalaliFrom: '1405-01-01',
        jalaliTo: '1405-09-12',
        preset: 'current_year',
      },
      generatedAt: new Date().toISOString(),
      generatedJalaliDate: '1405/09/12',
      actorName: 'Neda Bahrami',
      actorRole: 'finance',
      appliedFilters: {
        studentId: null,
        counselorUserId: null,
        gradeLevelId: null,
        subjectId: null,
        invoiceStatus: null,
      },
      kpis: {
        totalContractedNet: 45_000_000,
        totalInvoiced: 45_000_000,
        totalCollected: 25_000_000,
        totalOutstanding: 20_000_000,
        overdueAmount: 0,
        collectionRatePercentage: 56,
      },
      paymentMethodBreakdown: [
        {
          paymentMethod: 'bank_transfer',
          paymentsCount: 1,
          totalAmount: 25_000_000,
        },
      ],
      rows: [
        {
          invoiceId: '66666666-6666-4666-8666-666666666661',
          invoiceNumber: 'INV-8001',
          contractNumber: 'CTR-8001',
          studentId: '33333333-3333-4333-8333-333333333331',
          studentCode: 'STU-801',
          studentName: 'Sara Karimi',
          issuedDate: '2026-11-06',
          dueDate: '2026-11-26',
          effectiveStatus: 'paid',
          totalDue: 25_000_000,
          paidAmount: 25_000_000,
          remainingBalance: 0,
          isOverdue: false,
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = resolveRequestUrl(input);
      requestedUrls.push(url);

      if (url.endsWith('/api/auth/bootstrap-status')) {
        return new Response(
          JSON.stringify({needsSetup: false, passcodeRequired: false}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/auth/login')) {
        return new Response(
          JSON.stringify({
            accessToken: 'mock-phase8-token',
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            theme: role,
            permissions: [],
            user,
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/operations/notifications')) {
        return new Response(
          JSON.stringify({notifications: [], unreadCount: 0}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/admin/dashboard')) {
        return new Response(
          JSON.stringify({
            students: {total: 12, active: 10, paused: 1, graduated: 1, withdrawn: 0, unassigned: 1},
            counselors: {active: 3, assignedCount: 10, totalCapacity: 25, utilizationPercent: 40, items: []},
            staff: {active: 6, suspended: 0, locked: 0},
            recentAssignments: [],
            recentActivity: [],
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/reports/meta')) {
        return new Response(JSON.stringify(meta), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.includes('/api/reports/students/export?format=xlsx')) {
        return new Response(new Uint8Array([80, 75, 3, 4]), {
          status: 200,
          headers: {
            'Content-Type':
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition':
              'attachment; filename="nastaran-students-1405-08-01-to-1405-09-11.xlsx"',
          },
        });
      }

      if (url.includes('/api/reports/students/export?format=pdf')) {
        return new Response(new Uint8Array([37, 80, 68, 70, 45]), {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition':
              'attachment; filename="nastaran-students-1405-08-01-to-1405-09-11.pdf"',
          },
        });
      }

      if (url.includes('/api/reports/management')) {
        return new Response(JSON.stringify(managementReport), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.includes('/api/reports/students')) {
        return new Response(JSON.stringify(studentsReport), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.includes('/api/reports/finance')) {
        return new Response(JSON.stringify(financeReport), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      return new Response(JSON.stringify({}), {status: 404});
    });

    return {requestedUrls};
  }

  async function loginAs(
    user: ReturnType<typeof userEvent.setup>,
    username: string,
  ) {
    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('auth.form.submit')}),
      ).toBeInTheDocument();
    });
    await user.type(
      screen.getByLabelText(new RegExp(t('auth.form.identifierLabel')), {
        selector: 'input',
      }),
      username,
    );
    await user.type(
      screen.getByLabelText(new RegExp(t('auth.form.passwordLabel')), {
        selector: 'input',
      }),
      'StrongPassword!123',
    );
    await user.click(screen.getByRole('button', {name: t('auth.form.submit')}));
  }

  it('allows admin to switch report tabs, validate Jalali date filters, and download Excel and PDF files', async () => {
    const {requestedUrls} = setupReportsMockBackend('admin');
    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:mock-report');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const user = userEvent.setup();
    render(<App />);
    await loginAs(user, 'admin_main');

    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('navigation.nav.reports')}),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', {name: t('navigation.nav.reports')}),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {name: t('reports.title')}),
      ).toBeInTheDocument();
    });

    // Admin sees management finance snapshot by default
    expect(
      screen.getByText(t('reports.management.financeSnapshotTitle')),
    ).toBeInTheDocument();

    // Switch to Students report tab
    await user.click(screen.getByRole('tab', {name: t('reports.tabs.students')}));
    await waitFor(() => {
      expect(screen.getByText('Sara Karimi')).toBeInTheDocument();
    });

    // Enter invalid Jalali date (1404 is not a leap year) -> client validation catches cleanly
    const fromInput = screen.getByLabelText(
      t('reports.filters.jalaliFromLabel'),
    ) as HTMLInputElement;
    const toInput = screen.getByLabelText(
      t('reports.filters.jalaliToLabel'),
    ) as HTMLInputElement;

    await user.clear(fromInput);
    await user.type(fromInput, '1404-12-30');
    await user.click(
      screen.getByRole('button', {name: t('reports.filters.applyButton')}),
    );
    expect(
      screen.getByText(t('reports.filters.invalidJalaliFrom')),
    ).toBeInTheDocument();

    // Enter valid Jalali range and apply
    await user.clear(fromInput);
    await user.type(fromInput, '1405-08-01');
    await user.clear(toInput);
    await user.type(toInput, '1405-09-11');
    await user.click(
      screen.getByRole('button', {name: t('reports.filters.applyButton')}),
    );

    await waitFor(() => {
      expect(
        requestedUrls.some((u) =>
          u.includes('/api/reports/students?jalaliFrom=1405-08-01&jalaliTo=1405-09-11'),
        ),
      ).toBe(true);
    });

    // Trigger XLSX and PDF exports
    await user.click(
      screen.getByRole('button', {name: t('reports.exports.excelButton')}),
    );
    await waitFor(() => {
      expect(
        requestedUrls.some((u) =>
          u.includes('/api/reports/students/export?format=xlsx&jalaliFrom=1405-08-01'),
        ),
      ).toBe(true);
    });

    await user.click(
      screen.getByRole('button', {name: t('reports.exports.pdfButton')}),
    );
    await waitFor(() => {
      expect(
        requestedUrls.some((u) =>
          u.includes('/api/reports/students/export?format=pdf&jalaliFrom=1405-08-01'),
        ),
      ).toBe(true);
    });

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2);
  });

  it('isolates finance role reporting to financial reports only', async () => {
    setupReportsMockBackend('finance');
    const user = userEvent.setup();
    render(<App />);
    await loginAs(user, 'finance_main');

    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('navigation.nav.reports')}),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', {name: t('navigation.nav.reports')}),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('tab', {name: t('reports.tabs.finance')}),
      ).toBeInTheDocument();
    });

    expect(
      screen.queryByRole('tab', {name: t('reports.tabs.students')}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('tab', {name: t('reports.tabs.management')}),
    ).not.toBeInTheDocument();
    expect(screen.getByText('INV-8001')).toBeInTheDocument();
  });
});
