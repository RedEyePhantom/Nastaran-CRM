import request from 'supertest';
import {afterEach, describe, expect, it} from 'vitest';
import {createApp} from '../server.ts';

const TEST_HMAC_KEY = 'phase6-operations-test-hmac-key-32chars';

describe('NASTARAN CRM Phase 6 Operations: Counseling, Notifications & Isolated Finance Ledger', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const fn = closers.pop();
      if (fn) {
        await fn();
      }
    }
  });

  async function seedOperationsFixture() {
    const appCtx = createApp({
      dbPath: ':memory:',
      hmacKey: TEST_HMAC_KEY,
      loginRateLimitMax: 100,
    });
    closers.push(appCtx.close);
    await appCtx.ensurePgReady();
    const {app} = appCtx;

    const bootstrapRes = await request(app)
      .post('/api/auth/bootstrap-admin')
      .send({
        username: 'ops_admin',
        phone: '09123000001',
        firstName: 'Parisa',
        lastName: 'Farhadi',
        password: 'AdminPassword!123',
      });
    expect(bootstrapRes.status).toBe(201);
    const adminToken = bootstrapRes.body.accessToken as string;

    const createUserAndLogin = async (payload: {
      username: string;
      phone: string;
      firstName: string;
      lastName: string;
      role: 'supervisor' | 'counselor' | 'student' | 'parent' | 'finance';
      password: string;
    }) => {
      const res = await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);
      expect(res.status).toBe(201);

      const login = await request(app).post('/api/auth/login').send({
        identifier: payload.username,
        password: payload.password,
      });
      expect(login.status).toBe(200);
      return {
        userId: res.body.user.id as string,
        token: login.body.accessToken as string,
      };
    };

    const supervisor = await createUserAndLogin({
      username: 'ops_sup',
      phone: '09123000002',
      firstName: 'Reza',
      lastName: 'Nouri',
      role: 'supervisor',
      password: 'StrongPassword!123',
    });

    const counselorA = await createUserAndLogin({
      username: 'cns_maryam',
      phone: '09123000003',
      firstName: 'Maryam',
      lastName: 'Kazemi',
      role: 'counselor',
      password: 'StrongPassword!123',
    });

    const counselorB = await createUserAndLogin({
      username: 'cns_ali',
      phone: '09123000004',
      firstName: 'Ali',
      lastName: 'Mousavi',
      role: 'counselor',
      password: 'StrongPassword!123',
    });

    const financeUser = await createUserAndLogin({
      username: 'fin_neda',
      phone: '09123000005',
      firstName: 'Neda',
      lastName: 'Bahrami',
      role: 'finance',
      password: 'StrongPassword!123',
    });

    const unlinkedParent = await createUserAndLogin({
      username: 'par_unlinked',
      phone: '09123000006',
      firstName: 'Kamran',
      lastName: 'Rad',
      role: 'parent',
      password: 'StrongPassword!123',
    });

    const catalogsRes = await request(app)
      .get('/api/admin/catalogs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catalogsRes.status).toBe(200);
    const academicYearId = catalogsRes.body.academicYears[0].id as string;
    const gradeLevelId = catalogsRes.body.gradeLevels[0].id as string;

    // Student 1 with finance-authorized parent
    const enroll1 = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'stu_sara',
        phone: '09123000010',
        firstName: 'Sara',
        lastName: 'Karimi',
        password: 'StrongPassword!123',
        studentCode: 'STU-601',
        academicYearId,
        gradeLevelId,
        dailyStudyGoalMinutes: 360,
        enrollmentStatus: 'active',
        counselorUserId: counselorA.userId,
        guardian: {
          username: 'par_karimi_fin',
          phone: '09123000011',
          firstName: 'Majid',
          lastName: 'Karimi',
          password: 'StrongPassword!123',
          relationshipType: 'father',
          canViewFinance: true,
        },
      });
    expect(enroll1.status).toBe(201);

    // Student 2 with guardian who is NOT allowed to view finance
    const enroll2 = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'stu_mina',
        phone: '09123000020',
        firstName: 'Mina',
        lastName: 'Ahmadi',
        password: 'StrongPassword!123',
        studentCode: 'STU-602',
        academicYearId,
        gradeLevelId,
        dailyStudyGoalMinutes: 300,
        enrollmentStatus: 'active',
        counselorUserId: counselorB.userId,
        guardian: {
          username: 'par_ahmadi_nofin',
          phone: '09123000021',
          firstName: 'Zeinab',
          lastName: 'Ahmadi',
          password: 'StrongPassword!123',
          relationshipType: 'mother',
          canViewFinance: false,
        },
      });
    expect(enroll2.status).toBe(201);

    const loginStudent1 = await request(app).post('/api/auth/login').send({
      identifier: 'stu_sara',
      password: 'StrongPassword!123',
    });
    const loginParentFinAllowed = await request(app)
      .post('/api/auth/login')
      .send({
        identifier: 'par_karimi_fin',
        password: 'StrongPassword!123',
      });
    const loginParentFinDenied = await request(app)
      .post('/api/auth/login')
      .send({
        identifier: 'par_ahmadi_nofin',
        password: 'StrongPassword!123',
      });

    return {
      app,
      appCtx,
      adminToken,
      supervisorToken: supervisor.token,
      counselorAToken: counselorA.token,
      counselorBToken: counselorB.token,
      financeToken: financeUser.token,
      unlinkedParentToken: unlinkedParent.token,
      student1Id: enroll1.body.student.id as string,
      student1UserId: enroll1.body.student.userId as string,
      student1Token: loginStudent1.body.accessToken as string,
      student2Id: enroll2.body.student.id as string,
      parentFinAllowedToken: loginParentFinAllowed.body.accessToken as string,
      parentFinDeniedToken: loginParentFinDenied.body.accessToken as string,
      academicYearId,
    };
  }

  it('manages calls, counseling sessions, parent meetings, private notes privacy, follow-ups, and notifications', async () => {
    const f = await seedOperationsFixture();

    // Student & finance roles are excluded from counseling workspace
    const finCounseling = await request(f.app)
      .get('/api/operations/counseling')
      .set('Authorization', `Bearer ${f.financeToken}`);
    expect(finCounseling.status).toBe(403);

    const studentCounseling = await request(f.app)
      .get('/api/operations/counseling')
      .set('Authorization', `Bearer ${f.student1Token}`);
    expect(studentCounseling.status).toBe(403);

    // Counselor A inspects counseling workspace and sees assigned student with guardian option
    const wsRes = await request(f.app)
      .get('/api/operations/counseling')
      .set('Authorization', `Bearer ${f.counselorAToken}`);
    expect(wsRes.status).toBe(200);
    expect(wsRes.body.students).toHaveLength(1);
    const guardianId = wsRes.body.students[0].guardians[0].guardianId as string;
    const guardianUserId = wsRes.body.students[0].guardians[0]
      .guardianUserId as string;

    // Unassigned counselor B cannot log interaction for student 1
    const unauthLog = await request(f.app)
      .post('/api/operations/interactions')
      .set('Authorization', `Bearer ${f.counselorBToken}`)
      .send({
        studentId: f.student1Id,
        channel: 'phone_call',
        occurredAt: new Date().toISOString(),
        durationMinutes: 15,
        summary: 'Unauthorized check-in attempt',
        followUpStatus: 'none',
      });
    expect(unauthLog.status).toBe(403);

    // Counselor A logs a phone call
    const callRes = await request(f.app)
      .post('/api/operations/interactions')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        studentId: f.student1Id,
        channel: 'phone_call',
        occurredAt: new Date().toISOString(),
        durationMinutes: 20,
        summary: 'Weekly pacing phone call with student',
        followUpStatus: 'none',
      });
    expect(callRes.status).toBe(201);

    // Counselor A logs a private in-person session with overdue follow-up date
    const sessionRes = await request(f.app)
      .post('/api/operations/interactions')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        studentId: f.student1Id,
        channel: 'in_person',
        occurredAt: new Date().toISOString(),
        durationMinutes: 45,
        summary: 'Discussed physics exam stress and study schedule adjustments',
        privateNotes: 'Confidential counselor clinical note: monitor anxiety levels',
        followUpStatus: 'pending',
        followUpDate: '2020-01-10',
      });
    expect(sessionRes.status).toBe(201);
    const sessionId = sessionRes.body.interaction.id as string;

    // Counselor A logs a parent meeting linked to guardian
    const meetingRes = await request(f.app)
      .post('/api/operations/interactions')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        studentId: f.student1Id,
        guardianId,
        channel: 'parent_meeting',
        occurredAt: new Date().toISOString(),
        durationMinutes: 40,
        summary: 'Parent alignment meeting on home study environment',
        privateNotes: 'Private parent coordination note',
        followUpStatus: 'pending',
        followUpDate: '2099-05-01',
      });
    expect(meetingRes.status).toBe(201);

    // Counselor sees privateNotes & overdue counter
    const counselorWs = await request(f.app)
      .get('/api/operations/counseling')
      .set('Authorization', `Bearer ${f.counselorAToken}`);
    expect(counselorWs.status).toBe(200);
    expect(counselorWs.body.summary.totalInteractions).toBe(3);
    expect(counselorWs.body.summary.pendingFollowUps).toBe(2);
    expect(counselorWs.body.summary.overdueFollowUps).toBe(1);
    const counselorSession = counselorWs.body.interactions.find(
      (i: {id: string}) => i.id === sessionId,
    );
    expect(counselorSession.privateNotes).toContain('Confidential counselor');
    expect(counselorSession.isOverdue).toBe(true);

    // Parent can read interactions for linked student, but privateNotes MUST be null
    const parentWs = await request(f.app)
      .get('/api/operations/counseling')
      .set('Authorization', `Bearer ${f.parentFinAllowedToken}`);
    expect(parentWs.status).toBe(200);
    expect(parentWs.body.canWrite).toBe(false);
    expect(parentWs.body.interactions).toHaveLength(3);
    for (const row of parentWs.body.interactions) {
      expect(row.privateNotes).toBeNull();
    }

    // Supervisor can inspect interactions including privateNotes
    const supWs = await request(f.app)
      .get('/api/operations/counseling')
      .set('Authorization', `Bearer ${f.supervisorToken}`);
    expect(supWs.status).toBe(200);
    expect(
      supWs.body.interactions.find((i: {id: string}) => i.id === sessionId)
        .privateNotes,
    ).toContain('Confidential counselor');

    // Counselor completes overdue follow-up
    const completeRes = await request(f.app)
      .patch(`/api/operations/interactions/${sessionId}/follow-up`)
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({followUpStatus: 'completed'});
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.interaction.followUpStatus).toBe('completed');

    // Counselor cannot dispatch financial payment_due notifications
    const forbiddenNotif = await request(f.app)
      .post('/api/operations/notifications')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        recipientUserId: guardianUserId,
        category: 'payment_due',
        titleKey: 'operations.notifications.invoiceIssued',
      });
    expect(forbiddenNotif.status).toBe(403);

    // Parent reads automatic notifications from parent meeting and marks read + read-all
    const parentInbox = await request(f.app)
      .get('/api/operations/notifications')
      .set('Authorization', `Bearer ${f.parentFinAllowedToken}`);
    expect(parentInbox.status).toBe(200);
    expect(parentInbox.body.unreadCount).toBeGreaterThanOrEqual(1);

    const firstNotifId = parentInbox.body.notifications[0].id as string;
    const markOne = await request(f.app)
      .patch(`/api/operations/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${f.parentFinAllowedToken}`);
    expect(markOne.status).toBe(200);
    expect(markOne.body.notification.isRead).toBe(true);

    const markAll = await request(f.app)
      .post('/api/operations/notifications/read-all')
      .set('Authorization', `Bearer ${f.parentFinAllowedToken}`);
    expect(markAll.status).toBe(200);

    const inboxAfter = await request(f.app)
      .get('/api/operations/notifications')
      .set('Authorization', `Bearer ${f.parentFinAllowedToken}`);
    expect(inboxAfter.body.unreadCount).toBe(0);
  });

  it('enforces strict financial role isolation, transactional installments, duplicate protection, reversals, and immutable audit history', async () => {
    const f = await seedOperationsFixture();

    // Educational roles & denied/unlinked parents MUST be blocked from all financial data
    for (const token of [
      f.supervisorToken,
      f.counselorAToken,
      f.student1Token,
      f.unlinkedParentToken,
      f.parentFinDeniedToken,
    ]) {
      const res = await request(f.app)
        .get('/api/operations/finance/overview')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
    }

    // Finance cannot send educational study_plan notifications
    const finWrongNotif = await request(f.app)
      .post('/api/operations/notifications')
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({
        recipientUserId: f.student1UserId,
        category: 'study_plan',
        titleKey: 'operations.notifications.customTitleDefault',
      });
    expect(finWrongNotif.status).toBe(403);

    // Finance creates tuition contract for Student 1 (net = 230,000,000 IRR)
    const contractRes = await request(f.app)
      .post('/api/operations/finance/contracts')
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({
        contractNumber: 'CNT-601-2026',
        studentId: f.student1Id,
        academicYearId: f.academicYearId,
        totalAmount: 240000000,
        discountAmount: 10000000,
        signedDate: '2026-09-01',
      });
    expect(contractRes.status).toBe(201);
    const contractId = contractRes.body.contract.id as string;

    // Duplicate contract number rejected
    const dupContract = await request(f.app)
      .post('/api/operations/finance/contracts')
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({
        contractNumber: 'CNT-601-2026',
        studentId: f.student1Id,
        academicYearId: f.academicYearId,
        totalAmount: 100000000,
        discountAmount: 0,
        signedDate: '2026-09-01',
      });
    expect(dupContract.status).toBe(409);

    // Generate 3 installments transactionally; remainder guarantees exact sum = 230,000,000
    const instRes = await request(f.app)
      .post(`/api/operations/finance/contracts/${contractId}/installments`)
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({
        installmentCount: 3,
        firstDueDate: '2020-01-15',
        intervalDays: 30,
        invoicePrefix: 'INS601',
      });
    expect(instRes.status).toBe(201);
    expect(instRes.body.invoices).toHaveLength(3);
    const sumInstallments = (
      instRes.body.invoices as Array<{totalDue: number}>
    ).reduce((acc, inv) => acc + inv.totalDue, 0);
    expect(sumInstallments).toBe(230000000);

    const inv1 = instRes.body.invoices[0];
    const inv2 = instRes.body.invoices[1];
    const inv3 = instRes.body.invoices[2];

    // Issuing another invoice against fully-scheduled contract fails
    const exceedContract = await request(f.app)
      .post('/api/operations/finance/invoices')
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({
        invoiceNumber: 'INV-EXTRA-1',
        contractId,
        studentId: f.student1Id,
        totalDue: 1000000,
        issuedDate: '2026-09-02',
        dueDate: '2026-09-10',
      });
    expect(exceedContract.status).toBe(400);
    expect(exceedContract.body.errorCode).toBe('CONTRACT_LIMIT_EXCEEDED');

    // Record partial payment on installment 1
    const pay1Res = await request(f.app)
      .post('/api/operations/finance/payments')
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({
        invoiceId: inv1.id,
        amountPaid: 30000000,
        paymentMethod: 'card_to_card',
        trackingCode: 'SHETAB-998877',
        notes: 'First partial receipt',
      });
    expect(pay1Res.status).toBe(201);
    expect(pay1Res.body.payment.invoiceStatus).toBe('partial');
    const payment1Id = pay1Res.body.payment.id as string;

    // Duplicate tracking code rejected (409)
    const dupPayRes = await request(f.app)
      .post('/api/operations/finance/payments')
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({
        invoiceId: inv2.id,
        amountPaid: 10000000,
        paymentMethod: 'card_to_card',
        trackingCode: 'SHETAB-998877',
      });
    expect(dupPayRes.status).toBe(409);
    expect(dupPayRes.body.errorCode).toBe('DUPLICATE_TRACKING_CODE');

    // Overpayment exceeding invoice balance rejected (400)
    const overPayRes = await request(f.app)
      .post('/api/operations/finance/payments')
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({
        invoiceId: inv1.id,
        amountPaid: inv1.totalDue,
        paymentMethod: 'pos',
        trackingCode: 'POS-OVERPAY-1',
      });
    expect(overPayRes.status).toBe(400);
    expect(overPayRes.body.errorCode).toBe('PAYMENT_EXCEEDS_BALANCE');

    // Voiding invoice with confirmed payment rejected (409)
    const voidWithPaymentRes = await request(f.app)
      .post(`/api/operations/finance/invoices/${inv1.id}/void`)
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({});
    expect(voidWithPaymentRes.status).toBe(409);

    // Voiding unpaid installment 3 succeeds
    const voidUnpaidRes = await request(f.app)
      .post(`/api/operations/finance/invoices/${inv3.id}/void`)
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({reason: 'Discount adjusted'});
    expect(voidUnpaidRes.status).toBe(200);
    expect(voidUnpaidRes.body.invoice.status).toBe('void');

    // Parent with can_view_finance=true can read balances & invoices, cannot write or view audit log
    const parentFinanceRes = await request(f.app)
      .get('/api/operations/finance/overview')
      .set('Authorization', `Bearer ${f.parentFinAllowedToken}`);
    expect(parentFinanceRes.status).toBe(200);
    expect(parentFinanceRes.body.canWrite).toBe(false);
    expect(parentFinanceRes.body.summary.totalCollected).toBe(30000000);

    const parentWriteAttempt = await request(f.app)
      .post('/api/operations/finance/payments')
      .set('Authorization', `Bearer ${f.parentFinAllowedToken}`)
      .send({
        invoiceId: inv2.id,
        amountPaid: 1000,
        paymentMethod: 'cash',
        trackingCode: 'PAR-HACK-1',
      });
    expect(parentWriteAttempt.status).toBe(403);

    const parentAuditAttempt = await request(f.app)
      .get('/api/operations/finance/audit-history')
      .set('Authorization', `Bearer ${f.parentFinAllowedToken}`);
    expect(parentAuditAttempt.status).toBe(403);

    // Reverse payment 1 -> ledger retains reversed record and restores invoice to unpaid
    const reverseRes = await request(f.app)
      .post(`/api/operations/finance/payments/${payment1Id}/reverse`)
      .set('Authorization', `Bearer ${f.financeToken}`)
      .send({reason: 'Bank reconciliation returned transaction'});
    expect(reverseRes.status).toBe(200);
    expect(reverseRes.body.payment.status).toBe('reversed');
    expect(reverseRes.body.payment.invoiceStatus).toBe('unpaid');

    // Immutable financial audit history shows full sequence for finance & admin
    const auditRes = await request(f.app)
      .get('/api/operations/finance/audit-history')
      .set('Authorization', `Bearer ${f.financeToken}`);
    expect(auditRes.status).toBe(200);
    const actions = (auditRes.body.events as Array<{action: string}>).map(
      (e) => e.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'contract.created',
        'installments.generated',
        'payment.recorded',
        'invoice.voided',
        'payment.reversed',
      ]),
    );

    // Database immutability trigger prevents hard DELETE on payments or invoices
    const pg = await f.appCtx.ensurePgReady();
    await expect(
      pg.query('DELETE FROM payments WHERE id = $1', [payment1Id]),
    ).rejects.toThrow();
    await expect(
      pg.query('DELETE FROM invoices WHERE id = $1', [inv1.id]),
    ).rejects.toThrow();
  });
});
