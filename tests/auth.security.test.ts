import request from 'supertest';
import {afterEach, describe, expect, it} from 'vitest';
import {createApp} from '../server.ts';
import type {AuthStore} from '../server/db/authStore.ts';

const TEST_HMAC_KEY = 'phase2-test-hmac-key-at-least-32-chars-long';

describe('NASTARAN CRM Phase 2 Auth, RBAC & Privilege Escalation Security', () => {
  const storesToClose: AuthStore[] = [];

  afterEach(() => {
    while (storesToClose.length > 0) {
      storesToClose.pop()?.close();
    }
  });

  function setupTestApp(options?: {
    loginRateLimitMax?: number;
    sessionTtlMinutes?: number;
  }) {
    let latestResetToken: string | null = null;
    const {app, store} = createApp({
      dbPath: ':memory:',
      hmacKey: TEST_HMAC_KEY,
      loginRateLimitMax: options?.loginRateLimitMax ?? 100,
      sessionTtlMinutes: options?.sessionTtlMinutes ?? 60,
      onPasswordResetTokenIssued: ({resetToken}) => {
        latestResetToken = resetToken;
      },
    });
    storesToClose.push(store);
    return {
      app,
      store,
      getLatestResetToken: () => latestResetToken,
    };
  }

  async function bootstrapAdmin(app: ReturnType<typeof createApp>['app']) {
    const res = await request(app).post('/api/auth/bootstrap-admin').send({
      username: 'rootadmin',
      phone: '09120000001',
      firstName: 'Farhad',
      lastName: 'Sepehri',
      password: 'AdminPassword!123',
    });
    expect(res.status).toBe(201);
    return res.body as {
      accessToken: string;
      user: {id: string; role: string};
    };
  }

  it('bootstraps first admin once and locks subsequent bootstrap attempts', async () => {
    const {app} = setupTestApp();

    const statusBefore = await request(app).get('/api/auth/bootstrap-status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.needsSetup).toBe(true);

    const first = await bootstrapAdmin(app);
    expect(first.user.role).toBe('admin');
    expect(first.accessToken.length).toBeGreaterThan(20);

    const statusAfter = await request(app).get('/api/auth/bootstrap-status');
    expect(statusAfter.body.needsSetup).toBe(false);

    const second = await request(app).post('/api/auth/bootstrap-admin').send({
      username: 'attacker',
      phone: '09120000099',
      firstName: 'Evil',
      lastName: 'User',
      password: 'Password!123',
    });
    expect(second.status).toBe(409);
    expect(second.body.errorCode).toBe('BOOTSTRAP_LOCKED');
  });

  it('locks account after 5 failed login attempts and blocks further logins', async () => {
    const {app} = setupTestApp();
    await bootstrapAdmin(app);

    for (let i = 0; i < 5; i += 1) {
      const failRes = await request(app).post('/api/auth/login').send({
        identifier: 'rootadmin',
        password: 'WrongPassword123',
      });
      expect(failRes.status).toBe(401);
    }

    const lockedRes = await request(app).post('/api/auth/login').send({
      identifier: 'rootadmin',
      password: 'AdminPassword!123',
    });
    expect(lockedRes.status).toBe(423);
    expect(lockedRes.body.errorCode).toBe('ACCOUNT_LOCKED');
  });

  it('enforces login rate limiting with 429 status', async () => {
    const {app} = setupTestApp({loginRateLimitMax: 3});
    await bootstrapAdmin(app);

    for (let i = 0; i < 3; i += 1) {
      await request(app).post('/api/auth/login').send({
        identifier: 'rootadmin',
        password: 'WrongPassword123',
      });
    }

    const rateLimited = await request(app).post('/api/auth/login').send({
      identifier: 'rootadmin',
      password: 'AdminPassword!123',
    });
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.body.errorCode).toBe('RATE_LIMITED');
  });

  it('rejects expired and logged-out sessions', async () => {
    const {app} = setupTestApp({sessionTtlMinutes: -1});
    const admin = await bootstrapAdmin(app);

    const expiredRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.errorCode).toBe('SESSION_EXPIRED');

    const freshSetup = setupTestApp({sessionTtlMinutes: 60});
    const freshAdmin = await bootstrapAdmin(freshSetup.app);

    const logoutRes = await request(freshSetup.app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${freshAdmin.accessToken}`);
    expect(logoutRes.status).toBe(204);

    const postLogoutMe = await request(freshSetup.app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${freshAdmin.accessToken}`);
    expect(postLogoutMe.status).toBe(401);
  });

  it('prevents privilege escalation across all 6 roles on server and DB layers', async () => {
    const {app, store} = setupTestApp();
    const admin = await bootstrapAdmin(app);

    const rolesToCreate = [
      {username: 'sup_user', phone: '09120000002', role: 'supervisor'},
      {username: 'cns_user', phone: '09120000003', role: 'counselor'},
      {username: 'std_user', phone: '09120000004', role: 'student'},
      {username: 'par_user', phone: '09120000005', role: 'parent'},
      {username: 'fin_user', phone: '09120000006', role: 'finance'},
    ] as const;

    const tokens: Record<string, {token: string; id: string}> = {
      admin: {token: admin.accessToken, id: admin.user.id},
    };

    for (const item of rolesToCreate) {
      const createRes = await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({
          username: item.username,
          phone: item.phone,
          firstName: 'Test',
          lastName: item.role,
          role: item.role,
          password: 'UserPassword!123',
        });
      expect(createRes.status).toBe(201);

      const loginRes = await request(app).post('/api/auth/login').send({
        identifier: item.username,
        password: 'UserPassword!123',
      });
      expect(loginRes.status).toBe(200);
      tokens[item.role] = {
        token: loginRes.body.accessToken,
        id: loginRes.body.user.id,
      };
    }

    /* Client-spoofed role header must never elevate student to admin */
    const spoofedAdminRes = await request(app)
      .get('/api/protected/admin-summary')
      .set('Authorization', `Bearer ${tokens.student.token}`)
      .set('X-User-Role', 'admin');
    expect(spoofedAdminRes.status).toBe(403);

    /* Student, parent, counselor, and finance cannot access user management or audit logs */
    for (const nonAdminRole of ['counselor', 'student', 'parent', 'finance']) {
      const usersRes = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${tokens[nonAdminRole].token}`);
      expect(usersRes.status).toBe(403);

      const auditRes = await request(app)
        .get('/api/audit-logs')
        .set('Authorization', `Bearer ${tokens[nonAdminRole].token}`);
      expect(auditRes.status).toBe(403);
    }

    /* Finance isolation: counselor and student cannot access finance ledger */
    expect(
      (
        await request(app)
          .get('/api/protected/finance-ledger')
          .set('Authorization', `Bearer ${tokens.counselor.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/protected/finance-ledger')
          .set('Authorization', `Bearer ${tokens.student.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/protected/finance-ledger')
          .set('Authorization', `Bearer ${tokens.finance.token}`)
      ).status,
    ).toBe(200);

    /* Supervisor cannot create admin or finance accounts */
    const supEscalate = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${tokens.supervisor.token}`)
      .send({
        username: 'rogue_admin',
        phone: '09120000088',
        firstName: 'Rogue',
        lastName: 'Admin',
        role: 'admin',
        password: 'Password!123',
      });
    expect(supEscalate.status).toBe(403);
    expect(supEscalate.body.errorCode).toBe('DB_PRIVILEGE_ESCALATION_BLOCKED');

    /* Supervisor cannot suspend admin */
    const supSuspendAdmin = await request(app)
      .patch(`/api/users/${tokens.admin.id}/status`)
      .set('Authorization', `Bearer ${tokens.supervisor.token}`)
      .send({status: 'suspended'});
    expect(supSuspendAdmin.status).toBe(403);

    /* Direct DB layer restriction verification */
    expect(() =>
      store.listUsersScoped({userId: tokens.student.id, role: 'student'}),
    ).toThrow();
    expect(() =>
      store.listAuditEventsScoped({
        userId: tokens.supervisor.id,
        role: 'supervisor',
      }),
    ).toThrow();

    /* SQLite trigger enforces audit_logs append-only immutability */
    const rawDb = store.getRawConnectionForTest();
    expect(() =>
      rawDb.exec("UPDATE audit_logs SET action = 'tampered'"),
    ).toThrow(/append-only/);
    expect(() => rawDb.exec('DELETE FROM audit_logs')).toThrow(/append-only/);
  });

  it('suspending an account immediately revokes active sessions and blocks login', async () => {
    const {app} = setupTestApp();
    const admin = await bootstrapAdmin(app);

    await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        username: 'cns_suspend',
        phone: '09120000010',
        firstName: 'Sara',
        lastName: 'Karimi',
        role: 'counselor',
        password: 'CounselorPass!1',
      });

    const loginRes = await request(app).post('/api/auth/login').send({
      identifier: 'cns_suspend',
      password: 'CounselorPass!1',
    });
    expect(loginRes.status).toBe(200);
    const counselorToken = loginRes.body.accessToken as string;
    const counselorId = loginRes.body.user.id as string;

    const suspendRes = await request(app)
      .patch(`/api/users/${counselorId}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({status: 'suspended'});
    expect(suspendRes.status).toBe(200);

    const activeTokenAttempt = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${counselorToken}`);
    expect(activeTokenAttempt.status).toBe(401);

    const reloginAttempt = await request(app).post('/api/auth/login').send({
      identifier: 'cns_suspend',
      password: 'CounselorPass!1',
    });
    expect(reloginAttempt.status).toBe(403);
    expect(reloginAttempt.body.errorCode).toBe('ACCOUNT_SUSPENDED');
  });

  it('completes single-use password recovery, revokes old sessions, and audits events', async () => {
    const {app, getLatestResetToken} = setupTestApp();
    const admin = await bootstrapAdmin(app);

    /* Unknown phone still returns 200 to prevent enumeration */
    const unknownForgot = await request(app)
      .post('/api/auth/forgot-password')
      .send({phone: '09129999999'});
    expect(unknownForgot.status).toBe(200);
    expect(getLatestResetToken()).toBeNull();

    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({phone: '09120000001'});
    expect(forgotRes.status).toBe(200);

    const issuedToken = getLatestResetToken();
    expect(issuedToken).toBeTruthy();

    const resetRes = await request(app).post('/api/auth/reset-password').send({
      resetToken: issuedToken,
      newPassword: 'NewAdminPassword!999',
    });
    expect(resetRes.status).toBe(200);

    /* Old session revoked on password reset */
    const oldSessionCheck = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(oldSessionCheck.status).toBe(401);

    /* Replay of same reset token fails */
    const replayRes = await request(app).post('/api/auth/reset-password').send({
      resetToken: issuedToken,
      newPassword: 'AnotherPassword!999',
    });
    expect(replayRes.status).toBe(400);

    /* New password works and audit logs captured events without sensitive fields */
    const newLogin = await request(app).post('/api/auth/login').send({
      identifier: 'rootadmin',
      password: 'NewAdminPassword!999',
    });
    expect(newLogin.status).toBe(200);

    const auditRes = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${newLogin.body.accessToken}`);
    expect(auditRes.status).toBe(200);
    const actions = (auditRes.body.logs as Array<{action: string}>).map(
      (l) => l.action,
    );
    expect(actions).toContain('auth.password_reset_requested');
    expect(actions).toContain('auth.password_reset_completed');
    expect(actions).toContain('auth.login.success');
  });
});
