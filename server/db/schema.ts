import {
  bigint,
  boolean,
  char,
  date,
  inet,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const roles = pgTable('roles', {
  code: varchar('code', {length: 32}).primaryKey(),
  themeKey: varchar('theme_key', {length: 24}).notNull(),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const permissions = pgTable('permissions', {
  code: varchar('code', {length: 64}).primaryKey(),
  module: varchar('module', {length: 32}).notNull(),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleCode: varchar('role_code', {length: 32})
      .notNull()
      .references(() => roles.code, {onDelete: 'cascade'}),
    permissionCode: varchar('permission_code', {length: 64})
      .notNull()
      .references(() => permissions.code, {onDelete: 'cascade'}),
  },
  (table) => [primaryKey({columns: [table.roleCode, table.permissionCode]})],
);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: varchar('username', {length: 64}).notNull().unique(),
  phone: varchar('phone', {length: 20}).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  firstName: varchar('first_name', {length: 100}).notNull(),
  lastName: varchar('last_name', {length: 100}).notNull(),
  roleCode: varchar('role_code', {length: 32})
    .notNull()
    .references(() => roles.code, {onDelete: 'restrict'}),
  status: varchar('status', {length: 20}).notNull().default('active'),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: timestamp('locked_until', {withTimezone: true}),
  lastLoginAt: timestamp('last_login_at', {withTimezone: true}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', {withTimezone: true}),
});

export const userSessions = pgTable('user_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'cascade'}),
  tokenHash: char('token_hash', {length: 64}).notNull().unique(),
  ipAddress: inet('ip_address'),
  userAgent: text('user_agent'),
  expiresAt: timestamp('expires_at', {withTimezone: true}).notNull(),
  revokedAt: timestamp('revoked_at', {withTimezone: true}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'cascade'}),
  tokenHash: char('token_hash', {length: 64}).notNull().unique(),
  expiresAt: timestamp('expires_at', {withTimezone: true}).notNull(),
  usedAt: timestamp('used_at', {withTimezone: true}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  actorUserId: uuid('actor_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  action: varchar('action', {length: 64}).notNull(),
  targetEntity: varchar('target_entity', {length: 64}).notNull(),
  targetRecordId: text('target_record_id'),
  correlationId: uuid('correlation_id').notNull(),
  ipAddress: text('ip_address'),
  metadata: jsonb('metadata').notNull().default({}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, {onDelete: 'restrict'}),
  nationalId: varchar('national_id', {length: 10}).unique(),
  avatarPath: text('avatar_path'),
  specialtyTrack: varchar('specialty_track', {length: 40}),
  maxCapacity: integer('max_capacity'),
  bio: text('bio'),
  preferredCurrency: char('preferred_currency', {length: 3})
    .notNull()
    .default('IRT'),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', {withTimezone: true}),
});

export const academicYears = pgTable('academic_years', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', {length: 20}).notNull().unique(),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(),
  isActive: boolean('is_active').notNull().default(false),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const gradeLevels = pgTable('grade_levels', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', {length: 32}).notNull().unique(),
  track: varchar('track', {length: 32}).notNull(),
  sortOrder: integer('sort_order').notNull(),
});

export const subjects = pgTable('subjects', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', {length: 48}).notNull().unique(),
  track: varchar('track', {length: 32}).notNull(),
  isSpecialized: boolean('is_specialized').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
});

export const organizationSettings = pgTable('organization_settings', {
  id: uuid('id').primaryKey().defaultRandom(),
  brandName: varchar('brand_name', {length: 120}).notNull(),
  activeAcademicYearId: uuid('active_academic_year_id').references(
    () => academicYears.id,
    {onDelete: 'set null'},
  ),
  defaultCurrency: char('default_currency', {length: 3})
    .notNull()
    .default('IRR'),
  sessionTtlMinutes: integer('session_ttl_minutes').notNull().default(480),
  backupRetentionDays: integer('backup_retention_days').notNull().default(30),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
});

export const students = pgTable('students', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, {onDelete: 'restrict'}),
  studentCode: varchar('student_code', {length: 24}).notNull().unique(),
  academicYearId: uuid('academic_year_id')
    .notNull()
    .references(() => academicYears.id, {onDelete: 'restrict'}),
  gradeLevelId: uuid('grade_level_id')
    .notNull()
    .references(() => gradeLevels.id, {onDelete: 'restrict'}),
  schoolName: varchar('school_name', {length: 150}),
  targetMajor: varchar('target_major', {length: 120}),
  enrollmentStatus: varchar('enrollment_status', {length: 20})
    .notNull()
    .default('active'),
  dailyStudyGoalMinutes: integer('daily_study_goal_minutes')
    .notNull()
    .default(360),
  enrollmentDate: date('enrollment_date').notNull().defaultNow(),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', {withTimezone: true}),
});

