import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {
  createInMemoryPostgresHandle,
  withActorTransaction,
  type PgDatabaseHandle,
} from '../server/db/pgClient.ts';
import {
  ensureApplicationRole,
  listAppliedMigrations,
  runMigrations,
} from '../server/db/migrator.ts';
import {
  assignCounselor,
  createInvoice,
  createNotification,
  createStudentRecord,
  createStudyPlanWithItems,
  createTuitionContract,
  DomainServiceError,
  listStudentInteractions,
  listStudentInvoices,
  logInteraction,
  markNotificationRead,
  recordExamScore,
  recordPayment,
  submitStudyLog,
  upsertProfile,
} from '../server/modules/core/coreDataService.ts';

describe('Phase 3: PostgreSQL Migrations, Constraints, Ownership & RLS', () => {
  let db: PgDatabaseHandle;

  const ids = {
    adminUser: crypto.randomUUID(),
    supervisorUser: crypto.randomUUID(),
    counselorAUser: crypto.randomUUID(),
    counselorBUser: crypto.randomUUID(),
    studentUser: crypto.randomUUID(),
    otherStudentUser: crypto.randomUUID(),
    parentAllowedUser: crypto.randomUUID(),
    parentRestrictedUser: crypto.randomUUID(),
    financeUser: crypto.randomUUID(),
    academicYear: crypto.randomUUID(),
    gradeLevel: crypto.randomUUID(),
    subjectMath: crypto.randomUUID(),
    examId: crypto.randomUUID(),
  };

  let studentId = '';
  let otherStudentId = '';
  let studyPlanItemId = '';
  let invoiceId = '';
  let notificationId = '';

  beforeAll(async () => {
    db = await createInMemoryPostgresHandle();
    const summary = await runMigrations(db);
    expect(summary.applied).toHaveLength(8);
    expect(summary.skipped).toHaveLength(0);

    await ensureApplicationRole(db, 'nastaran_app');

    // Seed core users and reference catalogs
    await db.transaction(async (tx) => {
      const seedUsers: Array<[string, string, string, string]> = [
        [ids.adminUser, 'admin_p3', '09120000001', 'admin'],
        [ids.supervisorUser, 'sup_p3', '09120000002', 'supervisor'],
        [ids.counselorAUser, 'cns_a_p3', '09120000003', 'counselor'],
        [ids.counselorBUser, 'cns_b_p3', '09120000004', 'counselor'],
        [ids.studentUser, 'std_1_p3', '09120000005', 'student'],
        [ids.otherStudentUser, 'std_2_p3', '09120000006', 'student'],
        [ids.parentAllowedUser, 'par_1_p3', '09120000007', 'parent'],
        [ids.parentRestrictedUser, 'par_2_p3', '09120000008', 'parent'],
        [ids.financeUser, 'fin_p3', '09120000009', 'finance'],
      ];

      for (const [id, username, phone, role] of seedUsers) {
        await tx.query(
          `INSERT INTO users (id, username, phone, password_hash, first_name, last_name, role_code)
           VALUES ($1, $2, $3, 'scrypt$test$hash', 'Test', 'User', $4)`,
          [id, username, phone, role],
        );
      }

      await tx.query(
        `INSERT INTO academic_years (id, code, start_date, end_date, is_active)
         VALUES ($1, '1405-1406', '2026-03-21', '2027-03-20', TRUE)`,
        [ids.academicYear],
      );

      await tx.query(
        `INSERT INTO grade_levels (id, code, track, sort_order)
         VALUES ($1, 'grade_12_math', 'math_physics', 12)`,
        [ids.gradeLevel],
      );

      await tx.query(
        `INSERT INTO subjects (id, code, track, is_specialized, is_active)
         VALUES ($1, 'calculus', 'math_physics', TRUE, TRUE)`,
        [ids.subjectMath],
      );

      await tx.query(
        `INSERT INTO exams (id, academic_year_id, grade_level_id, title, exam_provider, exam_date, max_t_score, created_by_user_id)
         VALUES ($1, $2, $3, 'Diagnostic Exam 01', 'National Center', '2026-05-01', 10000, $4)`,
        [ids.examId, ids.academicYear, ids.gradeLevel, ids.adminUser],
      );
    });
  });

  afterAll(async () => {
    await db.close();
  });

  it('applies all 8 migrations cleanly, records checksums, and stays idempotent on rerun', async () => {
    const secondRun = await runMigrations(db);
    expect(secondRun.applied).toHaveLength(0);
    expect(secondRun.skipped).toHaveLength(8);

    const applied = await listAppliedMigrations(db);
    expect(applied).toHaveLength(8);
    expect(applied[0].version).toBe('0001_identity_rbac_rls');
    expect(applied[7].version).toBe('0008_notifications_and_rls_policies');

    const tablesRes = await db.query<{table_name: string}>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'`,
    );
    const tableNames = new Set(tablesRes.rows.map((r) => r.table_name));

    const requiredTables = [
      'profiles',
      'students',
      'guardians',
      'counselor_assignments',
      'study_plans',
      'study_logs',
      'exams',
      'exam_scores',
      'interactions',
      'invoices',
      'payments',
      'notifications',
      'audit_logs',
    ];

    for (const table of requiredTables) {
      expect(tableNames.has(table)).toBe(true);
    }
  });

  it('detects tampered migration files via SHA-256 checksum verification', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nastaran-mig-'));
    try {
      const migFile = path.join(tmpDir, '0001_sample.sql');
      await fs.writeFile(migFile, 'CREATE TABLE IF NOT EXISTS tmp_check (id INT PRIMARY KEY);', 'utf8');

      const isolatedDb = await createInMemoryPostgresHandle();
      try {
        await runMigrations(isolatedDb, tmpDir);
        await fs.writeFile(migFile, 'CREATE TABLE IF NOT EXISTS tmp_check (id BIGINT PRIMARY KEY);', 'utf8');
        await expect(runMigrations(isolatedDb, tmpDir)).rejects.toThrow(
          /Migration checksum mismatch/,
        );
      } finally {
        await isolatedDb.close();
      }
    } finally {
      await fs.rm(tmpDir, {recursive: true, force: true});
    }
  });

  it('enforces role checks, atomic student + guardian creation, and counselor assignment uniqueness', async () => {
    await expect(
      createStudentRecord(
        db,
        {userId: ids.counselorAUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
        {
          userId: ids.studentUser,
          studentCode: 'STU-BLOCKED',
          academicYearId: ids.academicYear,
          gradeLevelId: ids.gradeLevel,
        },
      ),
    ).rejects.toMatchObject({code: 'FORBIDDEN_STUDENT_CREATE', statusCode: 403});

    // Transactional rollback check: invalid guardian role rolls back student insert too
    await expect(
      createStudentRecord(
        db,
        {userId: ids.supervisorUser, role: 'supervisor', enforceAppRole: 'nastaran_app'},
        {
          userId: ids.studentUser,
          studentCode: 'STU-ROLLBACK',
          academicYearId: ids.academicYear,
          gradeLevelId: ids.gradeLevel,
          guardianLink: {
            guardianUserId: ids.financeUser, // Not a parent role!
            relationshipType: 'father',
          },
        },
      ),
    ).rejects.toMatchObject({code: 'INVALID_GUARDIAN_USER'});

    const verifyRolledBack = await db.query(
      "SELECT id FROM students WHERE student_code = 'STU-ROLLBACK'",
    );
    expect(verifyRolledBack.rows).toHaveLength(0);

    // Valid student + guardian creation
    const student = await createStudentRecord(
      db,
      {userId: ids.supervisorUser, role: 'supervisor', enforceAppRole: 'nastaran_app'},
      {
        userId: ids.studentUser,
        studentCode: 'STU-1405-001',
        academicYearId: ids.academicYear,
        gradeLevelId: ids.gradeLevel,
        schoolName: 'Alborz High School',
        targetMajor: 'Computer Engineering',
        guardianLink: {
          guardianUserId: ids.parentAllowedUser,
          relationshipType: 'mother',
          isPrimaryContact: true,
          canViewFinance: true,
        },
      },
    );
    studentId = student.id;

    const secondStudent = await createStudentRecord(
      db,
      {userId: ids.adminUser, role: 'admin', enforceAppRole: 'nastaran_app'},
      {
        userId: ids.otherStudentUser,
        studentCode: 'STU-1405-002',
        academicYearId: ids.academicYear,
        gradeLevelId: ids.gradeLevel,
        guardianLink: {
          guardianUserId: ids.parentRestrictedUser,
          relationshipType: 'father',
          isPrimaryContact: true,
          canViewFinance: false,
        },
      },
    );
    otherStudentId = secondStudent.id;

    // Profile upsert + national ID constraint
    await upsertProfile(
      db,
      {userId: ids.counselorAUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
      {
        userId: ids.counselorAUser,
        nationalId: '0012345678',
        specialtyTrack: 'math_physics',
        maxCapacity: 2,
        preferredCurrency: 'IRT',
      },
    );

    // Assign counselor B first, then reassign to counselor A -> partial unique active constraint stays valid
    await assignCounselor(
      db,
      {userId: ids.supervisorUser, role: 'supervisor', enforceAppRole: 'nastaran_app'},
      {studentId, counselorUserId: ids.counselorBUser, notes: 'Initial assignment'},
    );
    await assignCounselor(
      db,
      {userId: ids.supervisorUser, role: 'supervisor', enforceAppRole: 'nastaran_app'},
      {studentId, counselorUserId: ids.counselorAUser, notes: 'Reassigned to track specialist'},
    );

    const activeAssignments = await db.query<{counselor_user_id: string; is_active: boolean}>(
      'SELECT counselor_user_id, is_active FROM counselor_assignments WHERE student_id = $1 ORDER BY assigned_at ASC',
      [studentId],
    );
    expect(activeAssignments.rows).toHaveLength(2);
    expect(activeAssignments.rows[0].is_active).toBe(false);
    expect(activeAssignments.rows[1].is_active).toBe(true);
    expect(activeAssignments.rows[1].counselor_user_id).toBe(ids.counselorAUser);
  });

  it('enforces PostgreSQL Row-Level Security across students, study plans, study logs, and exams', async () => {
    // Counselor A creates study plan for assigned student 1
    const plan = await createStudyPlanWithItems(
      db,
      {userId: ids.counselorAUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
      {
        studentId,
        title: 'Week 01 Focused Plan',
        weekStartDate: '2026-04-04',
        weekEndDate: '2026-04-10',
        items: [
          {
            subjectId: ids.subjectMath,
            scheduledDate: '2026-04-04',
            topic: 'Limits and Continuity',
            plannedMinutes: 120,
            plannedTestCount: 30,
            priority: 'high',
          },
        ],
      },
    );
    studyPlanItemId = plan.itemIds[0];

    // Unassigned Counselor B cannot create a plan for student 1 (service + DB RLS check)
    await expect(
      createStudyPlanWithItems(
        db,
        {userId: ids.counselorBUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
        {
          studentId,
          title: 'Unauthorized Plan',
          weekStartDate: '2026-04-04',
          weekEndDate: '2026-04-10',
          items: [
            {
              subjectId: ids.subjectMath,
              scheduledDate: '2026-04-04',
              topic: 'Unauthorized',
              plannedMinutes: 60,
            },
          ],
        },
      ),
    ).rejects.toMatchObject({code: 'COUNSELOR_NOT_ASSIGNED', statusCode: 403});

    // Direct PostgreSQL RLS test under non-superuser role nastaran_app: Counselor B sees 0 students
    const counselorBVisibleStudents = await withActorTransaction(
      db,
      {userId: ids.counselorBUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
      async (tx) => tx.query('SELECT id FROM students'),
    );
    expect(counselorBVisibleStudents.rows).toHaveLength(0);

    // Counselor A sees ONLY student 1 (not student 2)
    const counselorAVisibleStudents = await withActorTransaction(
      db,
      {userId: ids.counselorAUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
      async (tx) => tx.query<{id: string}>('SELECT id FROM students'),
    );
    expect(counselorAVisibleStudents.rows.map((r) => r.id)).toEqual([studentId]);

    // Student submits daily study log for self
    const log = await submitStudyLog(
      db,
      {userId: ids.studentUser, role: 'student', enforceAppRole: 'nastaran_app'},
      {
        studentId,
        studyPlanItemId,
        subjectId: ids.subjectMath,
        studyDate: '2026-04-04',
        actualMinutes: 115,
        completedTestCount: 28,
        completionPercentage: 95,
        qualityScore: 5,
        studentNote: 'Completed calculus set smoothly',
      },
    );
    expect(log.actual_minutes).toBe(115);

    // Student cannot submit study log for another student
    await expect(
      submitStudyLog(
        db,
        {userId: ids.studentUser, role: 'student', enforceAppRole: 'nastaran_app'},
        {
          studentId: otherStudentId,
          subjectId: ids.subjectMath,
          studyDate: '2026-04-04',
          actualMinutes: 60,
          completionPercentage: 50,
          qualityScore: 3,
        },
      ),
    ).rejects.toMatchObject({code: 'STUDENT_OWNERSHIP_REQUIRED', statusCode: 403});

    // Assigned counselor records exam score; finance blocked from exam scores
    const score = await recordExamScore(
      db,
      {userId: ids.counselorAUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
      {
        examId: ids.examId,
        studentId,
        subjectId: ids.subjectMath,
        correctCount: 22,
        wrongCount: 3,
        blankCount: 5,
        percentage: 70.0,
        tScore: 6850,
        cohortRank: 4,
        isWeakSubject: false,
      },
    );
    expect(score.t_score).toBe(6850);

    const financeExamsRead = await withActorTransaction(
      db,
      {userId: ids.financeUser, role: 'finance', enforceAppRole: 'nastaran_app'},
      async (tx) => tx.query('SELECT id FROM exam_scores'),
    );
    expect(financeExamsRead.rows).toHaveLength(0);
  });

  it('protects counseling private_notes from students, parents, and finance roles', async () => {
    await logInteraction(
      db,
      {userId: ids.counselorAUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
      {
        studentId,
        channel: 'phone_call',
        occurredAt: '2026-04-05T14:30:00Z',
        durationMinutes: 25,
        summary: 'Reviewed weekly calculus pacing and test accuracy.',
        privateNotes: 'Confidential counselor note: monitor pre-exam anxiety.',
        followUpDate: '2026-04-12',
        followUpStatus: 'pending',
      },
    );

    const studentView = await listStudentInteractions(
      db,
      {userId: ids.studentUser, role: 'student', enforceAppRole: 'nastaran_app'},
      studentId,
    );
    expect(studentView).toHaveLength(1);
    expect(studentView[0].summary).toContain('calculus pacing');
    expect(studentView[0].private_notes).toBeNull();

    const parentView = await listStudentInteractions(
      db,
      {userId: ids.parentAllowedUser, role: 'parent', enforceAppRole: 'nastaran_app'},
      studentId,
    );
    expect(parentView[0].private_notes).toBeNull();

    const counselorView = await listStudentInteractions(
      db,
      {userId: ids.counselorAUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
      studentId,
    );
    expect(counselorView[0].private_notes).toContain('Confidential counselor note');

    await expect(
      listStudentInteractions(
        db,
        {userId: ids.financeUser, role: 'finance', enforceAppRole: 'nastaran_app'},
        studentId,
      ),
    ).rejects.toMatchObject({code: 'FORBIDDEN_INTERACTION_READ', statusCode: 403});

    // Also verify DB RLS returns 0 rows directly for finance
    const financeDirectSql = await withActorTransaction(
      db,
      {userId: ids.financeUser, role: 'finance', enforceAppRole: 'nastaran_app'},
      async (tx) => tx.query('SELECT id FROM interactions'),
    );
    expect(financeDirectSql.rows).toHaveLength(0);
  });

  it('enforces financial isolation, overpayment rejection, and immutable ledger/audit triggers', async () => {
    // Supervisor and counselor blocked from financial writes and reads
    await expect(
      createInvoice(
        db,
        {userId: ids.supervisorUser, role: 'supervisor', enforceAppRole: 'nastaran_app'},
        {
          invoiceNumber: 'INV-SUP-DENIED',
          studentId,
          totalDue: 15_000_000,
          issuedDate: '2026-04-01',
          dueDate: '2026-04-15',
        },
      ),
    ).rejects.toMatchObject({code: 'FORBIDDEN_FINANCE_WRITE', statusCode: 403});

    // Finance creates tuition contract and invoice in integer IRR
    const contract = await createTuitionContract(
      db,
      {userId: ids.financeUser, role: 'finance', enforceAppRole: 'nastaran_app'},
      {
        contractNumber: 'CNT-1405-001',
        studentId,
        academicYearId: ids.academicYear,
        totalAmount: 120_000_000,
        discountAmount: 10_000_000,
        signedDate: '2026-03-25',
      },
    );
    expect(contract.currency_code).toBe('IRR');

    const invoice = await createInvoice(
      db,
      {userId: ids.financeUser, role: 'finance', enforceAppRole: 'nastaran_app'},
      {
        invoiceNumber: 'INV-1405-001',
        contractId: contract.id,
        studentId,
        totalDue: 55_000_000,
        issuedDate: '2026-04-01',
        dueDate: '2026-04-15',
      },
    );
    invoiceId = invoice.id;

    // Create an invoice for student 2 whose parent has can_view_finance = FALSE
    await createInvoice(
      db,
      {userId: ids.financeUser, role: 'finance', enforceAppRole: 'nastaran_app'},
      {
        invoiceNumber: 'INV-1405-002',
        studentId: otherStudentId,
        totalDue: 40_000_000,
        issuedDate: '2026-04-01',
        dueDate: '2026-04-15',
      },
    );

    // Partial payment then final payment; reject overpayment
    const p1 = await recordPayment(
      db,
      {userId: ids.financeUser, role: 'finance', enforceAppRole: 'nastaran_app'},
      {
        invoiceId,
        amountPaid: 30_000_000,
        paymentMethod: 'card_to_card',
        trackingCode: 'TRK-990011',
      },
    );
    expect(p1.invoiceStatus).toBe('partial');

    await expect(
      recordPayment(
        db,
        {userId: ids.financeUser, role: 'finance', enforceAppRole: 'nastaran_app'},
        {
          invoiceId,
          amountPaid: 26_000_000,
          paymentMethod: 'pos',
          trackingCode: 'TRK-OVERPAY',
        },
      ),
    ).rejects.toMatchObject({code: 'PAYMENT_EXCEEDS_BALANCE', statusCode: 400});

    const p2 = await recordPayment(
      db,
      {userId: ids.financeUser, role: 'finance', enforceAppRole: 'nastaran_app'},
      {
        invoiceId,
        amountPaid: 25_000_000,
        paymentMethod: 'bank_transfer',
        trackingCode: 'TRK-990012',
      },
    );
    expect(p2.invoiceStatus).toBe('paid');

    // Allowed parent sees linked child's invoice; restricted parent, counselor, and student get denied + 0 RLS rows
    const parentInvoices = await listStudentInvoices(
      db,
      {userId: ids.parentAllowedUser, role: 'parent', enforceAppRole: 'nastaran_app'},
      studentId,
    );
    expect(parentInvoices).toHaveLength(1);
    expect(parentInvoices[0].status).toBe('paid');

    await expect(
      listStudentInvoices(
        db,
        {userId: ids.parentRestrictedUser, role: 'parent', enforceAppRole: 'nastaran_app'},
        otherStudentId,
      ),
    ).rejects.toMatchObject({code: 'GUARDIAN_FINANCE_RESTRICTED', statusCode: 403});

    const counselorDirectInvoiceRead = await withActorTransaction(
      db,
      {userId: ids.counselorAUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
      async (tx) => tx.query('SELECT id FROM invoices'),
    );
    expect(counselorDirectInvoiceRead.rows).toHaveLength(0);

    // Immutable financial & audit log delete triggers
    await expect(
      db.query('DELETE FROM payments WHERE invoice_id = $1', [invoiceId]),
    ).rejects.toThrow(/cannot be deleted/i);

    await expect(
      db.query('DELETE FROM audit_logs'),
    ).rejects.toThrow(/strictly append-only/i);
  });

  it('scopes notifications strictly to recipient user and records audit trail', async () => {
    const notif = await createNotification(
      db,
      {userId: ids.counselorAUser, role: 'counselor', enforceAppRole: 'nastaran_app'},
      {
        recipientUserId: ids.studentUser,
        category: 'study_plan',
        titleKey: 'notifications.studyPlanPublished',
        messagePayload: {week: 1},
        actionUrl: '/student/plans',
      },
    );
    notificationId = notif.id;

    // Another user cannot mark student notification as read
    await expect(
      markNotificationRead(
        db,
        {userId: ids.otherStudentUser, role: 'student', enforceAppRole: 'nastaran_app'},
        notificationId,
      ),
    ).rejects.toMatchObject({code: 'NOTIFICATION_NOT_FOUND', statusCode: 404});

    const marked = await markNotificationRead(
      db,
      {userId: ids.studentUser, role: 'student', enforceAppRole: 'nastaran_app'},
      notificationId,
    );
    expect(marked.is_read).toBe(true);

    // Non-admin cannot read audit_logs under RLS
    const studentAuditRead = await withActorTransaction(
      db,
      {userId: ids.studentUser, role: 'student', enforceAppRole: 'nastaran_app'},
      async (tx) => tx.query('SELECT id FROM audit_logs'),
    );
    expect(studentAuditRead.rows).toHaveLength(0);

    // Admin sees full domain audit trail
    const adminAuditRead = await withActorTransaction(
      db,
      {userId: ids.adminUser, role: 'admin', enforceAppRole: 'nastaran_app'},
      async (tx) => tx.query<{action: string}>('SELECT action FROM audit_logs ORDER BY created_at ASC'),
    );
    const actions = adminAuditRead.rows.map((r) => r.action);
    expect(actions).toContain('student.created');
    expect(actions).toContain('counselor.assigned');
    expect(actions).toContain('study_plan.created');
    expect(actions).toContain('study_log.submitted');
    expect(actions).toContain('exam_score.recorded');
    expect(actions).toContain('interaction.logged');
    expect(actions).toContain('invoice.created');
    expect(actions).toContain('payment.recorded');
  });
});
