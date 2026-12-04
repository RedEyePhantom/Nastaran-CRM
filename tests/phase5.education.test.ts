import request from 'supertest';
import {afterEach, describe, expect, it} from 'vitest';
import {createApp} from '../server.ts';

const TEST_HMAC_KEY = 'phase5-education-test-hmac-key-32-chars';

describe('NASTARAN CRM Phase 5 Educational Backend & Permission Boundaries', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const fn = closers.pop();
      if (fn) {
        await fn();
      }
    }
  });

  async function seedEducationFixture() {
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
        username: 'edu_admin',
        phone: '09121000001',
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
      username: 'edu_sup',
      phone: '09121000002',
      firstName: 'Reza',
      lastName: 'Nouri',
      role: 'supervisor',
      password: 'StrongPassword!123',
    });

    const counselorA = await createUserAndLogin({
      username: 'cns_maryam',
      phone: '09121000003',
      firstName: 'Maryam',
      lastName: 'Kazemi',
      role: 'counselor',
      password: 'StrongPassword!123',
    });

    const counselorB = await createUserAndLogin({
      username: 'cns_ali',
      phone: '09121000004',
      firstName: 'Ali',
      lastName: 'Mousavi',
      role: 'counselor',
      password: 'StrongPassword!123',
    });

    const financeUser = await createUserAndLogin({
      username: 'fin_neda',
      phone: '09121000005',
      firstName: 'Neda',
      lastName: 'Bahrami',
      role: 'finance',
      password: 'StrongPassword!123',
    });

    const catalogsRes = await request(app)
      .get('/api/admin/catalogs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catalogsRes.status).toBe(200);
    const academicYearId = catalogsRes.body.academicYears[0].id as string;
    const gradeLevelId = catalogsRes.body.gradeLevels[0].id as string;

    // Enroll student 1 (assigned to counselorA, linked with guardian1)
    const enroll1 = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'stu_sara',
        phone: '09121000010',
        firstName: 'Sara',
        lastName: 'Karimi',
        password: 'StrongPassword!123',
        studentCode: 'STU-501',
        academicYearId,
        gradeLevelId,
        dailyStudyGoalMinutes: 360,
        enrollmentStatus: 'active',
        counselorUserId: counselorA.userId,
        guardian: {
          username: 'par_karimi',
          phone: '09121000011',
          firstName: 'Majid',
          lastName: 'Karimi',
          password: 'StrongPassword!123',
          relationshipType: 'father',
          canViewFinance: true,
        },
      });
    expect(enroll1.status).toBe(201);

    // Enroll student 2 (assigned to counselorB, unlinked from par_karimi)
    const enroll2 = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'stu_mina',
        phone: '09121000020',
        firstName: 'Mina',
        lastName: 'Ahmadi',
        password: 'StrongPassword!123',
        studentCode: 'STU-502',
        academicYearId,
        gradeLevelId,
        dailyStudyGoalMinutes: 300,
        enrollmentStatus: 'active',
        counselorUserId: counselorB.userId,
      });
    expect(enroll2.status).toBe(201);

    const loginStudent1 = await request(app).post('/api/auth/login').send({
      identifier: 'stu_sara',
      password: 'StrongPassword!123',
    });
    const loginStudent2 = await request(app).post('/api/auth/login').send({
      identifier: 'stu_mina',
      password: 'StrongPassword!123',
    });
    const loginParent1 = await request(app).post('/api/auth/login').send({
      identifier: 'par_karimi',
      password: 'StrongPassword!123',
    });

    const ctxRes = await request(app)
      .get('/api/education/context')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ctxRes.status).toBe(200);
    const subjects = ctxRes.body.subjects as Array<{id: string; code: string}>;

    return {
      app,
      adminToken,
      supervisorToken: supervisor.token,
      counselorAToken: counselorA.token,
      counselorBToken: counselorB.token,
      financeToken: financeUser.token,
      student1Id: enroll1.body.student.id as string,
      student1Token: loginStudent1.body.accessToken as string,
      student2Id: enroll2.body.student.id as string,
      student2Token: loginStudent2.body.accessToken as string,
      parent1Token: loginParent1.body.accessToken as string,
      academicYearId,
      gradeLevelId,
      subjects,
    };
  }

  it('runs complete weekly planning, study reporting, counselor feedback, and boundary checks', async () => {
    const f = await seedEducationFixture();
    const physics = f.subjects.find((s) => s.code === 'physics') ?? f.subjects[0];
    const biology = f.subjects.find((s) => s.code === 'biology') ?? f.subjects[1];

    // Finance role is strictly isolated from all educational endpoints
    const finCtx = await request(f.app)
      .get('/api/education/context')
      .set('Authorization', `Bearer ${f.financeToken}`);
    expect(finCtx.status).toBe(403);

    // Counselor A creates a weekly study plan for assigned student 1
    const createPlanRes = await request(f.app)
      .post('/api/education/study-plans')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        studentId: f.student1Id,
        title: 'Week 1 Focus Plan',
        weekStartDate: '2026-11-28',
        weekEndDate: '2026-12-04',
        status: 'published',
        counselorNotes: 'Prioritize timed physics problem sets.',
        items: [
          {
            subjectId: physics.id,
            scheduledDate: '2026-11-29',
            topic: 'Kinematics Review',
            plannedMinutes: 120,
            plannedTestCount: 40,
            priority: 'high',
            sortOrder: 0,
          },
          {
            subjectId: biology.id,
            scheduledDate: '2026-11-30',
            topic: 'Cell Metabolism',
            plannedMinutes: 90,
            plannedTestCount: 30,
            priority: 'normal',
            sortOrder: 1,
          },
        ],
      });
    expect(createPlanRes.status).toBe(201);
    const planId = createPlanRes.body.plan.id as string;
    const planItemId = createPlanRes.body.plan.itemIds[0] as string;

    // Counselor B CANNOT create plan for student 1 (unassigned)
    const unassignedPlan = await request(f.app)
      .post('/api/education/study-plans')
      .set('Authorization', `Bearer ${f.counselorBToken}`)
      .send({
        studentId: f.student1Id,
        title: 'Unauthorized Plan',
        weekStartDate: '2026-11-28',
        weekEndDate: '2026-12-04',
        status: 'published',
        items: [
          {
            subjectId: physics.id,
            scheduledDate: '2026-11-29',
            topic: 'Test',
            plannedMinutes: 60,
            plannedTestCount: 10,
            priority: 'normal',
            sortOrder: 0,
          },
        ],
      });
    expect(unassignedPlan.status).toBe(403);

    // Student 1 CANNOT create plans
    const studentCreatePlan = await request(f.app)
      .post('/api/education/study-plans')
      .set('Authorization', `Bearer ${f.student1Token}`)
      .send({
        studentId: f.student1Id,
        title: 'Self Plan',
        weekStartDate: '2026-11-28',
        weekEndDate: '2026-12-04',
        status: 'published',
        items: [
          {
            subjectId: physics.id,
            scheduledDate: '2026-11-29',
            topic: 'Test',
            plannedMinutes: 60,
            plannedTestCount: 10,
            priority: 'normal',
            sortOrder: 0,
          },
        ],
      });
    expect(studentCreatePlan.status).toBe(403);

    // Student 1 can view own study plans, but NOT student 2's plans
    const s1Plans = await request(f.app)
      .get('/api/education/study-plans')
      .set('Authorization', `Bearer ${f.student1Token}`);
    expect(s1Plans.status).toBe(200);
    expect(s1Plans.body.plans).toHaveLength(1);
    expect(s1Plans.body.plans[0].items).toHaveLength(2);

    const s1ReadsS2 = await request(f.app)
      .get(`/api/education/study-plans?studentId=${f.student2Id}`)
      .set('Authorization', `Bearer ${f.student1Token}`);
    expect(s1ReadsS2.status).toBe(403);

    // Student 1 submits daily study log for own plan item
    const submitLogRes = await request(f.app)
      .post('/api/education/study-logs')
      .set('Authorization', `Bearer ${f.student1Token}`)
      .send({
        studentId: f.student1Id,
        studyPlanItemId: planItemId,
        subjectId: physics.id,
        studyDate: '2026-11-29',
        actualMinutes: 105,
        completedTestCount: 35,
        completionPercentage: 88,
        qualityScore: 4,
        studentNote: 'Finished 35 timed questions cleanly.',
      });
    expect(submitLogRes.status).toBe(201);
    const logId = submitLogRes.body.log.id as string;

    // Student 1 CANNOT submit log for student 2
    const crossStudentLog = await request(f.app)
      .post('/api/education/study-logs')
      .set('Authorization', `Bearer ${f.student1Token}`)
      .send({
        studentId: f.student2Id,
        subjectId: physics.id,
        studyDate: '2026-11-29',
        actualMinutes: 60,
        completedTestCount: 10,
        completionPercentage: 80,
        qualityScore: 3,
      });
    expect(crossStudentLog.status).toBe(403);

    // Student 1 CANNOT submit counselor feedback on own log
    const studentFeedbackAttempt = await request(f.app)
      .post(`/api/education/study-logs/${logId}/feedback`)
      .set('Authorization', `Bearer ${f.student1Token}`)
      .send({counselorFeedback: 'Self approved!'});
    expect(studentFeedbackAttempt.status).toBe(403);

    // Counselor B CANNOT give feedback on unassigned student 1's log
    const unassignedFeedback = await request(f.app)
      .post(`/api/education/study-logs/${logId}/feedback`)
      .set('Authorization', `Bearer ${f.counselorBToken}`)
      .send({counselorFeedback: 'Unauthorized review'});
    expect(unassignedFeedback.status).toBe(403);

    // Counselor A reviews and adds feedback
    const reviewRes = await request(f.app)
      .post(`/api/education/study-logs/${logId}/feedback`)
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({counselorFeedback: 'Strong pace, revisit incorrect optics questions.'});
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.log.counselorFeedback).toContain('Strong pace');

    // Study logs summary and progressSeries reflect actual minutes and completion %
    const logsRes = await request(f.app)
      .get('/api/education/study-logs')
      .set('Authorization', `Bearer ${f.student1Token}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.summary.totalMinutes).toBe(105);
    expect(logsRes.body.summary.averageCompletionPercentage).toBe(88);
    expect(logsRes.body.summary.pendingFeedbackCount).toBe(0);
    expect(logsRes.body.progressSeries.length).toBeGreaterThanOrEqual(1);

    // Update weekly plan status and revision
    const patchPlan = await request(f.app)
      .patch(`/api/education/study-plans/${planId}`)
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        title: 'Week 1 Revised Focus Plan',
        status: 'published',
      });
    expect(patchPlan.status).toBe(200);
  });

  it('manages exams, subject scores, exam analytics, and parent/counselor permission scoping', async () => {
    const f = await seedEducationFixture();
    const physics = f.subjects.find((s) => s.code === 'physics') ?? f.subjects[0];
    const chemistry = f.subjects.find((s) => s.code === 'chemistry') ?? f.subjects[1];

    // Counselors CANNOT create institutional exams (admin/supervisor only)
    const counselorExamAttempt = await request(f.app)
      .post('/api/education/exams')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        academicYearId: f.academicYearId,
        gradeLevelId: f.gradeLevelId,
        title: 'Unauthorized Exam',
        examProvider: 'Ghalamchi',
        examDate: '2026-11-20',
        maxTScore: 10000,
      });
    expect(counselorExamAttempt.status).toBe(403);

    // Supervisor creates two sequential exams
    const exam1Res = await request(f.app)
      .post('/api/education/exams')
      .set('Authorization', `Bearer ${f.supervisorToken}`)
      .send({
        academicYearId: f.academicYearId,
        gradeLevelId: f.gradeLevelId,
        title: 'Mock Exam 1',
        examProvider: 'Ghalamchi',
        examDate: '2026-11-10',
        maxTScore: 10000,
      });
    expect(exam1Res.status).toBe(201);
    const exam1Id = exam1Res.body.exam.id as string;

    const exam2Res = await request(f.app)
      .post('/api/education/exams')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        academicYearId: f.academicYearId,
        gradeLevelId: f.gradeLevelId,
        title: 'Mock Exam 2',
        examProvider: 'Maz',
        examDate: '2026-11-25',
        maxTScore: 10000,
      });
    expect(exam2Res.status).toBe(201);
    const exam2Id = exam2Res.body.exam.id as string;

    // Counselor A records subject and overall scores for assigned student 1
    const s1Physics1 = await request(f.app)
      .post('/api/education/exam-scores')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        examId: exam1Id,
        studentId: f.student1Id,
        subjectId: physics.id,
        correctCount: 15,
        wrongCount: 9,
        blankCount: 6,
        percentage: 40,
        tScore: 5400,
        isWeakSubject: true,
        counselorAnalysis: 'Needs formula drill in mechanics.',
      });
    expect(s1Physics1.status).toBe(201);

    const s1Physics2 = await request(f.app)
      .post('/api/education/exam-scores')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        examId: exam2Id,
        studentId: f.student1Id,
        subjectId: physics.id,
        correctCount: 22,
        wrongCount: 4,
        blankCount: 4,
        percentage: 68.89,
        tScore: 6600,
        isWeakSubject: false,
        counselorAnalysis: 'Clear rebound after timed practice.',
      });
    expect(s1Physics2.status).toBe(201);

    const s1Chem2 = await request(f.app)
      .post('/api/education/exam-scores')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        examId: exam2Id,
        studentId: f.student1Id,
        subjectId: chemistry.id,
        correctCount: 14,
        wrongCount: 10,
        blankCount: 11,
        percentage: 30.48,
        tScore: 5100,
        isWeakSubject: true,
      });
    expect(s1Chem2.status).toBe(201);

    const s1Overall2 = await request(f.app)
      .post('/api/education/exam-scores')
      .set('Authorization', `Bearer ${f.counselorAToken}`)
      .send({
        examId: exam2Id,
        studentId: f.student1Id,
        subjectId: null,
        correctCount: 60,
        wrongCount: 20,
        blankCount: 20,
        percentage: 53.33,
        tScore: 6150,
        cohortRank: 42,
        nationalRank: 3100,
        isWeakSubject: false,
      });
    expect(s1Overall2.status).toBe(201);

    // Counselor B CANNOT record score for unassigned student 1
    const unassignedScore = await request(f.app)
      .post('/api/education/exam-scores')
      .set('Authorization', `Bearer ${f.counselorBToken}`)
      .send({
        examId: exam2Id,
        studentId: f.student1Id,
        subjectId: physics.id,
        correctCount: 10,
        wrongCount: 0,
        blankCount: 20,
        percentage: 33.33,
      });
    expect(unassignedScore.status).toBe(403);

    // Student 1 CANNOT record own exam scores
    const studentScoreAttempt = await request(f.app)
      .post('/api/education/exam-scores')
      .set('Authorization', `Bearer ${f.student1Token}`)
      .send({
        examId: exam2Id,
        studentId: f.student1Id,
        subjectId: physics.id,
        correctCount: 30,
        wrongCount: 0,
        blankCount: 0,
        percentage: 100,
      });
    expect(studentScoreAttempt.status).toBe(403);

    // Student 1 views own exam analytics
    const s1Analytics = await request(f.app)
      .get('/api/education/analytics')
      .set('Authorization', `Bearer ${f.student1Token}`);
    expect(s1Analytics.status).toBe(200);
    expect(s1Analytics.body.summary.examsTakenCount).toBe(2);
    expect(s1Analytics.body.summary.latestOverallPercentage).toBe(53.33);
    expect(s1Analytics.body.summary.bestTScore).toBe(6150);
    expect(s1Analytics.body.summary.weakSubjectsCount).toBe(1);
    expect(s1Analytics.body.examTrend).toHaveLength(2);

    const physicsBreakdown = s1Analytics.body.subjectBreakdown.find(
      (b: {subjectCode: string}) => b.subjectCode === 'physics',
    );
    expect(physicsBreakdown.deltaPercentage).toBe(28.89);

    // Linked parent can view child's analytics, but NOT unlinked student 2
    const parentOwnChild = await request(f.app)
      .get(`/api/education/analytics?studentId=${f.student1Id}`)
      .set('Authorization', `Bearer ${f.parent1Token}`);
    expect(parentOwnChild.status).toBe(200);

    const parentOtherStudent = await request(f.app)
      .get(`/api/education/analytics?studentId=${f.student2Id}`)
      .set('Authorization', `Bearer ${f.parent1Token}`);
    expect(parentOtherStudent.status).toBe(403);

    // Finance user blocked from exams list and analytics
    const finExams = await request(f.app)
      .get('/api/education/exams')
      .set('Authorization', `Bearer ${f.financeToken}`);
    expect(finExams.status).toBe(403);
  });
});
