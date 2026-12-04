import crypto from 'node:crypto';
import {z} from 'zod';
import type {AuthStore} from '../../db/authStore.ts';
import {
  withActorTransaction,
  type PgDatabaseHandle,
  type PgSessionClient,
} from '../../db/pgClient.ts';
import {redactMetadata} from '../../utils/crypto.ts';
import {syncAuthUsersToPg} from '../admin/adminService.ts';
import {DomainServiceError, type ServiceActor} from '../core/coreDataService.ts';
import {
  createContractSchema,
  createInvoiceSchema,
  recordPaymentSchema,
  strictIsoDateSchema as isoDateSchema,
} from '../core/validationSchemas.ts';

const uuidSchema = z.string().uuid();

const createInstallmentsSchema = z
  .object({
    installmentCount: z.number().int().min(1).max(24),
    firstDueDate: isoDateSchema,
    intervalDays: z.number().int().min(1).max(180).default(30),
    totalToSchedule: z.number().int().positive().optional(),
    invoicePrefix: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{2,20}$/)
      .optional(),
  })
  .strict();

const reversePaymentSchema = z
  .object({
    reason: z.string().trim().min(2).max(500),
  })
  .strict();

const voidInvoiceSchema = z
  .object({
    reason: z.string().trim().min(2).max(500).optional(),
  })
  .strict();

function parseOrThrow<T>(
  parser: {
    safeParse: (
      input: unknown,
    ) => {success: true; data: T} | {success: false; error: {issues: {message: string}[]}};
  },
  input: unknown,
): T {
  const parsed = parser.safeParse(input);
  if (!parsed.success) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid input',
      400,
    );
  }
  return parsed.data;
}

function addIsoDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function assertFinancePermission(
  actor: ServiceActor,
  mode: 'read' | 'write',
): void {
  if (actor.role === 'admin' || actor.role === 'finance') {
    return;
  }
  if (mode === 'read' && actor.role === 'parent') {
    return;
  }
  throw new DomainServiceError(
    mode === 'write' ? 'FORBIDDEN_FINANCE_WRITE' : 'FORBIDDEN_FINANCE_READ',
    'Financial isolation policy permits only admin or finance roles',
    403,
  );
}