export const guardians = pgTable('guardians', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, {onDelete: 'restrict'}),
  occupation: varchar('occupation', {length: 120}),
  emergencyPhone: varchar('emergency_phone', {length: 20}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', {withTimezone: true}),
});

export const studentGuardians = pgTable(
  'student_guardians',
  {
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, {onDelete: 'cascade'}),
    guardianId: uuid('guardian_id')
      .notNull()
      .references(() => guardians.id, {onDelete: 'cascade'}),
    relationshipType: varchar('relationship_type', {length: 24}).notNull(),
    isPrimaryContact: boolean('is_primary_contact').notNull().default(false),
    canViewFinance: boolean('can_view_finance').notNull().default(true),
    createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
  },
  (table) => [primaryKey({columns: [table.studentId, table.guardianId]})],
);

export const counselorAssignments = pgTable('counselor_assignments', {
  id: uuid('id').primaryKey().defaultRandom(),
  studentId: uuid('student_id')
    .notNull()
    .references(() => students.id, {onDelete: 'restrict'}),
  counselorUserId: uuid('counselor_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'restrict'}),
  assignedByUserId: uuid('assigned_by_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'restrict'}),
  assignedAt: timestamp('assigned_at', {withTimezone: true})
    .notNull()
    .defaultNow(),
  unassignedAt: timestamp('unassigned_at', {withTimezone: true}),
  isActive: boolean('is_active').notNull().default(true),
  notes: text('notes'),
});

export const studyPlans = pgTable('study_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  studentId: uuid('student_id')
    .notNull()
    .references(() => students.id, {onDelete: 'restrict'}),
  counselorUserId: uuid('counselor_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'restrict'}),
  title: varchar('title', {length: 140}).notNull(),
  weekStartDate: date('week_start_date').notNull(),
  weekEndDate: date('week_end_date').notNull(),
  revisionNumber: integer('revision_number').notNull().default(1),
  status: varchar('status', {length: 20}).notNull().default('published'),
  counselorNotes: text('counselor_notes'),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
});

export const studyPlanItems = pgTable('study_plan_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  studyPlanId: uuid('study_plan_id')
    .notNull()
    .references(() => studyPlans.id, {onDelete: 'cascade'}),
  subjectId: uuid('subject_id')
    .notNull()
    .references(() => subjects.id, {onDelete: 'restrict'}),
  scheduledDate: date('scheduled_date').notNull(),
  topic: varchar('topic', {length: 200}).notNull(),
  plannedMinutes: integer('planned_minutes').notNull(),
  plannedTestCount: integer('planned_test_count').notNull().default(0),
  priority: varchar('priority', {length: 16}).notNull().default('normal'),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const studyLogs = pgTable('study_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  studentId: uuid('student_id')
    .notNull()
    .references(() => students.id, {onDelete: 'restrict'}),
  studyPlanItemId: uuid('study_plan_item_id').references(
    () => studyPlanItems.id,
    {onDelete: 'set null'},
  ),
  subjectId: uuid('subject_id')
    .notNull()
    .references(() => subjects.id, {onDelete: 'restrict'}),
  studyDate: date('study_date').notNull(),
  actualMinutes: integer('actual_minutes').notNull(),
  completedTestCount: integer('completed_test_count').notNull().default(0),
  completionPercentage: smallint('completion_percentage').notNull(),
  qualityScore: smallint('quality_score').notNull(),
  studentNote: text('student_note'),
  counselorFeedback: text('counselor_feedback'),
  reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reviewedAt: timestamp('reviewed_at', {withTimezone: true}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const exams = pgTable('exams', {
  id: uuid('id').primaryKey().defaultRandom(),
  academicYearId: uuid('academic_year_id')
    .notNull()
    .references(() => academicYears.id, {onDelete: 'restrict'}),
  gradeLevelId: uuid('grade_level_id')
    .notNull()
    .references(() => gradeLevels.id, {onDelete: 'restrict'}),
  title: varchar('title', {length: 160}).notNull(),
  examProvider: varchar('exam_provider', {length: 80}),
  examDate: date('exam_date').notNull(),
  maxTScore: integer('max_t_score').notNull().default(10000),
  createdByUserId: uuid('created_by_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'restrict'}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const examScores = pgTable('exam_scores', {
  id: uuid('id').primaryKey().defaultRandom(),
  examId: uuid('exam_id')
    .notNull()
    .references(() => exams.id, {onDelete: 'cascade'}),
  studentId: uuid('student_id')
    .notNull()
    .references(() => students.id, {onDelete: 'restrict'}),
  subjectId: uuid('subject_id').references(() => subjects.id, {
    onDelete: 'restrict',
  }),
  correctCount: integer('correct_count').notNull().default(0),
  wrongCount: integer('wrong_count').notNull().default(0),
  blankCount: integer('blank_count').notNull().default(0),
  percentage: numeric('percentage', {precision: 5, scale: 2}).notNull(),
  tScore: integer('t_score'),
  cohortRank: integer('cohort_rank'),
  nationalRank: integer('national_rank'),
  isWeakSubject: boolean('is_weak_subject').notNull().default(false),
  counselorAnalysis: text('counselor_analysis'),
  recordedByUserId: uuid('recorded_by_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'restrict'}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
});

export const interactions = pgTable('interactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  studentId: uuid('student_id')
    .notNull()
    .references(() => students.id, {onDelete: 'restrict'}),
  counselorUserId: uuid('counselor_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'restrict'}),
  guardianId: uuid('guardian_id').references(() => guardians.id, {
    onDelete: 'set null',
  }),
  channel: varchar('channel', {length: 24}).notNull(),
  occurredAt: timestamp('occurred_at', {withTimezone: true}).notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  summary: text('summary').notNull(),
  privateNotes: text('private_notes'),
  followUpDate: date('follow_up_date'),
  reminderAt: timestamp('reminder_at', {withTimezone: true}),
  reminderDispatchedAt: timestamp('reminder_dispatched_at', {withTimezone: true}),
  followUpStatus: varchar('follow_up_status', {length: 20})
    .notNull()
    .default('none'),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
});

export const tuitionContracts = pgTable('tuition_contracts', {
  id: uuid('id').primaryKey().defaultRandom(),
  contractNumber: varchar('contract_number', {length: 32}).notNull().unique(),
  studentId: uuid('student_id')
    .notNull()
    .references(() => students.id, {onDelete: 'restrict'}),
  academicYearId: uuid('academic_year_id')
    .notNull()
    .references(() => academicYears.id, {onDelete: 'restrict'}),
  totalAmount: bigint('total_amount', {mode: 'number'}).notNull(),
  discountAmount: bigint('discount_amount', {mode: 'number'})
    .notNull()
    .default(0),
  currencyCode: char('currency_code', {length: 3}).notNull().default('IRR'),
  signedDate: date('signed_date').notNull(),
  status: varchar('status', {length: 20}).notNull().default('active'),
  createdByUserId: uuid('created_by_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'restrict'}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const invoices = pgTable('invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  invoiceNumber: varchar('invoice_number', {length: 32}).notNull().unique(),
  contractId: uuid('contract_id').references(() => tuitionContracts.id, {
    onDelete: 'restrict',
  }),
  studentId: uuid('student_id')
    .notNull()
    .references(() => students.id, {onDelete: 'restrict'}),
  totalDue: bigint('total_due', {mode: 'number'}).notNull(),
  currencyCode: char('currency_code', {length: 3}).notNull().default('IRR'),
  issuedDate: date('issued_date').notNull().defaultNow(),
  dueDate: date('due_date').notNull(),
  status: varchar('status', {length: 20}).notNull().default('unpaid'),
  createdByUserId: uuid('created_by_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'restrict'}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
});

export const payments = pgTable('payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, {onDelete: 'restrict'}),
  amountPaid: bigint('amount_paid', {mode: 'number'}).notNull(),
  currencyCode: char('currency_code', {length: 3}).notNull().default('IRR'),
  paymentMethod: varchar('payment_method', {length: 24}).notNull(),
  trackingCode: varchar('tracking_code', {length: 64}).notNull().unique(),
  status: varchar('status', {length: 20}).notNull().default('confirmed'),
  paidAt: timestamp('paid_at', {withTimezone: true}).notNull().defaultNow(),
  recordedByUserId: uuid('recorded_by_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'restrict'}),
  notes: text('notes'),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  recipientUserId: uuid('recipient_user_id')
    .notNull()
    .references(() => users.id, {onDelete: 'cascade'}),
  category: varchar('category', {length: 32}).notNull(),
  titleKey: varchar('title_key', {length: 120}).notNull(),
  messagePayload: jsonb('message_payload').notNull().default({}),
  actionUrl: varchar('action_url', {length: 255}),
  isRead: boolean('is_read').notNull().default(false),
  readAt: timestamp('read_at', {withTimezone: true}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});
