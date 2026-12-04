import request from 'supertest';
import {afterEach, describe, expect, it} from 'vitest';
import {createApp} from '../server.ts';

const TEST_HMAC_KEY = 'phase7-portals-test-hmac-key-32chars';

describe('NASTARAN CRM Phase 7 Portals: Student & Parent Portals + Strict Authorization', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const fn = closers.pop();
      if (fn) {
        await fn();
      }
    }
  });

  async function seedPortalsFixture() {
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
        username: 'p7_admin',
        phone: '09124000001',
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
      username: 'p7_sup',
      phone: '09124000002',
      firstName: 'Reza',
      lastName: 'Nouri',
      role: 'supervisor',
      password: 'StrongPassword!123',
    });

    const counselorA = await createUserAndLogin({
      username: 'p7_cns_maryam',
      phone: '09124000003',
      firstName: 'Maryam',
      lastName: 'Kazemi',
      role: 'counselor',
      password: 'StrongPassword!123',
    });

    const financeUser = await createUserAndLogin({
      username: 'p7_fin_neda',
      phone: '09124000004',
      firstName: 'Neda',
      lastName: 'Bahrami',
      role: 'finance',
      password: 'StrongPassword!123',
    });

    const unlinkedParent = await createUserAndLogin({
      username: 'p7_par_unlinked',
      phone: '09124000005',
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

    // Student 1 with finance-allowed parent1
    const enroll1 = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'p7_stu_sara',
        phone: '09124000010',
        firstName: 'Sara',
        lastName: 'Karimi',
        password: 'StrongPassword!123',
        studentCode: 'STU-701',
        academicYearId,
        gradeLevelId,
        schoolName: 'Farzanegan High School',
        targetMajor: 'Computer Engineering',
        dailyStudyGoalMinutes: 120,
        enrollmentStatus: 'active',
        counselorUserId: counselorA.userId,
        guardian: {
          username: 'p7_par_majid',
          phone: '09124000011',
          firstName: 'Majid',
          lastName: 'Karimi',
          password: 'StrongPassword!123',
          relationshipType: 'father',
          canViewFinance: true,
        },
      });
    expect(enroll1.status).toBe(201);

    // Student 2 with finance-restricted parent2
    const enroll2 = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'p7_stu_mina',
        phone: '09124000020',
        firstName: 'Mina',
        lastName: 'Ahmadi',
        password: 'StrongPassword!123',
        studentCode: 'STU-702',
        academicYearId,
        gradeLevelId,
        dailyStudyGoalMinutes: 240,
        enrollmentStatus: 'active',
        counselorUserId: counselorA.userId,
        guardian: {
          username: 'p7_par_zahra',
          phone: '09124000021',
          firstName: 'Zahra',
          lastName: 'Ahmadi',
          password: 'StrongPassword!123',
          relationshipType: 'mother',
          canViewFinance: false,
        },
      });
    expect(enroll2.status).toBe(201);

    const student1Login = await request(app).post('/api/auth/login').send({
      identifier: 'p7_stu_sara',
      password: 'StrongPassword!123',
    });
    const student2Login = await request(app).post('/api/auth/login').send({
      identifier: 'p7_stu_mina',
      password: 'StrongPassword!123',
    });
    const parent1Login = await request(app).post('/api/auth/login').send({
      identifier: 'p7_par_majid',
      password: 'StrongPassword!123',
    });
    const parent2Login = await request(app).post('/api/auth/login').send({
      identifier: 'p7_par_zahra',
      password: 'StrongPassword!123',
    });

    const student1Id = enroll1.body.student.id as string;
    const student2Id = enroll2.body.student.id as string;

    const eduCtxRes = await request(app)
      .get('/api/education/context')
      .set('Authorization', `Bearer ${counselorA.token}`);
    expect(eduCtxRes.status).toBe(200);
    const subjectId = eduCtxRes.body.subjects[0].id as string;

    const todayIso = new Date().toISOString().slice(0, 10);
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yesterdayIso = yesterday.toISOString().slice(0, 10);
    const twoDaysAgo = new Date();
    twoDaysAgo.setUTCDate(twoDaysAgo.getUTCDate() - 2);
    const twoDaysAgoIso = twoDaysAgo.toISOString().slice(0, 10);
    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowIso = tomorrow.toISOString().slice(0, 10);

    // Counselor creates published study plan for Student 1
    const planRes = await request(app)
      .post('/api/education/study-plans')
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({
        studentId: student1Id,
        title: 'Week 7 Focus Plan',
        weekStartDate: twoDaysAgoIso,
        weekEndDate: tomorrowIso,
        status: 'published',
        counselorNotes: 'Focus on timed physics sets today.',
        items: [
          {
            subjectId,
            scheduledDate: todayIso,
            topic: 'Kinematics Timed Practice',
            plannedMinutes: 60,
            plannedTestCount: 25,
            priority: 'high',
            sortOrder: 0,
          },
          {
            subjectId,
            scheduledDate: tomorrowIso,
            topic: 'Dynamics Review',
            plannedMinutes: 90,
            plannedTestCount: 30,
            priority: 'normal',
            sortOrder: 1,
          },
        ],
      });
    expect(planRes.status).toBe(201);

    // Seed 2 prior study logs (2 days ago + yesterday) so submitting today hits 3-day streak!
    const log1Res = await request(app)
      .post('/api/education/study-logs')
      .set('Authorization', `Bearer ${student1Login.body.accessToken}`)
      .send({
        studentId: student1Id,
        subjectId,
        studyDate: twoDaysAgoIso,
        actualMinutes: 80,
        completedTestCount: 20,
        completionPercentage: 85,
        qualityScore: 4,
        studentNote: 'Solid fundamentals',
      });
    expect(log1Res.status).toBe(201);

    const log2Res = await request(app)
      .post('/api/education/study-logs')
      .set('Authorization', `Bearer ${student1Login.body.accessToken}`)
      .send({
        studentId: student1Id,
        subjectId,
        studyDate: yesterdayIso,
        actualMinutes: 90,
        completedTestCount: 28,
        completionPercentage: 90,
        qualityScore: 5,
        studentNote: 'Completed full problem set',
      });
    expect(log2Res.status).toBe(201);

    // Counselor adds feedback on yesterday's log
    const feedbackRes = await request(app)
      .post(`/api/education/study-logs/${log2Res.body.log.id}/feedback`)
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({
        counselorFeedback: 'Great pacing on test timing; keep reviewing mistakes.',
      });
    expect(feedbackRes.status).toBe(200);

    // Create exam + record score for student1 (high achiever >= 70%)
    const examRes = await request(app)
      .post('/api/education/exams')
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({
        academicYearId,
        gradeLevelId,
        title: 'Comprehensive Mock Exam 1',
        examProvider: 'Ghalamchi',
        examDate: yesterdayIso,
        maxTScore: 10000,
      });
    expect(examRes.status).toBe(201);

    const scoreRes = await request(app)
      .post('/api/education/exam-scores')
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({
        examId: examRes.body.exam.id,
        studentId: student1Id,
        subjectId,
        correctCount: 24,
        wrongCount: 4,
        blankCount: 2,
        percentage: 76.5,
        tScore: 6850,
        cohortRank: 18,
        nationalRank: 420,
        isWeakSubject: false,
        counselorAnalysis: 'Strong analytical accuracy',
      });
    expect(scoreRes.status).toBe(201);

    // Counselor logs interaction with STRICTLY confidential privateNotes
    const secretPrivateNote = 'CONFIDENTIAL_COUNSELOR_ONLY_STRESS_OBSERVATION';
    const interactionRes = await request(app)
      .post('/api/operations/interactions')
      .set('Authorization', `Bearer ${counselorA.token}`)
      .send({
        studentId: student1Id,
        channel: 'parent_meeting',
        occurredAt: new Date().toISOString(),
        durationMinutes: 35,
        summary: 'Parent check-in on study consistency and exam prep.',
        privateNotes: secretPrivateNote,
        followUpDate: tomorrowIso,
        followUpStatus: 'pending',
      });
    expect(interactionRes.status).toBe(201);

    // Finance creates invoice for Student 1 & Student 2
    const inv1 = await request(app)
      .post('/api/operations/finance/invoices')
      .set('Authorization', `Bearer ${financeUser.token}`)
      .send({
        studentId: student1Id,
        invoiceNumber: 'INV-P7-101',
        totalDue: 40000000,
        issuedDate: yesterdayIso,
        dueDate: tomorrowIso,
      });
    expect(inv1.status).toBe(201);

    const inv2 = await request(app)
      .post('/api/operations/finance/invoices')
      .set('Authorization', `Bearer ${financeUser.token}`)
      .send({
        studentId: student2Id,
        invoiceNumber: 'INV-P7-202',
        totalDue: 35000000,
        issuedDate: yesterdayIso,
        dueDate: tomorrowIso,
      });
    expect(inv2.status).toBe(201);

    return {
      app,
      adminToken,
      supervisor,
      counselorA,
      financeUser,
      unlinkedParent,
      student1: {
        id: student1Id,
        token: student1Login.body.accessToken as string,
      },
      student2: {
        id: student2Id,
        token: student2Login.body.accessToken as string,
      },
      parent1Token: parent1Login.body.accessToken as string,
      parent2Token: parent2Login.body.accessToken as string,
      todayPlanItemId: planRes.body.plan.itemIds[0] as string,
      subjectId,
      todayIso,
      secretPrivateNote,
    };
  }

  it('serves personalized student portal with real schedule, study logs, exam results, achievements, and blocks non-student roles', async () => {
    const fx = await seedPortalsFixture();

    const portalRes = await request(fx.app)
      .get('/api/portals/student')
      .set('Authorization', `Bearer ${fx.student1.token}`);
    expect(portalRes.status).toBe(200);

    expect(portalRes.body.profile.studentCode).toBe('STU-701');
    expect(portalRes.body.profile.counselorName).toBe('Maryam Kazemi');
    expect(portalRes.body.todaySchedule).toHaveLength(1);
    expect(portalRes.body.todaySchedule[0].topic).toBe('Kinematics Timed Practice');
    expect(portalRes.body.studySummary.totalLogs).toBe(2);
    expect(portalRes.body.studySummary.studyStreakDays).toBe(2);
    expect(portalRes.body.examSummary.latestOverallPercentage).toBe(76.5);
    expect(portalRes.body.notifications.length).toBeGreaterThanOrEqual(2);

    const threeDayBefore = portalRes.body.achievements.find(
      (a: {code: string}) => a.code === 'threeDayStreak',
    );
    expect(threeDayBefore.unlocked).toBe(false);
    const examAchiever = portalRes.body.achievements.find(
      (a: {code: string}) => a.code === 'examAchiever',
    );
    expect(examAchiever.unlocked).toBe(true);

    // Student submits today's study report linked to today's plan item -> unlocks dailyGoalMaster + threeDayStreak
    const submitToday = await request(fx.app)
      .post('/api/education/study-logs')
      .set('Authorization', `Bearer ${fx.student1.token}`)
      .send({
        studentId: fx.student1.id,
        studyPlanItemId: fx.todayPlanItemId,
        subjectId: fx.subjectId,
        studyDate: fx.todayIso,
        actualMinutes: 120,
        completedTestCount: 30,
        completionPercentage: 100,
        qualityScore: 5,
        studentNote: 'Finished today goal',
      });
    expect(submitToday.status).toBe(201);

    const updatedPortal = await request(fx.app)
      .get('/api/portals/student')
      .set('Authorization', `Bearer ${fx.student1.token}`);
    expect(updatedPortal.status).toBe(200);
    expect(updatedPortal.body.studySummary.todayMinutes).toBe(120);
    expect(updatedPortal.body.studySummary.studyStreakDays).toBe(3);

    const threeDayAfter = updatedPortal.body.achievements.find(
      (a: {code: string}) => a.code === 'threeDayStreak',
    );
    const dailyMasterAfter = updatedPortal.body.achievements.find(
      (a: {code: string}) => a.code === 'dailyGoalMaster',
    );
    expect(threeDayAfter.unlocked).toBe(true);
    expect(dailyMasterAfter.unlocked).toBe(true);

    // Other roles are strictly blocked from student portal endpoint
    for (const token of [
      fx.parent1Token,
      fx.counselorA.token,
      fx.financeUser.token,
      fx.supervisor.token,
      fx.adminToken,
    ]) {
      const denied = await request(fx.app)
        .get('/api/portals/student')
        .set('Authorization', `Bearer ${token}`);
      expect(denied.status).toBe(403);
      expect(denied.body.errorCode).toBe('FORBIDDEN_PORTAL_ACCESS');
    }
  });

  it('enforces strict parent-child authorization, hides private notes, gates finance visibility, and isolates unrelated students', async () => {
    const fx = await seedPortalsFixture();

    // Parent 1 (linked to Student 1 with canViewFinance = true)
    const p1Res = await request(fx.app)
      .get('/api/portals/parent')
      .set('Authorization', `Bearer ${fx.parent1Token}`);
    expect(p1Res.status).toBe(200);
    expect(p1Res.body.childProfile.studentCode).toBe('STU-701');
    expect(p1Res.body.childProfile.counselorName).toBe('Maryam Kazemi');
    expect(p1Res.body.studySummary.totalLogs).toBe(2);
    expect(p1Res.body.examSummary.latestOverallPercentage).toBe(76.5);
    expect(p1Res.body.counselingUpdates).toHaveLength(1);
    expect(p1Res.body.counselingUpdates[0].summary).toContain('Parent check-in');
    expect(p1Res.body.counselingUpdates[0].privateNotes).toBeUndefined();
    expect(JSON.stringify(p1Res.body)).not.toContain(fx.secretPrivateNote);
    expect(p1Res.body.financeSummary).not.toBeNull();
    expect(p1Res.body.financeSummary.totalInvoiced).toBe(40000000);

    // Parent 1 MUST be blocked from accessing unrelated Student 2
    const crossStudentRes = await request(fx.app)
      .get(`/api/portals/parent?studentId=${fx.student2.id}`)
      .set('Authorization', `Bearer ${fx.parent1Token}`);
    expect(crossStudentRes.status).toBe(403);
    expect(crossStudentRes.body.errorCode).toBe('GUARDIAN_LINK_REQUIRED');

    // Parent 2 (linked to Student 2 with canViewFinance = false) gets study/exam/counseling, financeSummary = null
    const p2Res = await request(fx.app)
      .get('/api/portals/parent')
      .set('Authorization', `Bearer ${fx.parent2Token}`);
    expect(p2Res.status).toBe(200);
    expect(p2Res.body.childProfile.studentCode).toBe('STU-702');
    expect(p2Res.body.childProfile.canViewFinance).toBe(false);
    expect(p2Res.body.financeSummary).toBeNull();
    expect(JSON.stringify(p2Res.body)).not.toContain('35000000');

    // Unlinked parent gets 403
    const unlinkedRes = await request(fx.app)
      .get('/api/portals/parent')
      .set('Authorization', `Bearer ${fx.unlinkedParent.token}`);
    expect(unlinkedRes.status).toBe(403);
    expect(unlinkedRes.body.errorCode).toBe('GUARDIAN_LINK_REQUIRED');

    // Non-parent roles are blocked from parent portal
    for (const token of [
      fx.student1.token,
      fx.counselorA.token,
      fx.financeUser.token,
      fx.supervisor.token,
      fx.adminToken,
    ]) {
      const denied = await request(fx.app)
        .get('/api/portals/parent')
        .set('Authorization', `Bearer ${token}`);
      expect(denied.status).toBe(403);
      expect(denied.body.errorCode).toBe('FORBIDDEN_PORTAL_ACCESS');
    }
  });
});