async function emitFinanceAudit(
  tx: PgSessionClient,
  actor: ServiceActor,
  action: string,
  targetEntity: string,
  targetRecordId: string | null,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const correlationId = actor.correlationId ?? crypto.randomUUID();
  const safeMetadata = JSON.stringify(redactMetadata(metadata));

  await tx.query(
    `INSERT INTO audit_logs (
      actor_user_id, action, target_entity, target_record_id, correlation_id, ip_address, metadata
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      actor.userId,
      action,
      targetEntity,
      targetRecordId,
      correlationId,
      actor.ipAddress ?? null,
      safeMetadata,
    ],
  );
}

async function notifyLinkedGuardiansPayment(
  tx: PgSessionClient,
  studentId: string,
  titleKey: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const guardians = await tx.query<{user_id: string}>(
    `SELECT g.user_id
     FROM student_guardians sg
     INNER JOIN guardians g ON g.id = sg.guardian_id
     WHERE sg.student_id = $1 AND sg.can_view_finance = TRUE AND g.deleted_at IS NULL`,
    [studentId],
  );

  for (const row of guardians.rows) {
    await tx.query(
      `INSERT INTO notifications (
        id, recipient_user_id, category, title_key, message_payload, action_url
      ) VALUES ($1, $2, 'payment_due', $3, $4::jsonb, '/finance')`,
      [crypto.randomUUID(), row.user_id, titleKey, JSON.stringify(payload)],
    );
  }
}

async function resolveFinanceStudentIds(
  tx: PgSessionClient,
  actor: ServiceActor,
  requestedStudentId?: string,
): Promise<string[]> {
  if (requestedStudentId) {
    parseOrThrow(uuidSchema, requestedStudentId);
  }

  if (actor.role === 'parent') {
    if (requestedStudentId) {
      const check = await tx.query<{can_view_finance: boolean}>(
        `SELECT sg.can_view_finance
         FROM student_guardians sg
         INNER JOIN guardians g ON g.id = sg.guardian_id
         WHERE sg.student_id = $1 AND g.user_id = $2 AND g.deleted_at IS NULL
         LIMIT 1`,
        [requestedStudentId, actor.userId],
      );
      if (check.rows.length === 0) {
        throw new DomainServiceError(
          'GUARDIAN_LINK_REQUIRED',
          'Guardian is not linked to this student',
          403,
        );
      }
      if (!check.rows[0].can_view_finance) {
        throw new DomainServiceError(
          'GUARDIAN_FINANCE_RESTRICTED',
          'Financial visibility is disabled for this guardian link',
          403,
        );
      }
      return [requestedStudentId];
    }

    const res = await tx.query<{student_id: string}>(
      `SELECT sg.student_id
       FROM student_guardians sg
       INNER JOIN guardians g ON g.id = sg.guardian_id
       INNER JOIN students s ON s.id = sg.student_id
       WHERE g.user_id = $1 AND g.deleted_at IS NULL
         AND sg.can_view_finance = TRUE AND s.deleted_at IS NULL
       ORDER BY s.student_code ASC`,
      [actor.userId],
    );
    if (res.rows.length === 0) {
      throw new DomainServiceError(
        'FORBIDDEN_FINANCE_READ',
        'No finance-permitted students linked to this guardian account',
        403,
      );
    }
    return res.rows.map((r) => r.student_id);
  }

  if (requestedStudentId) {
    const check = await tx.query<{id: string}>(
      'SELECT id FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
      [requestedStudentId],
    );
    if (check.rows.length === 0) {
      throw new DomainServiceError('STUDENT_NOT_FOUND', 'Student not found', 404);
    }
    return [requestedStudentId];
  }

  const res = await tx.query<{id: string}>(
    'SELECT id FROM students WHERE deleted_at IS NULL ORDER BY student_code ASC',
  );
  return res.rows.map((r) => r.id);
}

export async function getFinanceOverview(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  filters: {studentId?: string; status?: string} = {},
) {
  assertFinancePermission(actor, 'read');
  if (
    filters.status &&
    !['unpaid', 'partial', 'paid', 'overdue', 'void'].includes(filters.status)
  ) {
    throw new DomainServiceError(
      'VALIDATION_ERROR',
      'Invalid invoice status filter',
      400,
    );
  }

  await syncAuthUsersToPg(authStore, pgDb);
  const authUsers = authStore.listUsersForPgSync();
  const userById = new Map(authUsers.map((u) => [u.id, u]));

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const studentIds = await resolveFinanceStudentIds(
        tx,
        actor,
        filters.studentId,
      );

      const yearsRes = await tx.query<{
        id: string;
        code: string;
        is_active: boolean;
      }>('SELECT id, code, is_active FROM academic_years ORDER BY start_date DESC');

      const studentsRes =
        studentIds.length === 0
          ? {rows: []}
          : await tx.query<{
              id: string;
              user_id: string;
              student_code: string;
              academic_year_id: string;
              grade_level_code: string;
            }>(
              `SELECT s.id, s.user_id, s.student_code, s.academic_year_id, gl.code AS grade_level_code
               FROM students s
               INNER JOIN grade_levels gl ON gl.id = s.grade_level_id
               WHERE s.id = ANY($1::uuid[]) AND s.deleted_at IS NULL
               ORDER BY s.student_code ASC`,
              [studentIds],
            );

      const students = studentsRes.rows.map((s) => {
        const u = userById.get(s.user_id);
        return {
          id: s.id,
          userId: s.user_id,
          studentCode: s.student_code,
          firstName: u?.firstName ?? s.student_code,
          lastName: u?.lastName ?? '',
          academicYearId: s.academic_year_id,
          gradeLevelCode: s.grade_level_code,
        };
      });

      if (studentIds.length === 0) {
        return {
          students,
          academicYears: yearsRes.rows.map((y) => ({
            id: y.id,
            code: y.code,
            isActive: y.is_active,
          })),
          contracts: [],
          invoices: [],
          payments: [],
          studentBalances: [],
          summary: {
            totalContractedNet: 0,
            totalInvoiced: 0,
            totalCollected: 0,
            totalOutstanding: 0,
            overdueAmount: 0,
            overdueInvoicesCount: 0,
            collectionRatePercentage: 0,
          },
          canWrite: actor.role === 'admin' || actor.role === 'finance',
        };
      }

      const contractsRes = await tx.query<{
        id: string;
        contract_number: string;
        student_id: string;
        student_user_id: string;
        student_code: string;
        academic_year_id: string;
        academic_year_code: string;
        total_amount: string;
        discount_amount: string;
        signed_date: string;
        status: string;
        invoiced_total: string;
        paid_total: string;
        installments_count: string;
      }>(
        `SELECT
           tc.id,
           tc.contract_number,
           tc.student_id,
           s.user_id AS student_user_id,
           s.student_code,
           tc.academic_year_id,
           ay.code AS academic_year_code,
           tc.total_amount::text,
           tc.discount_amount::text,
           tc.signed_date::text,
           tc.status,
           COALESCE(SUM(CASE WHEN inv.status <> 'void' THEN inv.total_due ELSE 0 END), 0)::text AS invoiced_total,
           COALESCE(SUM(CASE WHEN pay.status = 'confirmed' THEN pay.amount_paid ELSE 0 END), 0)::text AS paid_total,
           COUNT(DISTINCT CASE WHEN inv.status <> 'void' THEN inv.id END)::text AS installments_count
         FROM tuition_contracts tc
         INNER JOIN students s ON s.id = tc.student_id
         INNER JOIN academic_years ay ON ay.id = tc.academic_year_id
         LEFT JOIN invoices inv ON inv.contract_id = tc.id
         LEFT JOIN payments pay ON pay.invoice_id = inv.id
         WHERE tc.student_id = ANY($1::uuid[])
         GROUP BY tc.id, s.user_id, s.student_code, ay.code
         ORDER BY tc.signed_date DESC, tc.created_at DESC`,
        [studentIds],
      );

      const contracts = contractsRes.rows.map((c) => {
        const u = userById.get(c.student_user_id);
        const totalAmount = Number(c.total_amount);
        const discountAmount = Number(c.discount_amount);
        const netAmount = totalAmount - discountAmount;
        const invoicedTotal = Number(c.invoiced_total);
        const paidTotal = Number(c.paid_total);

        return {
          id: c.id,
          contractNumber: c.contract_number,
          studentId: c.student_id,
          studentCode: c.student_code,
          studentName: u ? `${u.firstName} ${u.lastName}` : c.student_code,
          academicYearId: c.academic_year_id,
          academicYearCode: c.academic_year_code,
          totalAmount,
          discountAmount,
          netAmount,
          invoicedTotal,
          unscheduledAmount: Math.max(0, netAmount - invoicedTotal),
          paidTotal,
          remainingBalance: Math.max(0, netAmount - paidTotal),
          installmentsCount: Number(c.installments_count),
          signedDate: c.signed_date,
          status: c.status as 'active' | 'completed' | 'cancelled',
        };
      });

      const invoicesRes = await tx.query<{
        id: string;
        invoice_number: string;
        contract_id: string | null;
        contract_number: string | null;
        student_id: string;
        student_user_id: string;
        student_code: string;
        total_due: string;
        issued_date: string;
        due_date: string;
        status: string;
        paid_amount: string;
        payments_count: string;
      }>(
        `SELECT
           i.id,
           i.invoice_number,
           i.contract_id,
           tc.contract_number,
           i.student_id,
           s.user_id AS student_user_id,
           s.student_code,
           i.total_due::text,
           i.issued_date::text,
           i.due_date::text,
           i.status,
           COALESCE(SUM(CASE WHEN p.status = 'confirmed' THEN p.amount_paid ELSE 0 END), 0)::text AS paid_amount,
           COUNT(p.id)::text AS payments_count
         FROM invoices i
         INNER JOIN students s ON s.id = i.student_id
         LEFT JOIN tuition_contracts tc ON tc.id = i.contract_id
         LEFT JOIN payments p ON p.invoice_id = i.id
         WHERE i.student_id = ANY($1::uuid[])
         GROUP BY i.id, tc.contract_number, s.user_id, s.student_code
         ORDER BY i.due_date ASC, i.created_at DESC`,
        [studentIds],
      );

      const todayIso = new Date().toISOString().slice(0, 10);

      const allInvoices = invoicesRes.rows.map((r) => {
        const u = userById.get(r.student_user_id);
        const totalDue = Number(r.total_due);
        const paidAmount = Number(r.paid_amount);
        const remainingBalance =
          r.status === 'void' ? 0 : Math.max(0, totalDue - paidAmount);
        const isOverdue =
          (r.status === 'unpaid' || r.status === 'partial' || r.status === 'overdue') &&
          r.due_date < todayIso &&
          remainingBalance > 0;
        const effectiveStatus = isOverdue
          ? ('overdue' as const)
          : (r.status as 'unpaid' | 'partial' | 'paid' | 'overdue' | 'void');

        return {
          id: r.id,
          invoiceNumber: r.invoice_number,
          contractId: r.contract_id,
          contractNumber: r.contract_number,
          studentId: r.student_id,
          studentCode: r.student_code,
          studentName: u ? `${u.firstName} ${u.lastName}` : r.student_code,
          totalDue,
          paidAmount,
          remainingBalance,
          issuedDate: r.issued_date,
          dueDate: r.due_date,
          status: r.status as 'unpaid' | 'partial' | 'paid' | 'overdue' | 'void',
          effectiveStatus,
          isOverdue,
          paymentsCount: Number(r.payments_count),
        };
      });

      const filteredInvoices = filters.status
        ? allInvoices.filter((inv) => inv.effectiveStatus === filters.status)
        : allInvoices;

      const paymentsRes = await tx.query<{
        id: string;
        invoice_id: string;
        invoice_number: string;
        student_id: string;
        student_user_id: string;
        student_code: string;
        amount_paid: string;
        payment_method: string;
        tracking_code: string;
        status: string;
        paid_at: string;
        recorded_by_user_id: string;
        notes: string | null;
      }>(
        `SELECT
           p.id,
           p.invoice_id,
           i.invoice_number,
           i.student_id,
           s.user_id AS student_user_id,
           s.student_code,
           p.amount_paid::text,
           p.payment_method,
           p.tracking_code,
           p.status,
           p.paid_at::text,
           p.recorded_by_user_id,
           p.notes
         FROM payments p
         INNER JOIN invoices i ON i.id = p.invoice_id
         INNER JOIN students s ON s.id = i.student_id
         WHERE i.student_id = ANY($1::uuid[])
         ORDER BY p.paid_at DESC, p.created_at DESC`,
        [studentIds],
      );

      const payments = paymentsRes.rows.map((p) => {
        const sUser = userById.get(p.student_user_id);
        const recUser = userById.get(p.recorded_by_user_id);
        return {
          id: p.id,
          invoiceId: p.invoice_id,
          invoiceNumber: p.invoice_number,
          studentId: p.student_id,
          studentCode: p.student_code,
          studentName: sUser
            ? `${sUser.firstName} ${sUser.lastName}`
            : p.student_code,
          amountPaid: Number(p.amount_paid),
          paymentMethod: p.payment_method as
            | 'card_to_card'
            | 'pos'
            | 'bank_transfer'
            | 'gateway'
            | 'cash',
          trackingCode: p.tracking_code,
          status: p.status as 'confirmed' | 'reversed',
          paidAt: p.paid_at,
          recordedByName: recUser
            ? `${recUser.firstName} ${recUser.lastName}`
            : '',
          notes: p.notes,
        };
      });

      const activeInvoices = allInvoices.filter((i) => i.status !== 'void');
      const totalContractedNet = contracts
        .filter((c) => c.status !== 'cancelled')
        .reduce((sum, c) => sum + c.netAmount, 0);
      const totalInvoiced = activeInvoices.reduce((sum, i) => sum + i.totalDue, 0);
      const totalCollected = activeInvoices.reduce((sum, i) => sum + i.paidAmount, 0);
      const totalOutstanding = activeInvoices.reduce(
        (sum, i) => sum + i.remainingBalance,
        0,
      );
      const overdueInvoices = activeInvoices.filter((i) => i.isOverdue);
      const overdueAmount = overdueInvoices.reduce(
        (sum, i) => sum + i.remainingBalance,
        0,
      );
      const collectionRatePercentage =
        totalInvoiced > 0
          ? Math.round((totalCollected / totalInvoiced) * 100)
          : 0;

      const studentBalances = students.map((st) => {
        const stuInvoices = activeInvoices.filter((i) => i.studentId === st.id);
        const stuTotalDue = stuInvoices.reduce((sum, i) => sum + i.totalDue, 0);
        const stuPaid = stuInvoices.reduce((sum, i) => sum + i.paidAmount, 0);
        const stuOutstanding = stuInvoices.reduce(
          (sum, i) => sum + i.remainingBalance,
          0,
        );
        const stuOverdue = stuInvoices
          .filter((i) => i.isOverdue)
          .reduce((sum, i) => sum + i.remainingBalance, 0);
        return {
          studentId: st.id,
          studentCode: st.studentCode,
          studentName: `${st.firstName} ${st.lastName}`,
          totalInvoiced: stuTotalDue,
          totalPaid: stuPaid,
          outstandingBalance: stuOutstanding,
          overdueAmount: stuOverdue,
          invoicesCount: stuInvoices.length,
        };
      });

      return {
        students,
        academicYears: yearsRes.rows.map((y) => ({
          id: y.id,
          code: y.code,
          isActive: y.is_active,
        })),
        contracts,
        invoices: filteredInvoices,
        payments,
        studentBalances,
        summary: {
          totalContractedNet,
          totalInvoiced,
          totalCollected,
          totalOutstanding,
          overdueAmount,
          overdueInvoicesCount: overdueInvoices.length,
          collectionRatePercentage,
        },
        canWrite: actor.role === 'admin' || actor.role === 'finance',
      };
    },
  );
}

export async function getFinanceAuditHistory(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
) {
  if (actor.role !== 'admin' && actor.role !== 'finance') {
    throw new DomainServiceError(
      'FORBIDDEN_FINANCE_AUDIT',
      'Only admin or finance roles may inspect financial audit history',
      403,
    );
  }

  await syncAuthUsersToPg(authStore, pgDb);
  const nameByUserId = new Map(
    authStore
      .listUsersForPgSync()
      .map((u) => [u.id, `${u.firstName} ${u.lastName}`]),
  );

  // Scoped strictly to financial entities for authorized admin/finance actors
  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: 'admin',
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const res = await tx.query<{
        id: string;
        actor_user_id: string | null;
        action: string;
        target_entity: string;
        target_record_id: string | null;
        correlation_id: string;
        metadata: Record<string, unknown>;
        created_at: string;
      }>(
        `SELECT id, actor_user_id, action, target_entity, target_record_id, correlation_id, metadata, created_at::text
         FROM audit_logs
         WHERE target_entity IN ('tuition_contracts', 'invoices', 'payments')
         ORDER BY created_at DESC
         LIMIT 60`,
      );

      return res.rows.map((r) => ({
        id: r.id,
        actorUserId: r.actor_user_id,
        actorName: r.actor_user_id
          ? (nameByUserId.get(r.actor_user_id) ?? null)
          : null,
        action: r.action,
        targetEntity: r.target_entity,
        targetRecordId: r.target_record_id,
        correlationId: r.correlation_id,
        metadata: r.metadata ?? {},
        createdAt: r.created_at,
      }));
    },
  );
}

export async function createTuitionContractWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  rawInput: unknown,
) {
  assertFinancePermission(actor, 'write');
  const input = parseOrThrow(createContractSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const studentCheck = await tx.query<{id: string}>(
        'SELECT id FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
        [input.studentId],
      );
      if (studentCheck.rows.length === 0) {
        throw new DomainServiceError('STUDENT_NOT_FOUND', 'Student not found', 404);
      }

      const dupCheck = await tx.query<{id: string}>(
        'SELECT id FROM tuition_contracts WHERE LOWER(contract_number) = LOWER($1) LIMIT 1',
        [input.contractNumber],
      );
      if (dupCheck.rows.length > 0) {
        throw new DomainServiceError(
          'DUPLICATE_CONTRACT_NUMBER',
          'Contract number already exists',
          409,
        );
      }

      const res = await tx.query<{
        id: string;
        contract_number: string;
        total_amount: string;
        discount_amount: string;
      }>(
        `INSERT INTO tuition_contracts (
          contract_number, student_id, academic_year_id,
          total_amount, discount_amount, currency_code, signed_date, created_by_user_id
        ) VALUES ($1, $2, $3, $4, $5, 'IRR', $6::date, $7)
        RETURNING id, contract_number, total_amount::text, discount_amount::text`,
        [
          input.contractNumber,
          input.studentId,
          input.academicYearId,
          input.totalAmount,
          input.discountAmount,
          input.signedDate,
          actor.userId,
        ],
      );

      await emitFinanceAudit(
        tx,
        actor,
        'contract.created',
        'tuition_contracts',
        res.rows[0].id,
        {
          studentId: input.studentId,
          contractNumber: input.contractNumber,
          totalAmount: input.totalAmount,
          discountAmount: input.discountAmount,
        },
      );

      return {
        id: res.rows[0].id,
        contractNumber: res.rows[0].contract_number,
        totalAmount: Number(res.rows[0].total_amount),
        discountAmount: Number(res.rows[0].discount_amount),
      };
    },
  );
}

export async function createInvoiceWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  rawInput: unknown,
) {
  assertFinancePermission(actor, 'write');
  const input = parseOrThrow(createInvoiceSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const studentCheck = await tx.query<{id: string}>(
        'SELECT id FROM students WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
        [input.studentId],
      );
      if (studentCheck.rows.length === 0) {
        throw new DomainServiceError('STUDENT_NOT_FOUND', 'Student not found', 404);
      }

      const dupInv = await tx.query<{id: string}>(
        'SELECT id FROM invoices WHERE LOWER(invoice_number) = LOWER($1) LIMIT 1',
        [input.invoiceNumber],
      );
      if (dupInv.rows.length > 0) {
        throw new DomainServiceError(
          'DUPLICATE_INVOICE_NUMBER',
          'Invoice number already exists',
          409,
        );
      }

      if (input.contractId) {
        const contractRes = await tx.query<{
          id: string;
          student_id: string;
          total_amount: string;
          discount_amount: string;
          status: string;
        }>(
          'SELECT id, student_id, total_amount::text, discount_amount::text, status FROM tuition_contracts WHERE id = $1 FOR UPDATE',
          [input.contractId],
        );
        if (contractRes.rows.length === 0) {
          throw new DomainServiceError('CONTRACT_NOT_FOUND', 'Contract not found', 404);
        }
        const contract = contractRes.rows[0];
        if (contract.student_id !== input.studentId) {
          throw new DomainServiceError(
            'VALIDATION_ERROR',
            'Contract does not belong to selected student',
            400,
          );
        }
        if (contract.status === 'cancelled') {
          throw new DomainServiceError(
            'CONTRACT_CANCELLED',
            'Cannot issue invoice against a cancelled contract',
            409,
          );
        }

        const existingSumRes = await tx.query<{total_scheduled: string}>(
          `SELECT COALESCE(SUM(total_due), 0)::text AS total_scheduled
           FROM invoices WHERE contract_id = $1 AND status <> 'void'`,
          [input.contractId],
        );
        const netContract =
          BigInt(contract.total_amount) - BigInt(contract.discount_amount);
        const scheduled = BigInt(existingSumRes.rows[0].total_scheduled);
        if (scheduled + BigInt(input.totalDue) > netContract) {
          throw new DomainServiceError(
            'CONTRACT_LIMIT_EXCEEDED',
            'Invoice amount exceeds remaining unscheduled contract balance',
            400,
          );
        }
      }

      const res = await tx.query<{
        id: string;
        invoice_number: string;
        student_id: string;
        total_due: string;
        status: string;
      }>(
        `INSERT INTO invoices (
          invoice_number, contract_id, student_id, total_due, currency_code,
          issued_date, due_date, status, created_by_user_id
        ) VALUES ($1, $2, $3, $4, 'IRR', $5::date, $6::date, 'unpaid', $7)
        RETURNING id, invoice_number, student_id, total_due::text, status`,
        [
          input.invoiceNumber,
          input.contractId ?? null,
          input.studentId,
          input.totalDue,
          input.issuedDate,
          input.dueDate,
          actor.userId,
        ],
      );

      await emitFinanceAudit(
        tx,
        actor,
        'invoice.created',
        'invoices',
        res.rows[0].id,
        {
          studentId: input.studentId,
          invoiceNumber: input.invoiceNumber,
          totalDue: input.totalDue,
        },
      );

      await notifyLinkedGuardiansPayment(
        tx,
        input.studentId,
        'operations.notifications.invoiceIssued',
        {invoiceNumber: input.invoiceNumber, dueDate: input.dueDate},
      );

      return {
        id: res.rows[0].id,
        invoiceNumber: res.rows[0].invoice_number,
        studentId: res.rows[0].student_id,
        totalDue: Number(res.rows[0].total_due),
        status: res.rows[0].status,
      };
    },
  );
}

export async function createInstallmentsScheduleWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  contractId: string,
  rawInput: unknown,
) {
  assertFinancePermission(actor, 'write');
  parseOrThrow(uuidSchema, contractId);
  const input = parseOrThrow(createInstallmentsSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const contractRes = await tx.query<{
        id: string;
        contract_number: string;
        student_id: string;
        total_amount: string;
        discount_amount: string;
        status: string;
      }>(
        `SELECT id, contract_number, student_id, total_amount::text, discount_amount::text, status
         FROM tuition_contracts WHERE id = $1 FOR UPDATE`,
        [contractId],
      );

      if (contractRes.rows.length === 0) {
        throw new DomainServiceError('CONTRACT_NOT_FOUND', 'Contract not found', 404);
      }

      const contract = contractRes.rows[0];
      if (contract.status === 'cancelled') {
        throw new DomainServiceError(
          'CONTRACT_CANCELLED',
          'Cannot schedule installments for a cancelled contract',
          409,
        );
      }

      const existingSumRes = await tx.query<{
        total_scheduled: string;
        existing_count: string;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN status <> 'void' THEN total_due ELSE 0 END), 0)::text AS total_scheduled,
           COUNT(*)::text AS existing_count
         FROM invoices
         WHERE contract_id = $1`,
        [contractId],
      );

      const netContract =
        BigInt(contract.total_amount) - BigInt(contract.discount_amount);
      const alreadyScheduled = BigInt(existingSumRes.rows[0].total_scheduled);
      const unscheduledBalance = netContract - alreadyScheduled;

      if (unscheduledBalance <= 0n) {
        throw new DomainServiceError(
          'CONTRACT_FULLY_SCHEDULED',
          'Contract net balance is already fully scheduled across invoices',
          409,
        );
      }

      const targetTotal =
        input.totalToSchedule !== undefined
          ? BigInt(input.totalToSchedule)
          : unscheduledBalance;

      if (targetTotal > unscheduledBalance) {
        throw new DomainServiceError(
          'CONTRACT_LIMIT_EXCEEDED',
          'Installment total exceeds unscheduled contract balance',
          400,
        );
      }

      const countBig = BigInt(input.installmentCount);
      if (targetTotal < countBig) {
        throw new DomainServiceError(
          'VALIDATION_ERROR',
          'Installment amount is too small to split evenly',
          400,
        );
      }

      const baseAmount = targetTotal / countBig;
      const remainder = targetTotal % countBig;
      const issuedDate = new Date().toISOString().slice(0, 10);
      const startIndex = Number(existingSumRes.rows[0].existing_count) + 1;
      const prefix =
        input.invoicePrefix ??
        `INV-${contract.contract_number.slice(0, 16)}`;

      const createdInvoices: Array<{
        id: string;
        invoiceNumber: string;
        totalDue: number;
        dueDate: string;
      }> = [];

      for (let i = 0; i < input.installmentCount; i += 1) {
        const amount = baseAmount + (i === 0 ? remainder : 0n);
        const dueDate = addIsoDays(input.firstDueDate, i * input.intervalDays);
        const effectiveIssued = issuedDate <= dueDate ? issuedDate : dueDate;
        const invoiceNumber = `${prefix}-P${startIndex + i}`;

        const invRes = await tx.query<{id: string}>(
          `INSERT INTO invoices (
            invoice_number, contract_id, student_id, total_due, currency_code,
            issued_date, due_date, status, created_by_user_id
          ) VALUES ($1, $2, $3, $4, 'IRR', $5::date, $6::date, 'unpaid', $7)
          RETURNING id`,
          [
            invoiceNumber,
            contractId,
            contract.student_id,
            Number(amount),
            effectiveIssued,
            dueDate,
            actor.userId,
          ],
        );

        createdInvoices.push({
          id: invRes.rows[0].id,
          invoiceNumber,
          totalDue: Number(amount),
          dueDate,
        });
      }

      await emitFinanceAudit(
        tx,
        actor,
        'installments.generated',
        'invoices',
        contractId,
        {
          contractNumber: contract.contract_number,
          installmentCount: input.installmentCount,
          totalScheduled: Number(targetTotal),
        },
      );

      await notifyLinkedGuardiansPayment(
        tx,
        contract.student_id,
        'operations.notifications.installmentsScheduled',
        {
          contractNumber: contract.contract_number,
          count: input.installmentCount,
        },
      );

      return {contractId, invoices: createdInvoices};
    },
  );
}

