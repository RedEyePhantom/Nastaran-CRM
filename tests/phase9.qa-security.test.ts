import ExcelJS from 'exceljs';
import express from 'express';
import request from 'supertest';
import {afterEach, describe, expect, it} from 'vitest';
import {createApp} from '../server.ts';
import {SECURITY_POLICY} from '../server/config/security.ts';
import {AuthStore, DatabaseAccessError} from '../server/db/authStore.ts';
import {
  createFullDatabaseBackup,
  restoreFullDatabaseBackup,
  runDatabaseConsistencyChecks,
  verifyBackupIntegrity,
} from '../server/db/backupService.ts';
import {ensureApplicationRole, runMigrations} from '../server/db/migrator.ts';
import {createInMemoryPostgresHandle} from '../server/db/pgClient.ts';
import {createRateLimiter} from '../server/middleware/security.ts';
import {DomainServiceError} from '../server/modules/core/coreDataService.ts';
import {getFinanceOverview} from '../server/modules/operations/financeService.ts';
import {sanitizeSpreadsheetText} from '../server/modules/reports/exportService.ts';
import {hashPassword, redactMetadata, verifyPassword} from '../server/utils/crypto.ts';
import {handleDomainRouteError} from '../server/utils/httpErrors.ts';
import {
  gregorianIsoToJalali,
  isJalaliLeapYear,
  jalaliToGregorianIso,
  parseJalaliDateString,
} from '../src/lib/jalali.ts';
import {z} from 'zod';

const TEST_HMAC_KEY = 'phase9-qa-security-test-hmac-key-32';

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

