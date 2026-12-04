import ExcelJS from 'exceljs';
import request from 'supertest';
import {afterEach, describe, expect, it} from 'vitest';
import {createApp} from '../server.ts';
import {
  formatJalaliNumeric,
  gregorianIsoToJalali,
  isJalaliLeapYear,
  jalaliToGregorianIso,
  parseJalaliDateString,
} from '../src/lib/jalali.ts';

const TEST_HMAC_KEY = 'phase8-reports-test-hmac-key-32chars';

function parseBinaryResponse(
  res: request.Response,
  callback: (err: Error | null, body: Buffer) => void,
) {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer | string) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  });
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (err: Error) => callback(err, Buffer.alloc(0)));
}

describe('NASTARAN CRM Phase 8 Reporting, Jalali Filtering, Authorization & Exports', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const fn = closers.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it('converts Jalali and Gregorian dates accurately across leap and non-leap years', () => {
    expect(isJalaliLeapYear(1403)).toBe(true);
    expect(isJalaliLeapYear(1404)).toBe(false);
    expect(isJalaliLeapYear(1405)).toBe(false);
    expect(isJalaliLeapYear(1408)).toBe(true);

    expect(jalaliToGregorianIso('1403-12-30')).toBe('2025-03-20');
    expect(jalaliToGregorianIso('1404-01-01')).toBe('2025-03-21');
    expect(jalaliToGregorianIso('1405-09-11')).toBe('2026-12-02');
    expect(
      jalaliToGregorianIso('\u06F1\u06F4\u06F0\u06F5/\u06F0\u06F9/\u06F1\u06F1'),
    ).toBe('2026-12-02');

    expect(gregorianIsoToJalali('2025-03-20')).toBe('1403-12-30');
    expect(gregorianIsoToJalali('2026-12-02')).toBe('1405-09-11');
    expect(formatJalaliNumeric('2026-12-02')).toBe(
      '\u06F1\u06F4\u06F0\u06F5/\u06F0\u06F9/\u06F1\u06F1',
    );

    expect(parseJalaliDateString('1404-12-30')).toBeNull();
    expect(parseJalaliDateString('1405-13-01')).toBeNull();
    expect(parseJalaliDateString('1405-06-31')).not.toBeNull();
    expect(parseJalaliDateString('1405-07-31')).toBeNull();
  });

  async function seedReportsFixture() {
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
        username: 'p8_admin',
        phone: '09125000001',
        firstName: 'Parisa',
        lastName: 'Farhadi',
        password: 'AdminPassword!123',
      });
    expect(bootstrapRes.status).toBe(201);
    const adminToken = bootstrapRes.body.accessToken as string;

    const createAndLogin = async (payload: {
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

    const supervisor = await createAndLogin({
      username: 'p8_sup',
      phone: '09125000002',
      firstName: 'Reza',
      lastName: 'Nouri',
      role: 'supervisor',
      password: 'StrongPassword!123',
    });

    const counselorA = await createAndLogin({
      username: 'p8_cns_a',
      phone: '09125000003',
      firstName: 'Maryam',
      lastName: 'Kazemi',
      role: 'counselor',
      password: 'StrongPassword!123',
    });

    const counselorB = await createAndLogin({
      username: 'p8_cns_b',
      phone: '09125000004',
      firstName: 'Saeed',
      lastName: 'Rahimi',
      role: 'counselor',
      password: 'StrongPassword!123',
    });

    const financeUser = await createAndLogin({
      username: 'p8_fin',
      phone: '09125000005',
      firstName: 'Neda',
      lastName: 'Bahrami',
      role: 'finance',
      password: 'StrongPassword!123',
    });

    await request(app)
      .patch(`/api/admin/counselors/${counselorA.userId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({specialtyTrack: 'experimental_science', maxCapacity: 20});

    await request(app)
      .patch(`/api/admin/counselors/${counselorB.userId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({specialtyTrack: 'math_physics', maxCapacity: 10});

    const catalogsRes = await request(app)
      .get('/api/admin/catalogs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catalogsRes.status).toBe(200);
    const academicYearId = catalogsRes.body.academicYears[0].id as string;
    const gradeLevelId = catalogsRes.body.gradeLevels[0].id as string;

    const enroll1 = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'p8_stu_1',
        phone: '09125000010',
        firstName: 'Sara',
        lastName: 'Karimi',
        password: 'StrongPassword!123',
        studentCode: 'STU-801',
        academicYearId,
        gradeLevelId,
        enrollmentStatus: 'active',
        dailyStudyGoalMinutes: 240,
        guardian: {
          username: 'p8_par_1',
          phone: '09125000011',
          firstName: 'Majid',
          lastName: 'Karimi',
          password: 'StrongPassword!123',
          relationshipType: 'father',
          canViewFinance: true,
        },
      });
    expect(enroll1.status).toBe(201);
    const student1Id = enroll1.body.student.id as string;

    const enroll2 = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'p8_stu_2',
        phone: '09125000012',
        firstName: 'Navid',
        lastName: 'Tehrani',
        password: 'StrongPassword!123',
        studentCode: 'STU-802',
        academicYearId,
        gradeLevelId,
        enrollmentStatus: 'active',
        dailyStudyGoalMinutes: 180,
      });
    expect(enroll2.status).toBe(201);
    const student2Id = enroll2.body.student.id as string;

    const stu1Login = await request(app).post('/api/auth/login').send({
      identifier: 'p8_stu_1',
      password: 'StrongPassword!123',
    });
    const par1Login = await request(app).post('/api/auth/login').send({
      identifier: 'p8_par_1',
      password: 'StrongPassword!123',
    });

    await request(app)
      .post('/api/admin/assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({studentId: student1Id, counselorUserId: counselorA.userId});
    await request(app)
      .post('/api/admin/assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({studentId: student2Id, counselorUserId: counselorB.userId});

    const eduCtxRes = await request(app)
      .get('/api/education/context')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(eduCtxRes.status).toBe(200);
    const subjects = eduCtxRes.body.subjects as Array<{id: string; code: string}>;
    const physicsId =
      subjects.find((s) => s.code === 'physics')?.id ?? subjects[0].id;
    const chemistryId =
      subjects.find((s) => s.code === 'chemistry')?.id ?? subjects[1].id;

    // Seed two distinct dates in 1405:
    // Date A: 1405-08-15 (2026-11-06)
    // Date B: 1405-09-05 (2026-11-26)
    const dateA = jalaliToGregorianIso('1405-08-15');
    const dateB = jalaliToGregorianIso('1405-09-05');

    const planRes = await request(app)
      .post('/api/education/study-plans')
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({
        studentId: student1Id,
        title: '=SUM(A1:A2) Plan Check',
        weekStartDate: dateA,
        weekEndDate: dateB,
        status: 'published',
        items: [
          {
            subjectId: physicsId,
            scheduledDate: dateA,
            topic: 'Dynamics',
            plannedMinutes: 120,
            plannedTestCount: 30,
            priority: 'high',
          },
          {
            subjectId: chemistryId,
            scheduledDate: dateB,
            topic: 'Thermodynamics',
            plannedMinutes: 180,
            plannedTestCount: 40,
            priority: 'normal',
          },
        ],
      });
    expect(planRes.status).toBe(201);

    // Study logs: 90 mins on Date A (student1), 150 mins on Date B (student1), 60 mins on Date B (student2)
    const log1 = await request(app)
      .post('/api/education/study-logs')
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({
        studentId: student1Id,
        subjectId: physicsId,
        studyDate: dateA,
        actualMinutes: 90,
        completedTestCount: 25,
        completionPercentage: 75,
        qualityScore: 4,
      });
    expect(log1.status).toBe(201);

    const log2 = await request(app)
      .post('/api/education/study-logs')
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({
        studentId: student1Id,
        subjectId: chemistryId,
        studyDate: dateB,
        actualMinutes: 150,
        completedTestCount: 35,
        completionPercentage: 85,
        qualityScore: 5,
      });
    expect(log2.status).toBe(201);

    const log3 = await request(app)
      .post('/api/education/study-logs')
      .set('Authorization', `Bearer ${counselorB.token}`)
      .send({
        studentId: student2Id,
        subjectId: physicsId,
        studyDate: dateB,
        actualMinutes: 60,
        completedTestCount: 15,
        completionPercentage: 60,
        qualityScore: 3,
      });
    expect(log3.status).toBe(201);

    // Review log2 by counselorA
    const reviewRes = await request(app)
      .post(`/api/education/study-logs/${log2.body.log.id}/feedback`)
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({counselorFeedback: 'Strong pace and concentration.'});
    expect(reviewRes.status).toBe(200);

    // Exam + Scores
    const examRes = await request(app)
      .post('/api/education/exams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId,
        gradeLevelId,
        title: 'Aban Comprehensive Mock',
        examProvider: 'Ghalamchi',
        examDate: dateB,
        maxTScore: 8000,
      });
    expect(examRes.status).toBe(201);
    const examId = examRes.body.exam.id as string;

    const score1Res = await request(app)
      .post('/api/education/exam-scores')
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({
        examId,
        studentId: student1Id,
        subjectId: physicsId,
        correctCount: 24,
        wrongCount: 3,
        blankCount: 3,
        percentage: 76.5,
        tScore: 6750,
        cohortRank: 9,
        isWeakSubject: false,
      });
    expect(score1Res.status).toBe(201);

    const score2Res = await request(app)
      .post('/api/education/exam-scores')
      .set('Authorization', `Bearer ${counselorB.token}`)
      .send({
        examId,
        studentId: student2Id,
        subjectId: physicsId,
        correctCount: 12,
        wrongCount: 9,
        blankCount: 9,
        percentage: 30,
        tScore: 4950,
        cohortRank: 45,
        isWeakSubject: true,
      });
    expect(score2Res.status).toBe(201);

    // Counseling Interactions
    const itr1 = await request(app)
      .post('/api/operations/interactions')
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({
        studentId: student1Id,
        channel: 'parent_meeting',
        occurredAt: `${dateB}T10:00:00.000Z`,
        durationMinutes: 45,
        summary: 'Parent progress checkpoint',
        followUpStatus: 'completed',
      });
    expect(itr1.status).toBe(201);

    const itr2 = await request(app)
      .post('/api/operations/interactions')
      .set('Authorization', `Bearer ${counselorB.token}`)
      .send({
        studentId: student2Id,
        channel: 'phone_call',
        occurredAt: `${dateB}T11:00:00.000Z`,
        durationMinutes: 20,
        summary: 'Check physics drill progress',
        followUpStatus: 'pending',
        followUpDate: dateB,
      });
    expect(itr2.status).toBe(201);

    // Finance data (strictly isolated)
    const contractRes = await request(app)
      .post('/api/operations/finance/contracts')
      .set('Authorization', `Bearer ${financeUser.token}`)
      .send({
        contractNumber: 'CTR-8001',
        studentId: student1Id,
        academicYearId,
        totalAmount: 50_000_000,
        discountAmount: 5_000_000,
        signedDate: dateA,
      });
    expect(contractRes.status).toBe(201);
    const contractId = contractRes.body.contract.id as string;

    const inv1Res = await request(app)
      .post('/api/operations/finance/invoices')
      .set('Authorization', `Bearer ${financeUser.token}`)
      .send({
        invoiceNumber: 'INV-8001',
        contractId,
        studentId: student1Id,
        totalDue: 25_000_000,
        issuedDate: dateA,
        dueDate: dateB,
      });
    expect(inv1Res.status).toBe(201);

    const inv2Res = await request(app)
      .post('/api/operations/finance/invoices')
      .set('Authorization', `Bearer ${financeUser.token}`)
      .send({
        invoiceNumber: 'INV-8002',
        contractId,
        studentId: student1Id,
        totalDue: 20_000_000,
        issuedDate: dateB,
        dueDate: dateB,
      });
    expect(inv2Res.status).toBe(201);

    const payRes = await request(app)
      .post('/api/operations/finance/payments')
      .set('Authorization', `Bearer ${financeUser.token}`)
      .send({
        invoiceId: inv1Res.body.invoice.id,
        amountPaid: 25_000_000,
        paymentMethod: 'bank_transfer',
        trackingCode: 'TRK-88001',
        paidAt: `${dateB}T12:00:00.000Z`,
      });
    expect(payRes.status).toBe(201);

    return {
      app,
      adminToken,
      supervisor,
      counselorA,
      counselorB,
      financeUser,
      student1Token: stu1Login.body.accessToken as string,
      parent1Token: par1Login.body.accessToken as string,
      student1Id,
      student2Id,
      physicsId,
    };
  }

  it('computes real database metrics across all 6 report types with accurate Jalali date filtering', async () => {
    const fx = await seedReportsFixture();

    // 1. Full Azar+Aban range (1405-08-01 to 1405-09-10)
    const mgmtRes = await request(fx.app)
      .get('/api/reports/management?jalaliFrom=1405-08-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.adminToken}`);
    expect(mgmtRes.status).toBe(200);
    expect(mgmtRes.body.kpis.totalStudents).toBe(2);
    expect(mgmtRes.body.kpis.activeCounselors).toBe(2);
    expect(mgmtRes.body.kpis.periodStudyHours).toBe(5); // (90+150+60)/60 = 5.0 hrs
    expect(mgmtRes.body.kpis.periodAdherencePercentage).toBe(100); // 300 actual / 300 planned
    expect(mgmtRes.body.kpis.periodInteractionsCount).toBe(2);
    expect(mgmtRes.body.financeSnapshot).not.toBeNull();
    expect(mgmtRes.body.financeSnapshot.totalInvoiced).toBe(45_000_000);
    expect(mgmtRes.body.financeSnapshot.totalCollected).toBe(25_000_000);
    expect(mgmtRes.body.financeSnapshot.totalOutstanding).toBe(20_000_000);

    // 2. Narrow Jalali range (only 1405-08-10 to 1405-08-20 -> excludes Date B!)
    const narrowStudyRes = await request(fx.app)
      .get('/api/reports/study?jalaliFrom=1405-08-10&jalaliTo=1405-08-20')
      .set('Authorization', `Bearer ${fx.adminToken}`);
    expect(narrowStudyRes.status).toBe(200);
    expect(narrowStudyRes.body.kpis.totalPlannedHours).toBe(2); // 120m = 2.0h
    expect(narrowStudyRes.body.kpis.totalActualHours).toBe(1.5); // 90m = 1.5h
    expect(narrowStudyRes.body.kpis.adherencePercentage).toBe(75);
    expect(narrowStudyRes.body.rows).toHaveLength(1);

    // 3. Students report (full range)
    const stuRes = await request(fx.app)
      .get('/api/reports/students?jalaliFrom=1405-08-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.adminToken}`);
    expect(stuRes.status).toBe(200);
    expect(stuRes.body.rows).toHaveLength(2);
    const s1Row = stuRes.body.rows.find(
      (r: {studentCode: string}) => r.studentCode === 'STU-801',
    );
    expect(s1Row.studyMinutes).toBe(240);
    expect(s1Row.studyHours).toBe(4);
    expect(s1Row.bestTScore).toBe(6750);

    // 4. Counselors report (full range)
    const cnsRes = await request(fx.app)
      .get('/api/reports/counselors?jalaliFrom=1405-08-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.adminToken}`);
    expect(cnsRes.status).toBe(200);
    expect(cnsRes.body.rows).toHaveLength(2);
    const cnsARow = cnsRes.body.rows.find(
      (r: {counselorUserId: string}) => r.counselorUserId === fx.counselorA.userId,
    );
    expect(cnsARow.activeStudentsCount).toBe(1);
    expect(cnsARow.reviewedLogsCount).toBe(1);
    expect(cnsARow.parentMeetingsCount).toBe(1);
    expect(cnsARow.followUpCompletionPercentage).toBe(100);

    // 5. Exams report
    const examsRes = await request(fx.app)
      .get('/api/reports/exams?jalaliFrom=1405-09-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.adminToken}`);
    expect(examsRes.status).toBe(200);
    expect(examsRes.body.kpis.examsCount).toBe(1);
    expect(examsRes.body.kpis.highestTScore).toBe(6750);
    expect(examsRes.body.kpis.weakSubjectFlagsCount).toBe(1);

    // 6. Finance report (admin & finance)
    const finRes = await request(fx.app)
      .get('/api/reports/finance?jalaliFrom=1405-08-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.financeUser.token}`);
    expect(finRes.status).toBe(200);
    expect(finRes.body.kpis.totalContractedNet).toBe(45_000_000);
    expect(finRes.body.kpis.totalInvoiced).toBe(45_000_000);
    expect(finRes.body.kpis.totalCollected).toBe(25_000_000);
    expect(finRes.body.kpis.totalOutstanding).toBe(20_000_000);
    expect(finRes.body.paymentMethodBreakdown[0].paymentMethod).toBe('bank_transfer');
  });

  it('enforces strict role & object authorization and validates invalid Jalali dates', async () => {
    const fx = await seedReportsFixture();

    // Invalid Jalali date (1404 is not a leap year) & reversed date range
    const badJalali = await request(fx.app)
      .get('/api/reports/students?jalaliFrom=1404-12-30&jalaliTo=1405-01-10')
      .set('Authorization', `Bearer ${fx.adminToken}`);
    expect(badJalali.status).toBe(400);
    expect(badJalali.body.errorCode).toBe('INVALID_JALALI_DATE');

    const badRange = await request(fx.app)
      .get('/api/reports/students?jalaliFrom=1405-09-10&jalaliTo=1405-08-01')
      .set('Authorization', `Bearer ${fx.adminToken}`);
    expect(badRange.status).toBe(400);
    expect(badRange.body.errorCode).toBe('INVALID_DATE_RANGE');

    // Supervisor blocked from finance report & receives null financeSnapshot in management
    const supFin = await request(fx.app)
      .get('/api/reports/finance')
      .set('Authorization', `Bearer ${fx.supervisor.token}`);
    expect(supFin.status).toBe(403);
    expect(supFin.body.errorCode).toBe('FORBIDDEN_REPORT_ACCESS');

    const supMgmt = await request(fx.app)
      .get('/api/reports/management?jalaliFrom=1405-08-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.supervisor.token}`);
    expect(supMgmt.status).toBe(200);
    expect(supMgmt.body.financeSnapshot).toBeNull();

    // Counselor scoped strictly to assigned student & self, blocked from management & finance
    const cnsFin = await request(fx.app)
      .get('/api/reports/finance')
      .set('Authorization', `Bearer ${fx.counselorA.token}`);
    expect(cnsFin.status).toBe(403);

    const cnsMgmt = await request(fx.app)
      .get('/api/reports/management')
      .set('Authorization', `Bearer ${fx.counselorA.token}`);
    expect(cnsMgmt.status).toBe(403);

    const cnsStu = await request(fx.app)
      .get('/api/reports/students?jalaliFrom=1405-08-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.counselorA.token}`);
    expect(cnsStu.status).toBe(200);
    expect(cnsStu.body.rows).toHaveLength(1);
    expect(cnsStu.body.rows[0].studentId).toBe(fx.student1Id);

    const cnsSelf = await request(fx.app)
      .get('/api/reports/counselors?jalaliFrom=1405-08-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.counselorA.token}`);
    expect(cnsSelf.status).toBe(200);
    expect(cnsSelf.body.rows).toHaveLength(1);
    expect(cnsSelf.body.rows[0].counselorUserId).toBe(fx.counselorA.userId);

    // Finance user blocked from all non-financial reports
    for (const forbiddenType of ['management', 'students', 'counselors', 'study', 'exams']) {
      const res = await request(fx.app)
        .get(`/api/reports/${forbiddenType}`)
        .set('Authorization', `Bearer ${fx.financeUser.token}`);
      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('FORBIDDEN_REPORT_ACCESS');
    }

    // Student & parent blocked from staff reports
    expect(
      (
        await request(fx.app)
          .get('/api/reports/meta')
          .set('Authorization', `Bearer ${fx.student1Token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(fx.app)
          .get('/api/reports/meta')
          .set('Authorization', `Bearer ${fx.parent1Token}`)
      ).status,
    ).toBe(403);
  });

  it('generates valid RTL Excel (.xlsx) and Persian PDF (.pdf) exports and logs export audits', async () => {
    const fx = await seedReportsFixture();

    // Excel export
    const xlsxRes = await request(fx.app)
      .get('/api/reports/students/export?format=xlsx&jalaliFrom=1405-08-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.adminToken}`)
      .buffer(true)
      .parse(parseBinaryResponse);

    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(xlsxRes.headers['content-disposition']).toContain('attachment; filename="nastaran-students-');
    const xlsxBuf = xlsxRes.body as Buffer;
    expect(xlsxBuf.subarray(0, 2).toString()).toBe('PK');

    const wb = new ExcelJS.Workbook();
    const arrayBuffer = xlsxBuf.buffer.slice(
      xlsxBuf.byteOffset,
      xlsxBuf.byteOffset + xlsxBuf.byteLength,
    ) as ArrayBuffer;
    await wb.xlsx.load(arrayBuffer);
    expect(wb.worksheets.length).toBe(2);
    expect(wb.worksheets[0].views[0]?.rightToLeft).toBe(true);
    expect(wb.worksheets[1].views[0]?.rightToLeft).toBe(true);
    // Header + 2 student rows = 3 rows
    expect(wb.worksheets[1].actualRowCount).toBe(3);
    expect(wb.worksheets[1].getRow(2).getCell(1).value).toBe('STU-801');
    expect(wb.worksheets[1].getRow(2).getCell(6).value).toBe(4);

    // PDF export (finance user exporting finance report)
    const pdfRes = await request(fx.app)
      .get('/api/reports/finance/export?format=pdf&jalaliFrom=1405-08-01&jalaliTo=1405-09-10')
      .set('Authorization', `Bearer ${fx.financeUser.token}`)
      .buffer(true)
      .parse(parseBinaryResponse);

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['content-disposition']).toContain('.pdf');
    const pdfBuf = pdfRes.body as Buffer;
    expect(pdfBuf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(2000);

    // Finance user blocked from exporting educational reports
    const blockedExport = await request(fx.app)
      .get('/api/reports/students/export?format=pdf')
      .set('Authorization', `Bearer ${fx.financeUser.token}`);
    expect(blockedExport.status).toBe(403);

    // Verify export audit event was recorded in PostgreSQL audit_logs
    const auditRes = await request(fx.app)
      .get('/api/admin/activity?limit=20')
      .set('Authorization', `Bearer ${fx.adminToken}`);
    expect(auditRes.status).toBe(200);
    const hasExportAudit = (auditRes.body.events as Array<{action: string}>).some(
      (l) => l.action === 'report.exported',
    );
    expect(hasExportAudit).toBe(true);
  });
});