export async function voidInvoiceWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  invoiceId: string,
  rawInput: unknown,
) {
  assertFinancePermission(actor, 'write');
  parseOrThrow(uuidSchema, invoiceId);
  const input = parseOrThrow(voidInvoiceSchema, rawInput ?? {});
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const invRes = await tx.query<{
        id: string;
        invoice_number: string;
        status: string;
      }>('SELECT id, invoice_number, status FROM invoices WHERE id = $1 FOR UPDATE', [
        invoiceId,
      ]);

      if (invRes.rows.length === 0) {
        throw new DomainServiceError('INVOICE_NOT_FOUND', 'Invoice not found', 404);
      }

      if (invRes.rows[0].status === 'void') {
        throw new DomainServiceError(
          'INVOICE_ALREADY_VOID',
          'Invoice is already void',
          409,
        );
      }

      const paidCheck = await tx.query<{confirmed_count: string}>(
        `SELECT COUNT(*)::text AS confirmed_count
         FROM payments WHERE invoice_id = $1 AND status = 'confirmed'`,
        [invoiceId],
      );
      if (Number(paidCheck.rows[0].confirmed_count) > 0) {
        throw new DomainServiceError(
          'INVOICE_HAS_CONFIRMED_PAYMENTS',
          'Cannot void an invoice that has confirmed payments; reverse payments first',
          409,
        );
      }

      await tx.query(
        `UPDATE invoices SET status = 'void', updated_at = NOW() WHERE id = $1`,
        [invoiceId],
      );

      await emitFinanceAudit(tx, actor, 'invoice.voided', 'invoices', invoiceId, {
        invoiceNumber: invRes.rows[0].invoice_number,
        reason: input.reason ?? null,
      });

      return {id: invoiceId, status: 'void'};
    },
  );
}

