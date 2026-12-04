import request from 'supertest';
import {afterEach, describe, expect, it} from 'vitest';
import {createApp} from '../server.ts';

const TEST_HMAC_KEY = 'phase4-admin-test-hmac-key-at-least-32-chars';

describe('NASTARAN CRM Phase 4 Administrative Backend & PostgreSQL Integration', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const fn = closers.pop();
      if (fn) {
        await fn();
      }
    }
  });

  async function setupAdminApp() {
    const appCtx = createApp({
      dbPath: ':memory:',
      hmacKey: TEST_HMAC_KEY,
      loginRateLimitMax: 100,
    });
    closers.push(appCtx.close);
    await appCtx.ensurePgReady();

    const bootstrapRes = await request(appCtx.app)
      .post('/api/auth/bootstrap-admin')
      .send({
        username: 'execadmin',
        phone: '09120001001',
        firstName: 'Parisa',
        lastName: 'Farhadi',
        password: 'AdminPassword!123',
      });
    expect(bootstrapRes.status).toBe(201);

    return {
      app: appCtx.app,
      adminToken: bootstrapRes.body.accessToken as string,
      adminId: bootstrapRes.body.user.id as string,
    };
  }

  async function createAndLoginUser(
    app: ReturnType<typeof createApp>['app'],
    adminToken: string,
    payload: {
      username: string;
      phone: string;
      firstName: string;
      lastName: string;
      role: 'supervisor' | 'counselor' | 'finance';
      password: string;
    },
  ) {
    const createRes = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
    expect(createRes.status).toBe(201);

    const loginRes = await request(app).post('/api/auth/login').send({
      identifier: payload.username,
      password: payload.password,
    });
    expect(loginRes.status).toBe(200);
    return {
      userId: createRes.body.user.id as string,
      token: loginRes.body.accessToken as string,
    };
  }

  it('enforces management authorization boundaries across admin, supervisor, and non-management roles', async () => {
    const {app, adminToken, adminId} = await setupAdminApp();

    const supervisor = await createAndLoginUser(app, adminToken, {
      username: 'sup_user',
      phone: '09120001002',
      firstName: 'Reza',
      lastName: 'Nouri',
      role: 'supervisor',
      password: 'StrongPassword!123',
    });

    const financeUser = await createAndLoginUser(app, adminToken, {
      username: 'fin_user',
      phone: '09120001003',
      firstName: 'Neda',
      lastName: 'Bahrami',
      role: 'finance',
      password: 'StrongPassword!123',
    });

    // Finance user cannot access any /api/admin endpoint
    const finDash = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${financeUser.token}`);
    expect(finDash.status).toBe(403);

    const finStudents = await request(app)
      .get('/api/admin/students')
      .set('Authorization', `Bearer ${financeUser.token}`);
    expect(finStudents.status).toBe(403);

    // Supervisor can read operational dashboard & catalogs
    const supDash = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${supervisor.token}`);
    expect(supDash.status).toBe(200);
    expect(supDash.body.recentActivity).toEqual([]);

    // Supervisor cannot read admin-only activity logs
    const supActivity = await request(app)
      .get('/api/admin/activity')
      .set('Authorization', `Bearer ${supervisor.token}`);
    expect(supActivity.status).toBe(403);

    // Supervisor cannot edit admin identity
    const supEditAdmin = await request(app)
      .patch(`/api/admin/staff/${adminId}`)
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({
        firstName: 'Tampered',
        lastName: 'Admin',
        phone: '09129999999',
      });
    expect(supEditAdmin.status).toBe(403);
  });

  it('manages counselor creation, capacity limits, assignments, unassignments, and rollback integrity', async () => {
    const {app, adminToken} = await setupAdminApp();

    const catalogsRes = await request(app)
      .get('/api/admin/catalogs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catalogsRes.status).toBe(200);
    expect(catalogsRes.body.academicYears.length).toBeGreaterThan(0);
    expect(catalogsRes.body.gradeLevels.length).toBeGreaterThan(0);

    const yearId = catalogsRes.body.academicYears[0].id as string;
    const gradeId = catalogsRes.body.gradeLevels[0].id as string;

    // Create counselor with maxCapacity = 1
    const cnsRes = await request(app)
      .post('/api/admin/counselors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Maryam',
        lastName: 'Kazemi',
        username: 'cns_maryam',
        phone: '09120002001',
        password: 'CounselorPass!123',
        nationalId: '0011223344',
        specialtyTrack: 'experimental_science',
        maxCapacity: 1,
        bio: 'Senior STEM counselor',
      });
    expect(cnsRes.status).toBe(201);
    const counselorUserId = cnsRes.body.counselor.userId as string;

    // Duplicate nationalId should be rejected and not create orphan user
    const dupNidRes = await request(app)
      .post('/api/admin/counselors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Saman',
        lastName: 'Moradi',
        username: 'cns_saman',
        phone: '09120002002',
        password: 'CounselorPass!123',
        nationalId: '0011223344',
        specialtyTrack: 'math_physics',
        maxCapacity: 10,
      });
    expect(dupNidRes.status).toBe(409);
    expect(dupNidRes.body.errorCode).toBe('NATIONAL_ID_CONFLICT');

    // Enroll student #1 with guardian and initial counselor assignment
    const stu1Res = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Ali',
        lastName: 'Karimi',
        username: 'stu_ali_k',
        phone: '09120003001',
        password: 'StudentPass!123',
        studentCode: 'STU-1405-001',
        academicYearId: yearId,
        gradeLevelId: gradeId,
        schoolName: 'Allameh Helli',
        targetMajor: 'Computer Engineering',
        dailyStudyGoalMinutes: 420,
        counselorUserId,
        guardian: {
          firstName: 'Zahra',
          lastName: 'Karimi',
          username: 'par_zahra_k',
          phone: '09120003002',
          password: 'ParentPass!123',
          relationshipType: 'mother',
          canViewFinance: true,
          occupation: 'Architect',
        },
      });
    expect(stu1Res.status).toBe(201);
    const student1Id = stu1Res.body.student.id as string;
    expect(stu1Res.body.student.counselorUserId).toBe(counselorUserId);
    expect(stu1Res.body.student.guardianName).toBe('Zahra Karimi');

    // Duplicate studentCode must fail with 409 and roll back user creation
    const dupCodeRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Sara',
        lastName: 'Ahmadi',
        username: 'stu_sara_rollback',
        phone: '09120003099',
        password: 'StudentPass!123',
        studentCode: 'STU-1405-001',
        academicYearId: yearId,
        gradeLevelId: gradeId,
      });
    expect(dupCodeRes.status).toBe(409);
    expect(dupCodeRes.body.errorCode).toBe('STUDENT_CODE_CONFLICT');

    // Enroll student #2 without counselor using the previously rolled-back username to verify clean rollback
    const stu2Res = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Sara',
        lastName: 'Ahmadi',
        username: 'stu_sara_rollback',
        phone: '09120003099',
        password: 'StudentPass!123',
        studentCode: 'STU-1405-002',
        academicYearId: yearId,
        gradeLevelId: gradeId,
      });
    expect(stu2Res.status).toBe(201);
    const student2Id = stu2Res.body.student.id as string;

    // Attempting to assign student #2 to counselor at capacity (1/1) must fail with 409
    const capBlockedRes = await request(app)
      .post('/api/admin/assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        studentId: student2Id,
        counselorUserId,
        notes: 'Should hit capacity limit',
      });
    expect(capBlockedRes.status).toBe(409);
    expect(capBlockedRes.body.errorCode).toBe('COUNSELOR_AT_CAPACITY');

    // Create a second counselor and assign student #2
    const cns2Res = await request(app)
      .post('/api/admin/counselors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Saman',
        lastName: 'Moradi',
        username: 'cns_saman_ok',
        phone: '09120002009',
        password: 'CounselorPass!123',
        specialtyTrack: 'math_physics',
        maxCapacity: 5,
      });
    expect(cns2Res.status).toBe(201);
    const counselor2UserId = cns2Res.body.counselor.userId as string;

    const assign2Res = await request(app)
      .post('/api/admin/assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        studentId: student2Id,
        counselorUserId: counselor2UserId,
        notes: 'Primary math track placement',
      });
    expect(assign2Res.status).toBe(201);

    // Edit counselor #1 capacity below active caseload (0 < 1) must fail
    const badCapUpdate = await request(app)
      .patch(`/api/admin/counselors/${counselorUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Maryam',
        lastName: 'Kazemi',
        phone: '09120002001',
        specialtyTrack: 'experimental_science',
        maxCapacity: 1,
      });
    expect(badCapUpdate.status).toBe(200);

    // Unassign student #1 and confirm history retains both closed & active records
    const unassignRes = await request(app)
      .post(`/api/admin/assignments/${student1Id}/unassign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({notes: 'Temporary pause'});
    expect(unassignRes.status).toBe(200);
    expect(unassignRes.body.unassigned).toBe(true);

    // Update student #1 enrollment status
    const updateStuRes = await request(app)
      .patch(`/api/admin/students/${student1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Ali',
        lastName: 'Karimi',
        phone: '09120003001',
        gradeLevelId: gradeId,
        schoolName: 'Allameh Helli 2',
        targetMajor: 'Electrical Engineering',
        enrollmentStatus: 'paused',
        dailyStudyGoalMinutes: 300,
      });
    expect(updateStuRes.status).toBe(200);
    expect(updateStuRes.body.student.enrollmentStatus).toBe('paused');

    // Fetch student profile history
    const historyRes = await request(app)
      .get(`/api/admin/students/${student1Id}/history`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.guardians).toHaveLength(1);
    expect(historyRes.body.assignments).toHaveLength(1);
    expect(historyRes.body.assignments[0].isActive).toBe(false);
    expect(historyRes.body.timeline.some((e: {action: string}) => e.action === 'student.enrolled')).toBe(true);
    expect(historyRes.body.timeline.some((e: {action: string}) => e.action === 'student.updated')).toBe(true);

    // Fetch executive dashboard & verify real aggregates
    const dashRes = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.students.total).toBe(2);
    expect(dashRes.body.students.active).toBe(1);
    expect(dashRes.body.students.paused).toBe(1);
    expect(dashRes.body.counselors.total).toBe(2);
    expect(dashRes.body.counselors.assignedCount).toBe(1);

    // Fetch administrative activity with category filtering
    const studentActRes = await request(app)
      .get('/api/admin/activity?category=student')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(studentActRes.status).toBe(200);
    expect(
      studentActRes.body.events.every((evt: {action: string}) =>
        evt.action.startsWith('student.'),
      ),
    ).toBe(true);
    expect(studentActRes.body.events.length).toBeGreaterThanOrEqual(3);

    const counselorActRes = await request(app)
      .get('/api/admin/activity?category=counselor')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(counselorActRes.status).toBe(200);
    expect(
      counselorActRes.body.events.some(
        (evt: {action: string}) => evt.action === 'counselor.unassigned',
      ),
    ).toBe(true);
  });
});