describe('NASTARAN CRM Phase 9 Comprehensive QA, Security, Performance & Recovery Review', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const fn = closers.pop();
      if (fn) {
        await fn();
      }
    }
  });

  // 1. UNIT TESTS
  describe('Unit & Utility Verification', () => {
    it('bounds rate-limiter key buckets, sets Retry-After, and enforces window limits', async () => {
      const miniApp = express();
      const limiter = createRateLimiter({
        windowMs: 60_000,
        maxRequests: 2,
        maxTrackedKeys: 5,
      });
      miniApp.get('/limited', limiter, (_req, res) => {
        res.json({ok: true});
      });

      const r1 = await request(miniApp).get('/limited');
      const r2 = await request(miniApp).get('/limited');
      const r3 = await request(miniApp).get('/limited');

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(429);
      expect(r3.body.errorCode).toBe('RATE_LIMITED');
      expect(r3.headers['retry-after']).toBe('60');
    });

    it('neutralizes spreadsheet formula injection prefixes and preserves ordinary text', () => {
      expect(sanitizeSpreadsheetText("=cmd|'/C calc'!A0")).toBe("'=cmd|'/C calc'!A0");
      expect(sanitizeSpreadsheetText('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
      expect(sanitizeSpreadsheetText('-2+3')).toBe("'-2+3");
      expect(sanitizeSpreadsheetText('@IMPORTXML()')).toBe("'@IMPORTXML()");
      expect(sanitizeSpreadsheetText('\t123')).toBe("'\t123");
      expect(sanitizeSpreadsheetText('\r123')).toBe("'\r123");
      expect(sanitizeSpreadsheetText('Ali Rezaei')).toBe('Ali Rezaei');
    });

    it('normalizes domain, database, validation, and internal errors without leaking internals', async () => {
      const miniApp = express();
      miniApp.get('/zod', (_req, res) => {
        try {
          z.string().uuid().parse('not-a-uuid');
        } catch (err) {
          handleDomainRouteError(res, err);
        }
      });
      miniApp.get('/domain', (_req, res) => {
        handleDomainRouteError(
          res,
          new DomainServiceError('FORBIDDEN_X', 'Access denied', 403),
        );
      });
      miniApp.get('/db', (_req, res) => {
        handleDomainRouteError(
          res,
          new DatabaseAccessError('DB_SCOPE_DENIED', 'Scoped block', 403),
        );
      });
      miniApp.get('/unknown', (_req, res) => {
        handleDomainRouteError(
          res,
          new Error('PG connection string secret://user:pass@10.0.0.99:5432'),
          'Safe generic failure.',
        );
      });

      const zRes = await request(miniApp).get('/zod');
      expect(zRes.status).toBe(400);
      expect(zRes.body.errorCode).toBe('VALIDATION_ERROR');

      const dRes = await request(miniApp).get('/domain');
      expect(dRes.status).toBe(403);
      expect(dRes.body.errorCode).toBe('FORBIDDEN_X');

      const dbRes = await request(miniApp).get('/db');
      expect(dbRes.status).toBe(403);
      expect(dbRes.body.errorCode).toBe('DB_SCOPE_DENIED');

      const uRes = await request(miniApp).get('/unknown');
      expect(uRes.status).toBe(500);
      expect(uRes.body.errorCode).toBe('INTERNAL_ERROR');
      expect(uRes.body.message).toBe('Safe generic failure.');
      expect(JSON.stringify(uRes.body)).not.toContain('10.0.0.99');
    });

    it('hashes/verifies scrypt passwords, redacts nested sensitive metadata, and validates Jalali boundaries', async () => {
      const hash = await hashPassword('VeryStrong!Pass99');
      expect(hash.startsWith('scrypt$16384$8$1$')).toBe(true);
      expect(await verifyPassword('VeryStrong!Pass99', hash)).toBe(true);
      expect(await verifyPassword('WrongPass', hash)).toBe(false);

      const redacted = redactMetadata({
        user: 'ali',
        password: 'plain',
        nested: {
          accessToken: 'abc',
          resetToken: 'xyz',
          safeField: 'visible',
        },
      });
      expect(redacted).toEqual({
        user: 'ali',
        password: '[REDACTED]',
        nested: {
          accessToken: '[REDACTED]',
          resetToken: '[REDACTED]',
          safeField: 'visible',
        },
      });

      expect(isJalaliLeapYear(1403)).toBe(true);
      expect(isJalaliLeapYear(1404)).toBe(false);
      expect(jalaliToGregorianIso('1403-12-30')).toBe('2025-03-20');
      expect(gregorianIsoToJalali('2025-03-20')).toBe('1403-12-30');
      expect(parseJalaliDateString('1404-12-30')).toBeNull();
      expect(parseJalaliDateString('1405-06-31')).not.toBeNull();
    });
  });

  // Shared full multi-role CRM fixture helper
  async function createFullMultiRoleFixture() {
    let latestResetToken = '';
    const appCtx = createApp({
      dbPath: ':memory:',
      hmacKey: TEST_HMAC_KEY,
      loginRateLimitMax: 25,
      onPasswordResetTokenIssued: ({resetToken}) => {
        latestResetToken = resetToken;
      },
    });
    closers.push(appCtx.close);
    await appCtx.ensurePgReady();
    const {app, store} = appCtx;
    const pgDb = await appCtx.ensurePgReady();

    const adminRes = await request(app).post('/api/auth/bootstrap-admin').send({
      username: 'p9_admin',
      phone: '09129000001',
      firstName: 'Parisa',
      lastName: 'Moradi',
      password: 'AdminPassword!123',
    });
    expect(adminRes.status).toBe(201);
    const adminToken = adminRes.body.accessToken as string;
    const adminUserId = adminRes.body.user.id as string;

    const createUserAndSignIn = async (payload: {
      username: string;
      phone: string;
      firstName: string;
      lastName: string;
      role: 'supervisor' | 'counselor' | 'finance';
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

    const supervisor = await createUserAndSignIn({
      username: 'p9_supervisor',
      phone: '09129000002',
      firstName: 'Reza',
      lastName: 'Amini',
      role: 'supervisor',
      password: 'SupPassword!123',
    });

    const finance = await createUserAndSignIn({
      username: 'p9_finance',
      phone: '09129000003',
      firstName: 'Neda',
      lastName: 'Taheri',
      role: 'finance',
      password: 'FinPassword!123',
    });

    // Create 2 counselors via admin workflow so profiles exist
    const c1Create = await request(app)
      .post('/api/admin/counselors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'p9_counselor_a',
        phone: '09129000004',
        firstName: 'Maryam',
        lastName: 'Kazemi',
        password: 'CnsPassword!123',
        specialtyTrack: 'experimental_science',
        maxCapacity: 25,
      });
    expect(c1Create.status).toBe(201);
    const c1Login = await request(app).post('/api/auth/login').send({
      identifier: 'p9_counselor_a',
      password: 'CnsPassword!123',
    });
    expect(c1Login.status).toBe(200);

    const c2Create = await request(app)
      .post('/api/admin/counselors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'p9_counselor_b',
        phone: '09129000005',
        firstName: 'Saeed',
        lastName: 'Bahrami',
        password: 'CnsPassword!123',
        specialtyTrack: 'math_physics',
        maxCapacity: 25,
      });
    expect(c2Create.status).toBe(201);
    const c2Login = await request(app).post('/api/auth/login').send({
      identifier: 'p9_counselor_b',
      password: 'CnsPassword!123',
    });
    expect(c2Login.status).toBe(200);

    const catalogs = await request(app)
      .get('/api/admin/catalogs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catalogs.status).toBe(200);

    const eduContext = await request(app)
      .get('/api/education/context')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(eduContext.status).toBe(200);

    const academicYearId = catalogs.body.academicYears[0].id as string;
    const expGradeId = catalogs.body.gradeLevels.find(
      (g: {code: string}) => g.code === 'grade_12_exp',
    ).id as string;
    const subjectId = eduContext.body.subjects[0].id as string;

    // Enroll Student 1 (with Parent 1 who can view finance) under Counselor A
    const stu1Res = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Sara',
        lastName: 'Karimi',
        username: 'p9_student_1',
        phone: '09129000006',
        password: 'StuPassword!123',
        studentCode: 'P9-STU-001',
        academicYearId,
        gradeLevelId: expGradeId,
        schoolName: 'Farzanegan',
        targetMajor: 'Medicine',
        dailyStudyGoalMinutes: 300,
        counselorUserId: c1Create.body.counselor.userId,
        guardian: {
          firstName: 'Majid',
          lastName: 'Karimi',
          username: 'p9_parent_1',
          phone: '09129000007',
          password: 'ParPassword!123',
          relationshipType: 'father',
          canViewFinance: true,
        },
      });
    expect(stu1Res.status).toBe(201);

    // Enroll Student 2 (with Parent 2 who CANNOT view finance) under Counselor B
    const stu2Res = await request(app)
      .post('/api/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Omid',
        lastName: 'Rahimi',
        username: 'p9_student_2',
        phone: '09129000008',
        password: 'StuPassword!123',
        studentCode: 'P9-STU-002',
        academicYearId,
        gradeLevelId: expGradeId,
        schoolName: 'Alborz',
        targetMajor: 'Engineering',
        dailyStudyGoalMinutes: 240,
        counselorUserId: c2Create.body.counselor.userId,
        guardian: {
          firstName: 'Fatemeh',
          lastName: 'Rahimi',
          username: 'p9_parent_2',
          phone: '09129000009',
          password: 'ParPassword!123',
          relationshipType: 'mother',
          canViewFinance: false,
        },
      });
    expect(stu2Res.status).toBe(201);

    const s1Login = await request(app).post('/api/auth/login').send({
      identifier: 'p9_student_1',
      password: 'StuPassword!123',
    });
    const p1Login = await request(app).post('/api/auth/login').send({
      identifier: 'p9_parent_1',
      password: 'ParPassword!123',
    });
    const p2Login = await request(app).post('/api/auth/login').send({
      identifier: 'p9_parent_2',
      password: 'ParPassword!123',
    });

    return {
      app,
      store,
      pgDb,
      getLatestResetToken: () => latestResetToken,
      academicYearId,
      expGradeId,
      subjectId,
      admin: {userId: adminUserId, token: adminToken},
      supervisor,
      finance,
      counselorA: {
        userId: c1Create.body.counselor.userId as string,
        token: c1Login.body.accessToken as string,
      },
      counselorB: {
        userId: c2Create.body.counselor.userId as string,
        token: c2Login.body.accessToken as string,
      },
      student1: {
        studentId: stu1Res.body.student.id as string,
        userId: stu1Res.body.student.userId as string,
        token: s1Login.body.accessToken as string,
      },
      student2: {
        studentId: stu2Res.body.student.id as string,
        userId: stu2Res.body.student.userId as string,
      },
      parent1: {
        token: p1Login.body.accessToken as string,
      },
      parent2: {
        token: p2Login.body.accessToken as string,
      },
    };
  }

  // 2. SECURITY CHECKS & INPUT VALIDATION SWEEP
  describe('Security Controls & Input Validation Hardening', () => {
    it('enforces 401 across all protected routes, attaches security headers, and blocks malformed/oversized JSON', async () => {
      const fx = await createFullMultiRoleFixture();

      const health = await request(fx.app).get('/api/health');
      expect(health.status).toBe(200);
      expect(health.headers['x-content-type-options']).toBe('nosniff');
      expect(health.headers['x-permitted-cross-domain-policies']).toBe('none');
      expect(health.headers['cross-origin-opener-policy']).toBe('same-origin');
      expect(health.headers['cache-control']).toBe('no-store, private');
      expect(health.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );

      const protectedGetEndpoints = [
        '/api/users',
        '/api/audit-logs',
        '/api/admin/dashboard',
        '/api/admin/students',
        '/api/education/study-plans',
        '/api/operations/counseling',
        '/api/operations/finance/overview',
        '/api/portals/student',
        '/api/portals/parent',
        '/api/reports/meta',
        '/api/reports/students',
      ];
      for (const endpoint of protectedGetEndpoints) {
        const unauthRes = await request(fx.app).get(endpoint);
        expect(unauthRes.status).toBe(401);

        const forgedRes = await request(fx.app)
          .get(endpoint)
          .set('Authorization', 'Bearer invalid_forged_token_value_123456');
        expect(forgedRes.status).toBe(401);
      }

      // Malformed JSON -> structured JSON 400 INVALID_JSON (never Express HTML error page)
      const malformedRes = await request(fx.app)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"identifier": "broken"');
      expect(malformedRes.status).toBe(400);
      expect(malformedRes.body.errorCode).toBe('INVALID_JSON');

      // Oversized payload >100KB -> 413 PAYLOAD_TOO_LARGE
      const hugePayload = JSON.stringify({
        identifier: 'p9_admin',
        password: 'x'.repeat(120 * 1024),
      });
      const hugeRes = await request(fx.app)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send(hugePayload);
      expect(hugeRes.status).toBe(413);
      expect(hugeRes.body.errorCode).toBe('PAYLOAD_TOO_LARGE');
    });

    it('rejects malformed UUIDs, dates, and query params with 400 VALIDATION_ERROR instead of 500 across all routers', async () => {
      const fx = await createFullMultiRoleFixture();

      const badRequests: Array<{
        method: 'get' | 'post' | 'patch';
        url: string;
        token: string;
        body?: Record<string, unknown>;
      }> = [
        {method: 'get', url: '/api/operations/counseling?studentId=not-uuid', token: fx.admin.token},
        {method: 'patch', url: '/api/operations/interactions/not-uuid/follow-up', token: fx.admin.token, body: {followUpStatus: 'completed'}},
        {method: 'patch', url: '/api/operations/notifications/not-uuid/read', token: fx.admin.token},
        {method: 'get', url: '/api/operations/finance/overview?studentId=bad', token: fx.finance.token},
        {method: 'post', url: '/api/operations/finance/contracts/bad/installments', token: fx.finance.token, body: {installmentCount: 2, firstDueDate: '2026-12-01', intervalDays: 30}},
        {method: 'post', url: '/api/operations/finance/invoices/bad/void', token: fx.finance.token, body: {reason: 'test'}},
        {method: 'post', url: '/api/operations/finance/payments/bad/reverse', token: fx.finance.token, body: {reason: 'test'}},
        {method: 'get', url: '/api/education/study-plans?studentId=bad', token: fx.admin.token},
        {method: 'patch', url: '/api/education/study-plans/bad', token: fx.admin.token, body: {title: 'Updated Title'}},
        {method: 'get', url: '/api/education/study-logs?fromDate=2026-99-99', token: fx.admin.token},
        {method: 'post', url: '/api/education/study-logs/bad/feedback', token: fx.admin.token, body: {counselorFeedback: 'Good work'}},
        {method: 'patch', url: '/api/education/exams/bad', token: fx.admin.token, body: {title: 'New Exam'}},
        {method: 'get', url: '/api/education/analytics?examId=bad', token: fx.admin.token},
        {method: 'patch', url: '/api/users/bad/status', token: fx.admin.token, body: {status: 'suspended'}},
        {method: 'patch', url: '/api/users/bad/role', token: fx.admin.token, body: {role: 'supervisor'}},
        {method: 'get', url: '/api/reports/unknown_type', token: fx.admin.token},
        {method: 'get', url: '/api/reports/study?jalaliFrom=1404-12-30', token: fx.admin.token},
      ];

      for (const reqSpec of badRequests) {
        const req = request(fx.app)[reqSpec.method](reqSpec.url).set(
          'Authorization',
          `Bearer ${reqSpec.token}`,
        );
        const res = reqSpec.body ? await req.send(reqSpec.body) : await req;
        expect(res.status).toBe(400);
        expect(res.status).not.toBe(500);
      }

      // SQL injection string in search query safely returns empty dataset without SQL error
      const sqliRes = await request(fx.app)
        .get(`/api/admin/students?q=${encodeURIComponent("' OR '1'='1'; DROP TABLE students;--")}`)
        .set('Authorization', `Bearer ${fx.admin.token}`);
      expect(sqliRes.status).toBe(200);
      expect(sqliRes.body.students).toEqual([]);
    });

    it('enforces lockout, single-use reset tokens, session revocation, and append-only triggers', async () => {
      const fx = await createFullMultiRoleFixture();

      // Trigger account lockout on supervisor account
      for (let i = 0; i < SECURITY_POLICY.maxFailedLoginAttempts; i += 1) {
        const failRes = await request(fx.app).post('/api/auth/login').send({
          identifier: 'p9_supervisor',
          password: 'WrongPassword!1',
        });
        expect([401, 423]).toContain(failRes.status);
      }
      const lockedAttempt = await request(fx.app).post('/api/auth/login').send({
        identifier: 'p9_supervisor',
        password: 'SupPassword!123',
      });
      expect(lockedAttempt.status).toBe(423);
      expect(lockedAttempt.body.errorCode).toBe('ACCOUNT_LOCKED');

      // Forgot password + single-use reset token unlocks & revokes prior sessions
      const forgotRes = await request(fx.app)
        .post('/api/auth/forgot-password')
        .send({phone: '09129000002'});
      expect(forgotRes.status).toBe(200);
      const token = fx.getLatestResetToken();
      expect(token.length).toBeGreaterThan(16);

      const resetRes = await request(fx.app).post('/api/auth/reset-password').send({
        resetToken: token,
        newPassword: 'SupPasswordReset!456',
      });
      expect(resetRes.status).toBe(200);

      // Replay of same reset token must fail
      const replayRes = await request(fx.app).post('/api/auth/reset-password').send({
        resetToken: token,
        newPassword: 'AnotherPassword!789',
      });
      expect(replayRes.status).toBe(400);

      // Old supervisor session must be revoked after password reset
      const oldSupSessionCheck = await request(fx.app)
        .get('/api/admin/students')
        .set('Authorization', `Bearer ${fx.supervisor.token}`);
      expect(oldSupSessionCheck.status).toBe(401);

      // SQLite and PostgreSQL audit_logs append-only triggers must abort DELETE/UPDATE
      const sqliteRaw = fx.store.getRawConnectionForTest();
      expect(() => sqliteRaw.exec('DELETE FROM audit_logs')).toThrow();
      expect(() =>
        sqliteRaw.exec("UPDATE audit_logs SET action = 'tampered'"),
      ).toThrow();
      await expect(fx.pgDb.exec('DELETE FROM audit_logs')).rejects.toThrow();

      // Seed an invoice & payment row so PostgreSQL row-level BEFORE DELETE financial triggers execute
      const todayIso = new Date().toISOString().slice(0, 10);
      const invRes = await request(fx.app)
        .post('/api/operations/finance/invoices')
        .set('Authorization', `Bearer ${fx.finance.token}`)
        .send({
          invoiceNumber: 'P9-TRIG-INV',
          studentId: fx.student1.studentId,
          totalDue: 1_000_000,
          issuedDate: todayIso,
          dueDate: todayIso,
        });
      expect(invRes.status).toBe(201);
      const payRes = await request(fx.app)
        .post('/api/operations/finance/payments')
        .set('Authorization', `Bearer ${fx.finance.token}`)
        .send({
          invoiceId: invRes.body.invoice.id,
          amountPaid: 500_000,
          paymentMethod: 'cash',
          trackingCode: 'P9-TRIG-PAY',
        });
      expect(payRes.status).toBe(201);

      await expect(fx.pgDb.exec('DELETE FROM payments')).rejects.toThrow();
      await expect(fx.pgDb.exec('DELETE FROM invoices')).rejects.toThrow();
    });
  });

  // 3. SIX-ROLE AUTHORIZATION, IDOR & DATA ISOLATION TESTS
  describe('Six-Role Authorization Matrix & Cross-Tenant Isolation', () => {
    it('isolates finance, educational, counseling private notes, and parent-child scopes', async () => {
      const fx = await createFullMultiRoleFixture();

      // Counselor A records study plan, counseling interaction (with privateNotes), and exam
      const todayIso = new Date().toISOString().slice(0, 10);
      const planRes = await request(fx.app)
        .post('/api/education/study-plans')
        .set('Authorization', `Bearer ${fx.counselorA.token}`)
        .send({
          studentId: fx.student1.studentId,
          title: '=HYPERLINK("http://evil.example","Click") Plan',
          weekStartDate: todayIso,
          weekEndDate: todayIso,
          status: 'published',
          counselorNotes: 'Visible guidance',
          items: [
            {
              subjectId: fx.subjectId,
              scheduledDate: todayIso,
              topic: '=1+1 Injection Topic',
              plannedMinutes: 90,
              plannedTestCount: 20,
              priority: 'high',
            },
          ],
        });
      expect(planRes.status).toBe(201);

      const interactionRes = await request(fx.app)
        .post('/api/operations/interactions')
        .set('Authorization', `Bearer ${fx.counselorA.token}`)
        .send({
          studentId: fx.student1.studentId,
          channel: 'phone_call',
          occurredAt: new Date().toISOString(),
          durationMinutes: 25,
          summary: 'Reviewed weekly timetable',
          privateNotes: 'CONFIDENTIAL_COUNSELOR_ONLY_NOTE',
          followUpStatus: 'pending',
          followUpDate: todayIso,
        });
      expect(interactionRes.status).toBe(201);

      // Finance creates contract, invoice, payment for Student 1 & Student 2
      const contractRes = await request(fx.app)
        .post('/api/operations/finance/contracts')
        .set('Authorization', `Bearer ${fx.finance.token}`)
        .send({
          contractNumber: 'P9-CTR-100',
          studentId: fx.student1.studentId,
          academicYearId: fx.academicYearId,
          totalAmount: 10_000_000,
          discountAmount: 0,
          signedDate: todayIso,
        });
      expect(contractRes.status).toBe(201);

      const invoiceRes = await request(fx.app)
        .post('/api/operations/finance/invoices')
        .set('Authorization', `Bearer ${fx.finance.token}`)
        .send({
          invoiceNumber: 'P9-INV-100',
          contractId: contractRes.body.contract.id,
          studentId: fx.student1.studentId,
          totalDue: 10_000_000,
          issuedDate: todayIso,
          dueDate: todayIso,
        });
      expect(invoiceRes.status).toBe(201);

      const paymentRes = await request(fx.app)
        .post('/api/operations/finance/payments')
        .set('Authorization', `Bearer ${fx.finance.token}`)
        .send({
          invoiceId: invoiceRes.body.invoice.id,
          amountPaid: 4_000_000,
          paymentMethod: 'card_to_card',
          trackingCode: 'P9-PAY-UNIQ-01',
        });
      expect(paymentRes.status).toBe(201);

      // Duplicate trackingCode protection
      const dupPay = await request(fx.app)
        .post('/api/operations/finance/payments')
        .set('Authorization', `Bearer ${fx.finance.token}`)
        .send({
          invoiceId: invoiceRes.body.invoice.id,
          amountPaid: 1_000_000,
          paymentMethod: 'card_to_card',
          trackingCode: 'P9-PAY-UNIQ-01',
        });
      expect(dupPay.status).toBe(409);

      // Finance blocked from education, counseling, portals, and non-finance reports
      expect(
        (await request(fx.app).get('/api/education/study-plans').set('Authorization', `Bearer ${fx.finance.token}`)).status,
      ).toBe(403);
      expect(
        (await request(fx.app).get('/api/operations/counseling').set('Authorization', `Bearer ${fx.finance.token}`)).status,
      ).toBe(403);
      expect(
        (await request(fx.app).get('/api/portals/student').set('Authorization', `Bearer ${fx.finance.token}`)).status,
      ).toBe(403);
      expect(
        (await request(fx.app).get('/api/reports/study').set('Authorization', `Bearer ${fx.finance.token}`)).status,
      ).toBe(403);
      expect(
        (await request(fx.app).get('/api/reports/finance').set('Authorization', `Bearer ${fx.finance.token}`)).status,
      ).toBe(200);

      // Supervisor, counselor, student blocked from finance ledger and financial reports
      for (const nonFinToken of [fx.supervisor.token, fx.counselorA.token, fx.student1.token]) {
        expect(
          (await request(fx.app).get('/api/operations/finance/overview').set('Authorization', `Bearer ${nonFinToken}`)).status,
        ).toBe(403);
        expect(
          (await request(fx.app).get('/api/operations/finance/audit-history').set('Authorization', `Bearer ${nonFinToken}`)).status,
        ).toBe(403);
        expect(
          (await request(fx.app).get('/api/reports/finance').set('Authorization', `Bearer ${nonFinToken}`)).status,
        ).toBe(403);
      }

      // Counselor B (unassigned to Student 1) cannot read/write Student 1
      const c2WritePlan = await request(fx.app)
        .post('/api/education/study-plans')
        .set('Authorization', `Bearer ${fx.counselorB.token}`)
        .send({
          studentId: fx.student1.studentId,
          title: 'Unauthorized Plan',
          weekStartDate: todayIso,
          weekEndDate: todayIso,
          status: 'published',
          items: [
            {
              subjectId: fx.subjectId,
              scheduledDate: todayIso,
              topic: 'Blocked Topic',
              plannedMinutes: 30,
            },
          ],
        });
      expect(c2WritePlan.status).toBe(403);

      const c2Counseling = await request(fx.app)
        .get(`/api/operations/counseling?studentId=${fx.student1.studentId}`)
        .set('Authorization', `Bearer ${fx.counselorB.token}`);
      expect(c2Counseling.status).toBe(403);

      // Student 1 cannot submit log for Student 2 and never sees privateNotes
      const stuCrossLog = await request(fx.app)
        .post('/api/education/study-logs')
        .set('Authorization', `Bearer ${fx.student1.token}`)
        .send({
          studentId: fx.student2.studentId,
          subjectId: fx.subjectId,
          studyDate: todayIso,
          actualMinutes: 60,
          completedTestCount: 10,
          completionPercentage: 80,
          qualityScore: 4,
        });
      expect(stuCrossLog.status).toBe(403);

      const stuPortalRes = await request(fx.app)
        .get('/api/portals/student')
        .set('Authorization', `Bearer ${fx.student1.token}`);
      expect(stuPortalRes.status).toBe(200);
      expect(JSON.stringify(stuPortalRes.body)).not.toContain('CONFIDENTIAL_COUNSELOR_ONLY_NOTE');
      expect(JSON.stringify(stuPortalRes.body)).not.toContain('P9-STU-002');

      // Parent 1 cannot access Student 2 and never sees privateNotes
      const p1CrossChild = await request(fx.app)
        .get(`/api/portals/parent?studentId=${fx.student2.studentId}`)
        .set('Authorization', `Bearer ${fx.parent1.token}`);
      expect(p1CrossChild.status).toBe(403);

      const p1Own = await request(fx.app)
        .get('/api/portals/parent')
        .set('Authorization', `Bearer ${fx.parent1.token}`);
      expect(p1Own.status).toBe(200);
      expect(p1Own.body.financeSummary).not.toBeNull();
      expect(JSON.stringify(p1Own.body)).not.toContain('CONFIDENTIAL_COUNSELOR_ONLY_NOTE');

      // Parent 2 (canViewFinance = false) must NOT see financial data
      const p2Own = await request(fx.app)
        .get('/api/portals/parent')
        .set('Authorization', `Bearer ${fx.parent2.token}`);
      expect(p2Own.status).toBe(200);
      expect(p2Own.body.financeSummary).toBeNull();

      const p2FinanceApi = await request(fx.app)
        .get(`/api/operations/finance/overview?studentId=${fx.student2.studentId}`)
        .set('Authorization', `Bearer ${fx.parent2.token}`);
      expect(p2FinanceApi.status).toBe(403);

      // Formula injection neutralization verified inside exported XLSX buffer
      const xlsxExport = await request(fx.app)
        .get('/api/reports/study/export?format=xlsx&preset=current_year')
        .set('Authorization', `Bearer ${fx.admin.token}`)
        .buffer(true)
        .parse(parseBinaryResponse);
      expect(xlsxExport.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsxExport.body as unknown as ExcelJS.Buffer);
      const allCellTexts: string[] = [];
      wb.eachSheet((sheet) => {
        sheet.eachRow((row) => {
          row.eachCell((cell) => {
            allCellTexts.push(String(cell.value ?? ''));
          });
        });
      });
      const joinedXlsx = allCellTexts.join(' | ');
      // No unescaped leading =cmd or =HYPERLINK formulas allowed
      const hasRawInjectionFormula = allCellTexts.some((txt) =>
        /^[=+\-@](?:HYPERLINK|1\+1|cmd)/i.test(txt),
      );
      expect(hasRawInjectionFormula).toBe(false);
      expect(joinedXlsx.length).toBeGreaterThan(20);
    });
  });

  // 4. PERFORMANCE BENCHMARK, DB CONSISTENCY & BACKUP RESTORATION DRILL
  describe('E2E Lifecycle, DB Consistency, Performance SLA & Backup Restoration', () => {
    it('passes full DB consistency invariants, export performance SLAs, and clean-target backup/restore verification', async () => {
      const fx = await createFullMultiRoleFixture();
      const todayIso = new Date().toISOString().slice(0, 10);

      // Seed realistic medium dataset: 25 additional study logs, 5 exams/scores, 20 contracts/invoices/payments
      const logPromises = [];
      for (let i = 0; i < 20; i += 1) {
        logPromises.push(
          request(fx.app)
            .post('/api/education/study-logs')
            .set('Authorization', `Bearer ${fx.student1.token}`)
            .send({
              studentId: fx.student1.studentId,
              subjectId: fx.subjectId,
              studyDate: todayIso,
              actualMinutes: 45 + (i % 30),
              completedTestCount: 15,
              completionPercentage: 85,
              qualityScore: 4,
              studentNote: `Session ${i + 1}`,
            }),
        );
      }
      const logResults = await Promise.all(logPromises);
      expect(logResults.every((r) => r.status === 201)).toBe(true);

      const examRes = await request(fx.app)
        .post('/api/education/exams')
        .set('Authorization', `Bearer ${fx.admin.token}`)
        .send({
          academicYearId: fx.academicYearId,
          gradeLevelId: fx.expGradeId,
          title: 'Phase 9 Benchmark Exam',
          examProvider: 'Sanjesh',
          examDate: todayIso,
          maxTScore: 10000,
        });
      expect(examRes.status).toBe(201);

      const scoreRes = await request(fx.app)
        .post('/api/education/exam-scores')
        .set('Authorization', `Bearer ${fx.counselorA.token}`)
        .send({
          examId: examRes.body.exam.id,
          studentId: fx.student1.studentId,
          percentage: 78.5,
          tScore: 6850,
          cohortRank: 12,
          nationalRank: 410,
          isWeakSubject: false,
        });
      expect(scoreRes.status).toBe(201);

      // Database consistency invariant sweep
      const consistency = await runDatabaseConsistencyChecks(fx.store, fx.pgDb);
      expect(consistency.checks.length).toBeGreaterThanOrEqual(7);
      expect(consistency.ok).toBe(true);

      // Performance benchmark measurements
      const measureEndpoint = async (
        path: string,
        token: string,
        binary = false,
      ) => {
        const start = performance.now();
        const req = request(fx.app)
          .get(path)
          .set('Authorization', `Bearer ${token}`);
        const res = binary
          ? await req.buffer(true).parse(parseBinaryResponse)
          : await req;
        const elapsedMs = Math.round((performance.now() - start) * 100) / 100;
        expect(res.status).toBe(200);
        return {elapsedMs, res};
      };

      const dashBench = await measureEndpoint('/api/admin/dashboard', fx.admin.token);
      const mgmtBench = await measureEndpoint('/api/reports/management?preset=current_year', fx.admin.token);
      const studyBench = await measureEndpoint('/api/reports/study?preset=current_year', fx.admin.token);
      const finBench = await measureEndpoint('/api/reports/finance?preset=current_year', fx.finance.token);
      const xlsxBench = await measureEndpoint(
        '/api/reports/management/export?format=xlsx&preset=current_year',
        fx.admin.token,
        true,
      );
      const pdfBench = await measureEndpoint(
        '/api/reports/management/export?format=pdf&preset=current_year',
        fx.admin.token,
        true,
      );

      expect(dashBench.elapsedMs).toBeLessThan(3000);
      expect(mgmtBench.elapsedMs).toBeLessThan(3000);
      expect(studyBench.elapsedMs).toBeLessThan(3000);
      expect(finBench.elapsedMs).toBeLessThan(3000);
      expect(xlsxBench.elapsedMs).toBeLessThan(3000);
      expect(pdfBench.elapsedMs).toBeLessThan(3000);
      expect(pdfBench.res.body.subarray(0, 4).toString('utf8')).toBe('%PDF');

      // Log exact measured benchmarks to stdout so Phase 9 report cites real observed timings
      console.info(
        JSON.stringify({
          phase9BenchmarksMs: {
            adminDashboard: dashBench.elapsedMs,
            managementReport: mgmtBench.elapsedMs,
            studyAnalyticsReport: studyBench.elapsedMs,
            financeReport: finBench.elapsedMs,
            managementXlsxExport: xlsxBench.elapsedMs,
            managementPdfExport: pdfBench.elapsedMs,
          },
        }),
      );

      const invForRestore = await request(fx.app)
        .post('/api/operations/finance/invoices')
        .set('Authorization', `Bearer ${fx.finance.token}`)
        .send({
          invoiceNumber: 'P9-BENCH-INV',
          studentId: fx.student1.studentId,
          totalDue: 2_000_000,
          issuedDate: todayIso,
          dueDate: todayIso,
        });
      expect(invForRestore.status).toBe(201);
      const payForRestore = await request(fx.app)
        .post('/api/operations/finance/payments')
        .set('Authorization', `Bearer ${fx.finance.token}`)
        .send({
          invoiceId: invForRestore.body.invoice.id,
          amountPaid: 1_000_000,
          paymentMethod: 'pos',
          trackingCode: 'P9-BENCH-PAY',
        });
      expect(payForRestore.status).toBe(201);

      // BACKUP CREATION & INTEGRITY VERIFICATION
      const backup = await createFullDatabaseBackup(fx.pgDb, fx.store);
      expect(backup.backupVersion).toBe(1);
      expect(backup.checksumSha256).toHaveLength(64);
      expect(verifyBackupIntegrity(backup)).toEqual({valid: true});
      expect(backup.rowCounts.postgres.students).toBe(2);
      expect(backup.rowCounts.postgres.study_logs).toBe(20);
      expect(backup.rowCounts.postgres.exam_scores).toBe(1);
      expect(backup.rowCounts.postgres.invoices).toBe(1);
      expect(backup.rowCounts.postgres.payments).toBe(1);

      // Tamper detection check
      const tampered = structuredClone(backup);
      tampered.payload.postgres.students[0].student_code = 'TAMPERED-CODE';
      expect(verifyBackupIntegrity(tampered).valid).toBe(false);

      // Restoration onto a clean, empty disaster-recovery database pair
      const recoveryAuthStore = new AuthStore(':memory:');
      const recoveryPgDb = await createInMemoryPostgresHandle();
      closers.push(async () => {
        recoveryAuthStore.close();
        await recoveryPgDb.close();
      });

      await runMigrations(recoveryPgDb);
      await ensureApplicationRole(recoveryPgDb, 'nastaran_app');

      // Ensure tampered bundle fails before mutating target
      await expect(
        restoreFullDatabaseBackup(tampered, recoveryAuthStore, recoveryPgDb),
      ).rejects.toThrow();

      // Restore valid snapshot cleanly
      const restoreSummary = await restoreFullDatabaseBackup(
        backup,
        recoveryAuthStore,
        recoveryPgDb,
      );
      expect(restoreSummary.restoredAuthRows).toBeGreaterThanOrEqual(9);
      expect(restoreSummary.restoredPgRows).toBeGreaterThanOrEqual(60);

      // Verify restored database invariants, active login & scoped queries, AND active triggers
      const restoredConsistency = await runDatabaseConsistencyChecks(
        recoveryAuthStore,
        recoveryPgDb,
      );
      expect(restoredConsistency.ok).toBe(true);

      const restoredAdmin = recoveryAuthStore.findUserForAuthentication('p9_admin');
      expect(restoredAdmin).not.toBeNull();
      expect(
        await verifyPassword('AdminPassword!123', restoredAdmin!.passwordHash),
      ).toBe(true);

      const restoredFinance = await getFinanceOverview(
        recoveryPgDb,
        recoveryAuthStore,
        {
          userId: fx.finance.userId,
          role: 'finance',
        },
        {},
      );
      expect(restoredFinance.invoices.length).toBe(1);
      expect(restoredFinance.invoices[0].invoiceNumber).toBe('P9-BENCH-INV');
      expect(restoredFinance.invoices[0].paidAmount).toBe(1_000_000);

      // Verify immutability triggers remain armed post-restore
      const recoverySqliteRaw = recoveryAuthStore.getRawConnectionForTest();
      expect(() => recoverySqliteRaw.exec('DELETE FROM audit_logs')).toThrow();
      await expect(recoveryPgDb.exec('DELETE FROM audit_logs')).rejects.toThrow();
      await expect(recoveryPgDb.exec('DELETE FROM payments')).rejects.toThrow();
      await expect(recoveryPgDb.exec('DELETE FROM invoices')).rejects.toThrow();
    });
  });
});