export async function recordPaymentWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  rawInput: unknown,
) {
  assertFinancePermission(actor, 'write');
  const input = parseOrThrow(recordPaymentSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const invoiceRes = await tx.query<{
        id: string;
        invoice_number: string;
        student_id: string;
        total_due: string;
        status: string;
      }>(
        'SELECT id, invoice_number, student_id, total_due::text, status FROM invoices WHERE id = $1 FOR UPDATE',
        [input.invoiceId],
      );

      if (invoiceRes.rows.length === 0) {
        throw new DomainServiceError('INVOICE_NOT_FOUND', 'Invoice not found', 404);
      }

      const invoice = invoiceRes.rows[0];
      if (invoice.status === 'void') {
        throw new DomainServiceError(
          'INVOICE_VOID',
          'Cannot record payment against a void invoice',
          409,
        );
      }

      if (invoice.status === 'paid') {
        throw new DomainServiceError(
          'INVOICE_ALREADY_PAID',
          'Invoice is already settled in full',
          409,
        );
      }

      // Duplicate tracking code protection
      const dupTracking = await tx.query<{id: string}>(
        'SELECT id FROM payments WHERE LOWER(tracking_code) = LOWER($1) LIMIT 1',
        [input.trackingCode],
      );
      if (dupTracking.rows.length > 0) {
        throw new DomainServiceError(
          'DUPLICATE_TRACKING_CODE',
          'A payment with this tracking code has already been recorded',
          409,
        );
      }

      const paidSumRes = await tx.query<{paid_total: string}>(
        `SELECT COALESCE(SUM(amount_paid), 0)::text AS paid_total
         FROM payments
         WHERE invoice_id = $1 AND status = 'confirmed'`,
        [input.invoiceId],
      );

      const totalDue = BigInt(invoice.total_due);
      const alreadyPaid = BigInt(paidSumRes.rows[0].paid_total);
      const paymentAmount = BigInt(input.amountPaid);

      if (alreadyPaid + paymentAmount > totalDue) {
        throw new DomainServiceError(
          'PAYMENT_EXCEEDS_BALANCE',
          'Payment amount exceeds remaining invoice balance',
          400,
        );
      }

      let paymentRes: {
        rows: Array<{
          id: string;
          invoice_id: string;
          amount_paid: string;
          tracking_code: string;
          status: string;
        }>;
      };

      try {
        paymentRes = await tx.query(
          `INSERT INTO payments (
            invoice_id, amount_paid, currency_code, payment_method,
            tracking_code, status, paid_at, recorded_by_user_id, notes
          ) VALUES ($1, $2, 'IRR', $3, $4, 'confirmed', COALESCE($5::timestamptz, NOW()), $6, $7)
          RETURNING id, invoice_id, amount_paid::text, tracking_code, status`,
          [
            input.invoiceId,
            input.amountPaid,
            input.paymentMethod,
            input.trackingCode,
            input.paidAt ?? null,
            actor.userId,
            input.notes ?? null,
          ],
        );
      } catch (err: unknown) {
        const pgCode =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as {code?: unknown}).code)
            : '';
        if (pgCode === '23505') {
          throw new DomainServiceError(
            'DUPLICATE_TRACKING_CODE',
            'Duplicate tracking code rejected',
            409,
          );
        }
        throw err;
      }

      const newPaidTotal = alreadyPaid + paymentAmount;
      const nextInvoiceStatus = newPaidTotal === totalDue ? 'paid' : 'partial';

      await tx.query(
        'UPDATE invoices SET status = $1, updated_at = NOW() WHERE id = $2',
        [nextInvoiceStatus, input.invoiceId],
      );

      await emitFinanceAudit(
        tx,
        actor,
        'payment.recorded',
        'payments',
        paymentRes.rows[0].id,
        {
          invoiceId: input.invoiceId,
          invoiceNumber: invoice.invoice_number,
          studentId: invoice.student_id,
          amountPaid: input.amountPaid,
          trackingCode: input.trackingCode,
          previousStatus: invoice.status,
          nextInvoiceStatus,
        },
      );

      await notifyLinkedGuardiansPayment(
        tx,
        invoice.student_id,
        'operations.notifications.paymentConfirmed',
        {
          invoiceNumber: invoice.invoice_number,
          trackingCode: input.trackingCode,
        },
      );

      return {
        id: paymentRes.rows[0].id,
        invoiceId: paymentRes.rows[0].invoice_id,
        amountPaid: Number(paymentRes.rows[0].amount_paid),
        trackingCode: paymentRes.rows[0].tracking_code,
        status: paymentRes.rows[0].status,
        invoiceStatus: nextInvoiceStatus,
      };
    },
  );
}

