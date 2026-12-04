import {render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import App from '../src/App';
import {t} from '../src/lib/i18n';
import type {
  AuthenticatedUser,
  CounselingWorkspaceResponse,
  FinanceAuditEvent,
  FinanceOverviewResponse,
  InteractionRecord,
  PlatformNotification,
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

describe('NASTARAN CRM Phase 6 Counseling, Notifications & Finance UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupMockBackend(role: 'counselor' | 'finance' | 'parent') {
    const studentId = '11111111-1111-4111-8111-111111111111';
    const studentUserId = '22222222-2222-4222-8222-222222222222';
    const guardianId = '33333333-3333-4333-8333-333333333333';
    const guardianUserId = '44444444-4444-4444-8444-444444444444';
    const counselorUserId = '55555555-5555-4555-8555-555555555555';
    const yearId = '66666666-6666-4666-8666-666666666666';

    const user: AuthenticatedUser =
      role === 'counselor'
        ? {
            id: counselorUserId,
            username: 'cns_maryam',
            phone: '09120000002',
            firstName: 'Maryam',
            lastName: 'Kazemi',
            role: 'counselor',
            status: 'active',
            failedLoginCount: 0,
            lockedUntil: null,
            lastLoginAt: null,
            createdAt: new Date().toISOString(),
          }
        : role === 'finance'
          ? {
              id: '77777777-7777-4777-8777-777777777777',
              username: 'fin_neda',
              phone: '09120000005',
              firstName: 'Neda',
              lastName: 'Bahrami',
              role: 'finance',
              status: 'active',
              failedLoginCount: 0,
              lockedUntil: null,
              lastLoginAt: null,
              createdAt: new Date().toISOString(),
            }
          : {
              id: guardianUserId,
              username: 'par_karimi',
              phone: '09120000011',
              firstName: 'Majid',
              lastName: 'Karimi',
              role: 'parent',
              status: 'active',
              failedLoginCount: 0,
              lockedUntil: null,
              lastLoginAt: null,
              createdAt: new Date().toISOString(),
            };

    const notifications: PlatformNotification[] = [
      {
        id: '88888888-8888-4888-8888-888888888881',
        category: 'follow_up',
        titleKey: 'operations.notifications.followUpScheduled',
        messagePayload: {studentName: 'Sara Karimi'},
        actionUrl: '/counseling',
        isRead: false,
        readAt: null,
        createdAt: new Date().toISOString(),
      },
    ];

    const interactions: InteractionRecord[] = [
      {
        id: '99999999-9999-4999-8999-999999999991',
        studentId,
        studentCode: 'STU-601',
        studentName: 'Sara Karimi',
        counselorUserId,
        counselorName: 'Maryam Kazemi',
        guardianId: null,
        guardianName: null,
        channel: 'phone_call',
        occurredAt: new Date().toISOString(),
        durationMinutes: 15,
        summary: 'Initial phone check-in completed',
        privateNotes: role === 'parent' ? null : 'Private observation note',
        followUpDate: '2020-01-10',
        reminderAt: null,
        followUpStatus: 'pending',
        isOverdue: true,
        createdAt: new Date().toISOString(),
      },
    ];

    const contracts: FinanceOverviewResponse['contracts'] = [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        contractNumber: 'CNT-601-2026',
        studentId,
        studentCode: 'STU-601',
        studentName: 'Sara Karimi',
        academicYearId: yearId,
        academicYearCode: '1405-1406',
        totalAmount: 150000000,
        discountAmount: 0,
        netAmount: 150000000,
        invoicedTotal: 50000000,
        unscheduledAmount: 100000000,
        paidTotal: 0,
        remainingBalance: 150000000,
        installmentsCount: 1,
        signedDate: '2026-09-01',
        status: 'active',
      },
    ];

    const invoices: FinanceOverviewResponse['invoices'] = [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
        invoiceNumber: 'INV-601-P1',
        contractId: contracts[0].id,
        contractNumber: 'CNT-601-2026',
        studentId,
        studentCode: 'STU-601',
        studentName: 'Sara Karimi',
        totalDue: 50000000,
        paidAmount: 0,
        remainingBalance: 50000000,
        issuedDate: '2026-09-01',
        dueDate: '2026-10-01',
        status: 'unpaid',
        effectiveStatus: 'unpaid',
        isOverdue: false,
        paymentsCount: 0,
      },
    ];

    const payments: FinanceOverviewResponse['payments'] = [];
    const auditEvents: FinanceAuditEvent[] = [
      {
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
        actorUserId: user.id,
        actorName: 'Neda Bahrami',
        action: 'contract.created',
        targetEntity: 'tuition_contracts',
        targetRecordId: contracts[0].id,
        correlationId: 'corr-601',
        metadata: {contractNumber: 'CNT-601-2026'},
        createdAt: new Date().toISOString(),
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = resolveRequestUrl(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const body =
        typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

      if (url.endsWith('/api/auth/bootstrap-status')) {
        return new Response(
          JSON.stringify({needsSetup: false, passcodeRequired: false}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/auth/login') && method === 'POST') {
        return new Response(
          JSON.stringify({
            accessToken: 'phase6-ui-token',
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            theme: role,
            permissions: [],
            user,
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/operations/notifications') && method === 'GET') {
        return new Response(
          JSON.stringify({
            notifications,
            unreadCount: notifications.filter((n) => !n.isRead).length,
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (
        url.includes('/api/operations/notifications/') &&
        url.endsWith('/read') &&
        method === 'PATCH'
      ) {
        const id = url.split('/').slice(-2, -1)[0];
        const target = notifications.find((n) => n.id === id);
        if (target) {
          target.isRead = true;
          target.readAt = new Date().toISOString();
        }
        return new Response(JSON.stringify({notification: {id, isRead: true}}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.includes('/api/operations/counseling') && method === 'GET') {
        const payload: CounselingWorkspaceResponse = {
          students: [
            {
              id: studentId,
              userId: studentUserId,
              studentCode: 'STU-601',
              firstName: 'Sara',
              lastName: 'Karimi',
              gradeLevelCode: 'grade_12_exp',
              guardians: [
                {
                  guardianId,
                  guardianUserId,
                  fullName: 'Majid Karimi',
                  relationshipType: 'father',
                },
              ],
            },
          ],
          interactions,
          summary: {
            totalInteractions: interactions.length,
            callsCount: interactions.filter((i) => i.channel === 'phone_call')
              .length,
            sessionsCount: interactions.filter(
              (i) => i.channel === 'in_person' || i.channel === 'online_video',
            ).length,
            parentMeetingsCount: interactions.filter(
              (i) => i.channel === 'parent_meeting',
            ).length,
            pendingFollowUps: interactions.filter(
              (i) => i.followUpStatus === 'pending',
            ).length,
            overdueFollowUps: interactions.filter((i) => i.isOverdue).length,
          },
          canWrite: role === 'counselor',
        };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/operations/interactions') && method === 'POST') {
        const created: InteractionRecord = {
          id: `99999999-9999-4999-8999-99999999999${interactions.length + 1}`,
          studentId: body.studentId,
          studentCode: 'STU-601',
          studentName: 'Sara Karimi',
          counselorUserId,
          counselorName: 'Maryam Kazemi',
          guardianId: body.guardianId ?? null,
          guardianName: body.guardianId ? 'Majid Karimi' : null,
          channel: body.channel,
          occurredAt: body.occurredAt,
          durationMinutes: body.durationMinutes,
          summary: body.summary,
          privateNotes: body.privateNotes ?? null,
          followUpDate: body.followUpDate ?? null,
          reminderAt: null,
          followUpStatus: body.followUpStatus ?? 'none',
          isOverdue: false,
          createdAt: new Date().toISOString(),
        };
        interactions.unshift(created);
        return new Response(JSON.stringify({interaction: created}), {
          status: 201,
          headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.includes('/follow-up') && method === 'PATCH') {
        const id = url.split('/').slice(-2, -1)[0];
        const target = interactions.find((i) => i.id === id);
        if (target) {
          target.followUpStatus = body.followUpStatus;
          target.isOverdue = false;
        }
        return new Response(JSON.stringify({interaction: target}), {
          status: 200,
          headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.includes('/api/operations/finance/overview') && method === 'GET') {
        const totalInvoiced = invoices.reduce((a, b) => a + b.totalDue, 0);
        const totalCollected = payments
          .filter((p) => p.status === 'confirmed')
          .reduce((a, b) => a + b.amountPaid, 0);
        const payload: FinanceOverviewResponse = {
          students: [
            {
              id: studentId,
              userId: studentUserId,
              studentCode: 'STU-601',
              firstName: 'Sara',
              lastName: 'Karimi',
              academicYearId: yearId,
              gradeLevelCode: 'grade_12_exp',
            },
          ],
          academicYears: [{id: yearId, code: '1405-1406', isActive: true}],
          contracts,
          invoices,
          payments,
          studentBalances: [
            {
              studentId,
              studentCode: 'STU-601',
              studentName: 'Sara Karimi',
              totalInvoiced,
              totalPaid: totalCollected,
              outstandingBalance: totalInvoiced - totalCollected,
              overdueAmount: 0,
              invoicesCount: invoices.length,
            },
          ],
          summary: {
            totalContractedNet: contracts.reduce((a, b) => a + b.netAmount, 0),
            totalInvoiced,
            totalCollected,
            totalOutstanding: totalInvoiced - totalCollected,
            overdueAmount: 0,
            overdueInvoicesCount: 0,
            collectionRatePercentage:
              totalInvoiced > 0
                ? Math.round((totalCollected / totalInvoiced) * 100)
                : 0,
          },
          canWrite: role === 'finance',
        };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: {'Content-Type': 'application/json'}},
        );
      }

      if (
        url.endsWith('/api/operations/finance/audit-history') &&
        method === 'GET'
      ) {
        return new Response(JSON.stringify({events: auditEvents}), {
          status: 200,
          headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/operations/finance/payments') && method === 'POST') {
        if (
          payments.some((p) => p.trackingCode === String(body.trackingCode))
        ) {
          return new Response(
            JSON.stringify({
              errorCode: 'DUPLICATE_TRACKING_CODE',
              message: 'Duplicate tracking code',
            }),
            {status: 409, headers: {'Content-Type': 'application/json'}},
          );
        }
        const inv = invoices.find((i) => i.id === body.invoiceId)!;
        inv.paidAmount += body.amountPaid;
        inv.remainingBalance -= body.amountPaid;
        inv.status = inv.remainingBalance === 0 ? 'paid' : 'partial';
        inv.effectiveStatus = inv.status;
        payments.unshift({
          id: `dddddddd-dddd-4ddd-8ddd-ddddddddddd${payments.length + 1}`,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          studentId,
          studentCode: 'STU-601',
          studentName: 'Sara Karimi',
          amountPaid: body.amountPaid,
          paymentMethod: body.paymentMethod,
          trackingCode: body.trackingCode,
          status: 'confirmed',
          paidAt: new Date().toISOString(),
          recordedByName: 'Neda Bahrami',
          notes: body.notes ?? null,
        });
        auditEvents.unshift({
          id: `cccccccc-cccc-4ccc-8ccc-ccccccccccc${auditEvents.length + 1}`,
          actorUserId: user.id,
          actorName: 'Neda Bahrami',
          action: 'payment.recorded',
          targetEntity: 'payments',
          targetRecordId: payments[0].id,
          correlationId: 'corr-pay-1',
          metadata: {trackingCode: body.trackingCode},
          createdAt: new Date().toISOString(),
        });
        return new Response(JSON.stringify({payment: payments[0]}), {
          status: 201,
          headers: {'Content-Type': 'application/json'}},
        );
      }

      return new Response(JSON.stringify({}), {
        status: 404,
        headers: {'Content-Type': 'application/json'},
      });
    });
  }

  async function loginViaForm(
    user: ReturnType<typeof userEvent.setup>,
    identifier: string,
  ) {
    render(<App />);
    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('auth.form.submit')}),
      ).toBeInTheDocument();
    });
    await user.type(
      screen.getByLabelText(new RegExp(t('auth.form.identifierLabel')), {
        selector: 'input',
      }),
      identifier,
    );
    await user.type(
      screen.getByLabelText(new RegExp(t('auth.form.passwordLabel')), {
        selector: 'input',
      }),
      'StrongPassword!123',
    );
    await user.click(screen.getByRole('button', {name: t('auth.form.submit')}));
  }

  it('allows counselor to inspect notifications, log a parent meeting, and complete an overdue follow-up', async () => {
    setupMockBackend('counselor');
    const user = userEvent.setup();
    await loginViaForm(user, 'cns_maryam');

    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('operations.notifications.bellLabel')}),
      ).toBeInTheDocument();
    });

    // Open notification popover & mark notification read
    await user.click(
      screen.getByRole('button', {name: t('operations.notifications.bellLabel')}),
    );
    expect(
      screen.getByText(t('operations.notifications.followUpScheduled')),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', {name: t('operations.notifications.markRead')}),
    );

    // Navigate to Counseling & Follow-Ups
    await user.click(
      screen.getByRole('button', {name: t('navigation.nav.counseling')}),
    );
    await waitFor(() => {
      expect(
        screen.getByText('Initial phone check-in completed'),
      ).toBeInTheDocument();
    });

    // Log a new parent meeting
    await user.click(
      screen.getByRole('button', {name: t('operations.counseling.logButton')}),
    );
    const modal = screen.getByRole('dialog', {
      name: t('operations.counseling.modalCreateTitle'),
    });
    await user.selectOptions(
      within(modal).getByLabelText(
        new RegExp(t('operations.counseling.channelLabel')),
      ),
      'parent_meeting',
    );
    await user.type(
      within(modal).getByLabelText(
        new RegExp(t('operations.counseling.summaryLabel')),
      ),
      'Aligned home weekly study plan with father',
    );
    await user.click(
      within(modal).getByRole('button', {name: t('actions.save')}),
    );

    await waitFor(() => {
      expect(
        screen.getByText('Aligned home weekly study plan with father'),
      ).toBeInTheDocument();
    });

    // Complete pending follow-up
    const completeButtons = screen.getAllByRole('button', {
      name: t('operations.counseling.completeFollowUp'),
    });
    await user.click(completeButtons[0]);

    await waitFor(() => {
      expect(
        screen.getByText(t('operations.counseling.followUpUpdated')),
      ).toBeInTheDocument();
    });
  });

  it('allows finance operator to record payments, surfaces duplicate tracking code protection, and displays immutable audit history', async () => {
    setupMockBackend('finance');
    const user = userEvent.setup();
    await loginViaForm(user, 'fin_neda');

    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('navigation.nav.finance')}),
      ).toBeInTheDocument();
    });

    // Finance must never see counseling or staff links
    expect(
      screen.queryByRole('button', {name: t('navigation.nav.counseling')}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {name: t('navigation.nav.staff')}),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {name: t('navigation.nav.finance')}),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: t('operations.finance.recordPaymentButton'),
        }),
      ).toBeInTheDocument();
    });

    // Record first payment
    await user.click(
      screen.getByRole('button', {
        name: t('operations.finance.recordPaymentButton'),
      }),
    );
    const modal1 = screen.getByRole('dialog', {
      name: t('operations.finance.paymentModalTitle'),
    });
    const amountInput = within(modal1).getByLabelText(
      t('operations.finance.paymentAmountLabel'),
      {exact: false, selector: 'input'},
    );
    await user.clear(amountInput);
    await user.type(amountInput, '20000000');
    const trackingInput = within(modal1).getByLabelText(
      t('operations.finance.trackingCodeLabel'),
      {exact: false, selector: 'input'},
    );
    await user.clear(trackingInput);
    await user.type(trackingInput, 'SHETAB-UI-101');
    await user.click(
      within(modal1).getByRole('button', {name: t('actions.confirm')}),
    );

    await waitFor(() => {
      expect(
        screen.getByText(t('operations.finance.paymentSaveSuccess')),
      ).toBeInTheDocument();
    });

    // Attempt duplicate tracking code -> shows localized duplicate error
    await user.click(
      screen.getByRole('button', {
        name: t('operations.finance.recordPaymentButton'),
      }),
    );
    const modal2 = screen.getByRole('dialog', {
      name: t('operations.finance.paymentModalTitle'),
    });
    const trackingInput2 = within(modal2).getByLabelText(
      t('operations.finance.trackingCodeLabel'),
      {exact: false, selector: 'input'},
    );
    await user.clear(trackingInput2);
    await user.type(trackingInput2, 'SHETAB-UI-101');
    await user.click(
      within(modal2).getByRole('button', {name: t('actions.confirm')}),
    );

    await waitFor(() => {
      expect(
        within(modal2).getByText(
          t('operations.finance.duplicateTrackingError'),
        ),
      ).toBeInTheDocument();
    });
    await user.click(
      within(modal2).getByRole('button', {name: t('actions.cancel')}),
    );

    // Inspect immutable financial audit history tab
    await user.click(
      screen.getByRole('button', {name: t('operations.finance.tabs.audit')}),
    );
    await waitFor(() => {
      expect(
        screen.getByText(
          t('operations.finance.auditActionsMap.payment.recorded'),
        ),
      ).toBeInTheDocument();
    });
  });

  it('renders parent finance view strictly read-only without write controls or audit tab', async () => {
    setupMockBackend('parent');
    const user = userEvent.setup();
    await loginViaForm(user, 'par_karimi');

    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('navigation.nav.finance')}),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', {name: t('navigation.nav.finance')}),
    );

    await waitFor(() => {
      expect(
        screen.getByText(t('operations.finance.readOnlyNotice')),
      ).toBeInTheDocument();
    });

    expect(
      screen.queryByRole('button', {
        name: t('operations.finance.recordPaymentButton'),
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {name: t('operations.finance.tabs.audit')}),
    ).not.toBeInTheDocument();
  });
});
