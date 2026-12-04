import {z} from 'zod';

const uuidSchema = z.string().uuid();
export function isValidIsoCalendarDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return false;
  }
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export const strictIsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date')
  .refine(isValidIsoCalendarDate, 'Invalid calendar date');

const isoDateSchema = strictIsoDateSchema;
const isoDateTimeSchema = z.string().datetime({offset: true});

export const upsertProfileSchema = z
  .object({
    userId: uuidSchema,
    nationalId: z
      .string()
      .regex(/^[0-9]{10}$/)
      .nullable()
      .optional(),
    avatarPath: z.string().trim().min(1).max(500).nullable().optional(),
    specialtyTrack: z
      .enum(['math_physics', 'experimental_science', 'humanities', 'general'])
      .nullable()
      .optional(),
    maxCapacity: z.number().int().positive().max(500).nullable().optional(),
    bio: z.string().trim().max(2000).nullable().optional(),
    preferredCurrency: z.enum(['IRR', 'IRT']).default('IRT'),
  })
  .strict();

export const createStudentSchema = z
  .object({
    userId: uuidSchema,
    studentCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{3,24}$/),
    academicYearId: uuidSchema,
    gradeLevelId: uuidSchema,
    schoolName: z.string().trim().max(150).nullable().optional(),
    targetMajor: z.string().trim().max(120).nullable().optional(),
    enrollmentStatus: z
      .enum(['active', 'paused', 'graduated', 'withdrawn'])
      .default('active'),
    dailyStudyGoalMinutes: z.number().int().min(0).max(960).default(360),
    enrollmentDate: isoDateSchema.optional(),
    guardianLink: z
      .object({
        guardianUserId: uuidSchema,
        relationshipType: z.enum(['father', 'mother', 'legal_guardian']),
        isPrimaryContact: z.boolean().default(true),
        canViewFinance: z.boolean().default(true),
        occupation: z.string().trim().max(120).nullable().optional(),
        emergencyPhone: z
          .string()
          .trim()
          .regex(/^(\+98|0)?9[0-9]{9}$/)
          .nullable()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const assignCounselorSchema = z
  .object({
    studentId: uuidSchema,
    counselorUserId: uuidSchema,
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const studyPlanItemInputSchema = z
  .object({
    subjectId: uuidSchema,
    scheduledDate: isoDateSchema,
    topic: z.string().trim().min(1).max(200),
    plannedMinutes: z.number().int().min(1).max(720),
    plannedTestCount: z.number().int().min(0).max(2000).default(0),
    priority: z.enum(['low', 'normal', 'high']).default('normal'),
    sortOrder: z.number().int().min(0).max(1000).default(0),
  })
  .strict();

export const createStudyPlanSchema = z
  .object({
    studentId: uuidSchema,
    title: z.string().trim().min(2).max(140),
    weekStartDate: isoDateSchema,
    weekEndDate: isoDateSchema,
    status: z.enum(['draft', 'published', 'archived']).default('published'),
    counselorNotes: z.string().trim().max(2000).nullable().optional(),
    items: z.array(studyPlanItemInputSchema).min(1).max(100),
  })
  .strict()
  .refine((val) => val.weekEndDate >= val.weekStartDate, {
    message: 'weekEndDate must be on or after weekStartDate',
    path: ['weekEndDate'],
  });

export const submitStudyLogSchema = z
  .object({
    studentId: uuidSchema,
    studyPlanItemId: uuidSchema.nullable().optional(),
    subjectId: uuidSchema,
    studyDate: isoDateSchema,
    actualMinutes: z.number().int().min(0).max(960),
    completedTestCount: z.number().int().min(0).max(2000).default(0),
    completionPercentage: z.number().int().min(0).max(100),
    qualityScore: z.number().int().min(1).max(5),
    studentNote: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const recordExamScoreSchema = z
  .object({
    examId: uuidSchema,
    studentId: uuidSchema,
    subjectId: uuidSchema.nullable().optional(),
    correctCount: z.number().int().min(0).max(1000).default(0),
    wrongCount: z.number().int().min(0).max(1000).default(0),
    blankCount: z.number().int().min(0).max(1000).default(0),
    percentage: z.number().min(-33.33).max(100),
    tScore: z.number().int().min(0).max(20000).nullable().optional(),
    cohortRank: z.number().int().positive().nullable().optional(),
    nationalRank: z.number().int().positive().nullable().optional(),
    isWeakSubject: z.boolean().default(false),
    counselorAnalysis: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const logInteractionSchema = z
  .object({
    studentId: uuidSchema,
    guardianId: uuidSchema.nullable().optional(),
    channel: z.enum([
      'phone_call',
      'in_person',
      'online_video',
      'parent_meeting',
    ]),
    occurredAt: isoDateTimeSchema,
    durationMinutes: z.number().int().min(0).max(360),
    summary: z.string().trim().min(2).max(4000),
    privateNotes: z.string().trim().max(4000).nullable().optional(),
    followUpDate: isoDateSchema.nullable().optional(),
    reminderAt: isoDateTimeSchema.nullable().optional(),
    followUpStatus: z
      .enum(['none', 'pending', 'completed', 'cancelled'])
      .default('none'),
  })
  .strict();

export const createContractSchema = z
  .object({
    contractNumber: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{3,32}$/),
    studentId: uuidSchema,
    academicYearId: uuidSchema,
    totalAmount: z.number().int().positive(),
    discountAmount: z.number().int().min(0).default(0),
    signedDate: isoDateSchema,
  })
  .strict()
  .refine((val) => val.discountAmount <= val.totalAmount, {
    message: 'discountAmount cannot exceed totalAmount',
    path: ['discountAmount'],
  });

export const createInvoiceSchema = z
  .object({
    invoiceNumber: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{3,32}$/),
    contractId: uuidSchema.nullable().optional(),
    studentId: uuidSchema,
    totalDue: z.number().int().positive(),
    issuedDate: isoDateSchema,
    dueDate: isoDateSchema,
  })
  .strict()
  .refine((val) => val.dueDate >= val.issuedDate, {
    message: 'dueDate must be on or after issuedDate',
    path: ['dueDate'],
  });

export const recordPaymentSchema = z
  .object({
    invoiceId: uuidSchema,
    amountPaid: z.number().int().positive(),
    paymentMethod: z.enum([
      'card_to_card',
      'pos',
      'bank_transfer',
      'gateway',
      'cash',
    ]),
    trackingCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{3,64}$/),
    paidAt: isoDateTimeSchema.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const createNotificationSchema = z
  .object({
    recipientUserId: uuidSchema,
    category: z.enum([
      'follow_up',
      'study_plan',
      'payment_due',
      'announcement',
      'exam',
    ]),
    titleKey: z.string().trim().min(2).max(120),
    messagePayload: z.record(z.string(), z.unknown()).default({}),
    actionUrl: z
      .string()
      .trim()
      .regex(/^\/[a-zA-Z0-9/_-]*$/)
      .max(255)
      .nullable()
      .optional(),
  })
  .strict();