export async function reversePaymentWorkflow(
  pgDb: PgDatabaseHandle,
  authStore: AuthStore,
  actor: ServiceActor,
  paymentId: string,
  rawInput: unknown,
) {
  assertFinancePermission(actor, 'write');
  parseOrThrow(uuidSchema, paymentId);
  const input = parseOrThrow(reversePaymentSchema, rawInput);
  await syncAuthUsersToPg(authStore, pgDb);

  return withActorTransaction(
    pgDb,
    {
      userId: actor.userId,
      role: actor.role,
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const paymentRes = await tx.query<{
        id: string;
        invoice_id: string;
        amount_paid: string;
        tracking_code: string;
        status: string;
      }>(
        'SELECT id, invoice_id, amount_paid::text, tracking_code, status FROM payments WHERE id = $1 FOR UPDATE',
        [paymentId],
      );

      if (paymentRes.rows.length === 0) {
        throw new DomainServiceError('PAYMENT_NOT_FOUND', 'Payment not found', 404);
      }

      const payment = paymentRes.rows[0];
      if (payment.status === 'reversed') {
        throw new DomainServiceError(
          'PAYMENT_ALREADY_REVERSED',
          'Payment has already been reversed',
          409,
        );
      }

      const invRes = await tx.query<{
        id: string;
        invoice_number: string;
        student_id: string;
        total_due: string;
      }>(
        'SELECT id, invoice_number, student_id, total_due::text FROM invoices WHERE id = $1 FOR UPDATE',
        [payment.invoice_id],
      );

      await tx.query(
        `UPDATE payments
         SET status = 'reversed',
             notes = CASE
               WHEN notes IS NULL OR notes = '' THEN $1
               ELSE notes || ' | ' || $1
             END
         WHERE id = $2`,
        [input.reason, paymentId],
      );

      const remainingPaidRes = await tx.query<{paid_total: string}>(
        `SELECT COALESCE(SUM(amount_paid), 0)::text AS paid_total
         FROM payments WHERE invoice_id = $1 AND status = 'confirmed'`,
        [payment.invoice_id],
      );

      const confirmedPaid = BigInt(remainingPaidRes.rows[0].paid_total);
      const totalDue = BigInt(invRes.rows[0].total_due);
      const nextStatus =
        confirmedPaid === 0n
          ? 'unpaid'
          : confirmedPaid >= totalDue
            ? 'paid'
            : 'partial';

      await tx.query(
        'UPDATE invoices SET status = $1, updated_at = NOW() WHERE id = $2',
        [nextStatus, payment.invoice_id],
      );

      await emitFinanceAudit(tx, actor, 'payment.reversed', 'payments', paymentId, {
        invoiceId: payment.invoice_id,
        invoiceNumber: invRes.rows[0].invoice_number,
        studentId: invRes.rows[0].student_id,
        amountPaid: Number(payment.amount_paid),
        trackingCode: payment.tracking_code,
        reason: input.reason,
        nextInvoiceStatus: nextStatus,
      });

      return {
        id: paymentId,
        status: 'reversed',
        invoiceStatus: nextStatus,
      };
    },
  );
}
