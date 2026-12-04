export type UserRole =
  | 'admin'
  | 'supervisor'
  | 'counselor'
  | 'student'
  | 'parent'
  | 'finance';

export type AccountStatus = 'active' | 'suspended' | 'locked';

export type ThemeKey = 'admin' | 'counselor' | 'student' | 'parent' | 'finance';

export type WorkspaceSectionId =
  | 'overview'
  | 'students'
  | 'counselors'
  | 'planning'
  | 'studyReports'
  | 'exams'
  | 'counseling'
  | 'finance'
  | 'staff'
  | 'reports'
  | 'settings'
  | 'uiShowcase';

export type AsyncVisualState = 'ready' | 'loading' | 'empty' | 'error';

export interface NavItemConfig {
  id: WorkspaceSectionId;
  labelKey: string;
  sectionGroup: 'workspace' | 'foundation';
  allowedRoles: UserRole[];
}

export interface AuthenticatedUser {
  id: string;
  username: string;
  phone: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  status: AccountStatus;
  failedLoginCount: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AuthSession {
  accessToken: string;
  expiresAt: string;
  user: AuthenticatedUser;
  theme: ThemeKey;
  permissions: string[];
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  action: string;
  targetEntity: string;
  targetRecordId: string | null;
  correlationId: string;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  titleKey: string;
  bodyKey: string;
  timeKey: string;
  isRead: boolean;
}

export type EnrollmentStatus = 'active' | 'paused' | 'graduated' | 'withdrawn';
export type SpecialtyTrack =
  | 'math_physics'
  | 'experimental_science'
  | 'humanities'
  | 'general';
export type RelationshipType = 'father' | 'mother' | 'legal_guardian';

export interface AcademicYearItem {
  id: string;
  code: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
}

export interface GradeLevelItem {
  id: string;
  code: string;
  track: SpecialtyTrack;
  sortOrder: number;
}

export interface AdminCatalogs {
  academicYears: AcademicYearItem[];
  gradeLevels: GradeLevelItem[];
}

export interface AdminStudentItem {
  id: string;
  userId: string;
  studentCode: string;
  firstName: string;
  lastName: string;
  username: string;
  phone: string;
  accountStatus: AccountStatus;
  academicYearId: string;
  academicYearCode: string;
  gradeLevelId: string;
  gradeLevelCode: string;
  track: SpecialtyTrack;
  schoolName: string | null;
  targetMajor: string | null;
  enrollmentStatus: EnrollmentStatus;
  dailyStudyGoalMinutes: number;
  enrollmentDate: string;
  counselorUserId: string | null;
  counselorName: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  guardianRelationship: RelationshipType | null;
}

export interface AdminStudentHistory {
  student: {
    id: string;
    userId: string;
    studentCode: string;
    firstName: string;
    lastName: string;
    username: string;
    phone: string;
    accountStatus: AccountStatus;
    academicYearCode: string;
    gradeLevelCode: string;
    track: SpecialtyTrack;
    schoolName: string | null;
    targetMajor: string | null;
    enrollmentStatus: EnrollmentStatus;
    dailyStudyGoalMinutes: number;
    enrollmentDate: string;
    createdAt: string;
  };
  guardians: Array<{
    guardianId: string;
    fullName: string;
    phone: string;
    relationshipType: RelationshipType;
    canViewFinance: boolean;
    occupation: string | null;
  }>;
  assignments: Array<{
    id: string;
    counselorUserId: string;
    counselorName: string;
    assignedByName: string;
    assignedAt: string;
    unassignedAt: string | null;
    isActive: boolean;
    notes: string | null;
  }>;
  metrics: {
    studyPlansCount: number;
    studyLogsCount: number;
    examScoresCount: number;
    interactionsCount: number;
  };
  timeline: Array<{
    id: string;
    action: string;
    actorName: string | null;
    createdAt: string;
    details: string | null;
  }>;
}

export interface AdminCounselorItem {
  userId: string;
  firstName: string;
  lastName: string;
  username: string;
  phone: string;
  status: AccountStatus;
  nationalId: string | null;
  specialtyTrack: SpecialtyTrack;
  maxCapacity: number;
  bio: string | null;
  activeStudentCount: number;
  createdAt: string;
}

export interface AdminAssignmentItem {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  counselorUserId: string;
  counselorName: string;
  assignedByName: string;
  assignedAt: string;
  unassignedAt: string | null;
  isActive: boolean;
  notes: string | null;
}

export interface AdminActivityEvent {
  id: string;
  actorUserId: string | null;
  actorName: string | null;
  actorRole: UserRole | null;
  action: string;
  targetEntity: string;
  targetRecordId: string | null;
  correlationId: string;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  source: 'postgres' | 'auth';
}

export interface AdminDashboardData {
  students: {
    total: number;
    active: number;
    paused: number;
    graduated: number;
    withdrawn: number;
    unassigned: number;
  };
  counselors: {
    total: number;
    active: number;
    totalCapacity: number;
    assignedCount: number;
    utilizationPercent: number;
    items: Array<{
      userId: string;
      fullName: string;
      status: AccountStatus;
      specialtyTrack: SpecialtyTrack;
      maxCapacity: number;
      activeCount: number;
    }>;
  };
  staff: {
    total: number;
    active: number;
    suspended: number;
    locked: number;
    byRole: Record<string, number>;
  };
  recentAssignments: Array<{
    id: string;
    studentId: string;
    studentCode: string;
    studentName: string;
    counselorName: string;
    assignedAt: string;
    isActive: boolean;
  }>;
  recentActivity: AdminActivityEvent[];
}

export interface SubjectItem {
  id: string;
  code: string;
  track: SpecialtyTrack;
  isSpecialized: boolean;
}

export interface EducationStudentOption {
  id: string;
  userId: string;
  studentCode: string;
  firstName: string;
  lastName: string;
  gradeLevelId: string;
  gradeLevelCode: string;
  track: SpecialtyTrack;
  academicYearId: string;
  academicYearCode: string;
  dailyStudyGoalMinutes: number;
  enrollmentStatus: EnrollmentStatus;
  counselorName: string | null;
}

export interface EducationCapabilities {
  canManagePlans: boolean;
  canCreateExams: boolean;
  canRecordScores: boolean;
  canSubmitStudyLogs: boolean;
  canGiveFeedback: boolean;
}

export interface EducationContextData {
  students: EducationStudentOption[];
  subjects: SubjectItem[];
  academicYears: AcademicYearItem[];
  gradeLevels: GradeLevelItem[];
  capabilities: EducationCapabilities;
}

export type StudyPlanStatus = 'draft' | 'published' | 'archived';
export type StudyItemPriority = 'low' | 'normal' | 'high';

export interface StudyPlanItemRecord {
  id: string;
  studyPlanId: string;
  subjectId: string;
  subjectCode: string;
  subjectTrack: SpecialtyTrack;
  scheduledDate: string;
  topic: string;
  plannedMinutes: number;
  plannedTestCount: number;
  priority: StudyItemPriority;
  sortOrder: number;
  loggedMinutes: number;
  loggedTestCount: number;
  logsCount: number;
  completionPercentage: number;
}

export interface StudyPlanRecord {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  counselorUserId: string;
  counselorName: string;
  title: string;
  weekStartDate: string;
  weekEndDate: string;
  revisionNumber: number;
  status: StudyPlanStatus;
  counselorNotes: string | null;
  totalPlannedMinutes: number;
  totalLoggedMinutes: number;
  totalPlannedTests: number;
  completionPercentage: number;
  items: StudyPlanItemRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface StudyLogRecord {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  studyPlanItemId: string | null;
  planItemTopic: string | null;
  plannedMinutes: number | null;
  subjectId: string;
  subjectCode: string;
  studyDate: string;
  actualMinutes: number;
  completedTestCount: number;
  completionPercentage: number;
  qualityScore: number;
  studentNote: string | null;
  counselorFeedback: string | null;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface StudyProgressPoint {
  date: string;
  actualMinutes: number;
  plannedMinutes: number;
  averageCompletionPercentage: number;
  completedTestCount: number;
}

export interface StudyLogsSummary {
  totalLogs: number;
  totalMinutes: number;
  totalPlannedMinutes: number;
  averageCompletionPercentage: number;
  averageQualityScore: number;
  pendingFeedbackCount: number;
  adherencePercentage: number;
}

export interface StudyLogsResponse {
  logs: StudyLogRecord[];
  summary: StudyLogsSummary;
  progressSeries: StudyProgressPoint[];
}

export interface ExamRecord {
  id: string;
  academicYearId: string;
  academicYearCode: string;
  gradeLevelId: string;
  gradeLevelCode: string;
  track: SpecialtyTrack;
  title: string;
  examProvider: string;
  examDate: string;
  maxTScore: number;
  recordedScoreCount: number;
  createdAt: string;
}

export interface ExamScoreRecord {
  id: string;
  examId: string;
  examTitle: string;
  examProvider: string;
  examDate: string;
  maxTScore: number;
  studentId: string;
  subjectId: string | null;
  subjectCode: string | null;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  percentage: number;
  tScore: number | null;
  cohortRank: number | null;
  nationalRank: number | null;
  isWeakSubject: boolean;
  counselorAnalysis: string | null;
}

export interface ExamTrendPoint {
  examId: string;
  examTitle: string;
  examProvider: string;
  examDate: string;
  overallPercentage: number;
  tScore: number | null;
  cohortRank: number | null;
  nationalRank: number | null;
  subjectCount: number;
  weakSubjectCount: number;
}

export interface SubjectAnalyticsItem {
  subjectId: string;
  subjectCode: string;
  latestPercentage: number;
  previousPercentage: number | null;
  deltaPercentage: number | null;
  averagePercentage: number;
  bestPercentage: number;
  latestTScore: number | null;
  examCount: number;
  isWeakLatest: boolean;
  totalStudyMinutes: number;
}

export interface ExamAnalyticsSummary {
  examsTakenCount: number;
  latestOverallPercentage: number | null;
  bestTScore: number | null;
  averagePercentage: number | null;
  weakSubjectsCount: number;
}

export interface ExamAnalyticsResponse {
  studentId: string | null;
  scores: ExamScoreRecord[];
  examTrend: ExamTrendPoint[];
  subjectBreakdown: SubjectAnalyticsItem[];
  summary: ExamAnalyticsSummary;
}

export type InteractionChannel =
  | 'phone_call'
  | 'in_person'
  | 'online_video'
  | 'parent_meeting';

export type FollowUpStatus = 'none' | 'pending' | 'completed' | 'cancelled';

export interface CounselingGuardianOption {
  guardianId: string;
  guardianUserId: string;
  fullName: string;
  relationshipType: RelationshipType;
}

export interface CounselingStudentOption {
  id: string;
  userId: string;
  studentCode: string;
  firstName: string;
  lastName: string;
  gradeLevelCode: string;
  guardians: CounselingGuardianOption[];
}

export interface InteractionRecord {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  counselorUserId: string;
  counselorName: string;
  guardianId: string | null;
  guardianName: string | null;
  channel: InteractionChannel;
  occurredAt: string;
  durationMinutes: number;
  summary: string;
  privateNotes: string | null;
  followUpDate: string | null;
  reminderAt: string | null;
  followUpStatus: FollowUpStatus;
  isOverdue: boolean;
  createdAt: string;
}

export interface CounselingWorkspaceResponse {
  students: CounselingStudentOption[];
  interactions: InteractionRecord[];
  summary: {
    totalInteractions: number;
    callsCount: number;
    sessionsCount: number;
    parentMeetingsCount: number;
    pendingFollowUps: number;
    overdueFollowUps: number;
  };
  canWrite: boolean;
}

export type NotificationCategory =
  | 'follow_up'
  | 'study_plan'
  | 'payment_due'
  | 'announcement'
  | 'exam';

export interface PlatformNotification {
  id: string;
  category: NotificationCategory;
  titleKey: string;
  messagePayload: Record<string, unknown>;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overdue' | 'void';
export type PaymentMethod =
  | 'card_to_card'
  | 'pos'
  | 'bank_transfer'
  | 'gateway'
  | 'cash';
export type PaymentStatus = 'confirmed' | 'reversed';

export interface FinanceStudentOption {
  id: string;
  userId: string;
  studentCode: string;
  firstName: string;
  lastName: string;
  academicYearId: string;
  gradeLevelCode: string;
}

export interface TuitionContractRecord {
  id: string;
  contractNumber: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  academicYearId: string;
  academicYearCode: string;
  totalAmount: number;
  discountAmount: number;
  netAmount: number;
  invoicedTotal: number;
  unscheduledAmount: number;
  paidTotal: number;
  remainingBalance: number;
  installmentsCount: number;
  signedDate: string;
  status: 'active' | 'completed' | 'cancelled';
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  contractId: string | null;
  contractNumber: string | null;
  studentId: string;
  studentCode: string;
  studentName: string;
  totalDue: number;
  paidAmount: number;
  remainingBalance: number;
  issuedDate: string;
  dueDate: string;
  status: InvoiceStatus;
  effectiveStatus: InvoiceStatus;
  isOverdue: boolean;
  paymentsCount: number;
}

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  amountPaid: number;
  paymentMethod: PaymentMethod;
  trackingCode: string;
  status: PaymentStatus;
  paidAt: string;
  recordedByName: string;
  notes: string | null;
}

export interface StudentBalanceItem {
  studentId: string;
  studentCode: string;
  studentName: string;
  totalInvoiced: number;
  totalPaid: number;
  outstandingBalance: number;
  overdueAmount: number;
  invoicesCount: number;
}

export interface FinanceOverviewResponse {
  students: FinanceStudentOption[];
  academicYears: Array<{id: string; code: string; isActive: boolean}>;
  contracts: TuitionContractRecord[];
  invoices: InvoiceRecord[];
  payments: PaymentRecord[];
  studentBalances: StudentBalanceItem[];
  summary: {
    totalContractedNet: number;
    totalInvoiced: number;
    totalCollected: number;
    totalOutstanding: number;
    overdueAmount: number;
    overdueInvoicesCount: number;
    collectionRatePercentage: number;
  };
  canWrite: boolean;
}

export interface FinanceAuditEvent {
  id: string;
  actorUserId: string | null;
  actorName: string | null;
  action: string;
  targetEntity: string;
  targetRecordId: string | null;
  correlationId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type AchievementCategory = 'consistency' | 'goal' | 'exam';

export interface StudentAchievement {
  code: string;
  category: AchievementCategory;
  currentValue: number;
  targetValue: number;
  unlocked: boolean;
  progressPercentage: number;
}

export interface PortalScheduleItem {
  id: string;
  studyPlanId: string;
  planTitle: string;
  subjectId: string;
  subjectCode: string;
  scheduledDate: string;
  topic: string;
  plannedMinutes: number;
  plannedTestCount: number;
  priority: 'low' | 'normal' | 'high';
  loggedMinutes: number;
  loggedTestCount: number;
  completionPercentage: number;
}

export interface PortalStudyLogItem {
  id: string;
  studyPlanItemId: string | null;
  planItemTopic: string | null;
  plannedMinutes: number | null;
  subjectId: string;
  subjectCode: string;
  studyDate: string;
  actualMinutes: number;
  completedTestCount: number;
  completionPercentage: number;
  qualityScore: number;
  studentNote: string | null;
  counselorFeedback: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
}

export interface PortalStudySummary {
  totalLogs: number;
  todayMinutes: number;
  totalMinutesLast14Days: number;
  totalMinutesAllTime: number;
  totalPlannedMinutes: number;
  totalTestsLast14Days: number;
  averageCompletionPercentage: number;
  averageQualityScore: number;
  adherencePercentage: number;
  reviewedCount: number;
  studyStreakDays: number;
}

export interface StudentPortalResponse {
  todayIso: string;
  profile: {
    studentId: string;
    studentCode: string;
    firstName: string;
    lastName: string;
    gradeLevelCode: string;
    track: SpecialtyTrack;
    academicYearCode: string;
    schoolName: string | null;
    targetMajor: string | null;
    enrollmentStatus: EnrollmentStatus;
    dailyStudyGoalMinutes: number;
    counselorName: string | null;
  };
  activePlan: {
    id: string;
    title: string;
    weekStartDate: string;
    weekEndDate: string;
    status: string;
    counselorNotes: string | null;
  } | null;
  todaySchedule: PortalScheduleItem[];
  upcomingSchedule: PortalScheduleItem[];
  fallbackSchedule: PortalScheduleItem[];
  subjects: SubjectItem[];
  studySummary: PortalStudySummary;
  studySeries: StudyProgressPoint[];
  recentStudyLogs: PortalStudyLogItem[];
  examSummary: ExamAnalyticsSummary;
  examTrend: ExamTrendPoint[];
  subjectBreakdown: SubjectAnalyticsItem[];
  recentExamScores: ExamScoreRecord[];
  achievements: StudentAchievement[];
  notifications: PlatformNotification[];
  unreadNotificationCount: number;
}

export interface ParentLinkedChildProfile {
  studentId: string;
  studentCode: string;
  firstName: string;
  lastName: string;
  gradeLevelCode: string;
  track: SpecialtyTrack;
  academicYearCode: string;
  schoolName: string | null;
  targetMajor: string | null;
  enrollmentStatus: EnrollmentStatus;
  dailyStudyGoalMinutes: number;
  relationshipType: RelationshipType;
  isPrimaryContact: boolean;
  canViewFinance: boolean;
  counselorName: string | null;
}

export interface ParentCounselingUpdate {
  id: string;
  channel: InteractionChannel;
  occurredAt: string;
  durationMinutes: number;
  summary: string;
  counselorName: string;
  guardianName: string | null;
  followUpDate: string | null;
  followUpStatus: FollowUpStatus;
  isOverdue: boolean;
}

export interface ParentPortalFinanceSummary {
  totalInvoiced: number;
  totalPaid: number;
  outstandingBalance: number;
  overdueAmount: number;
  overdueInvoicesCount: number;
  nextDueDate: string | null;
}

export interface ParentPortalResponse {
  todayIso: string;
  linkedChildren: ParentLinkedChildProfile[];
  childProfile: ParentLinkedChildProfile;
  studySummary: PortalStudySummary;
  studySeries: StudyProgressPoint[];
  recentStudyLogs: PortalStudyLogItem[];
  examSummary: ExamAnalyticsSummary;
  examTrend: ExamTrendPoint[];
  subjectBreakdown: SubjectAnalyticsItem[];
  recentExamScores: ExamScoreRecord[];
  counselingUpdates: ParentCounselingUpdate[];
  financeSummary: ParentPortalFinanceSummary | null;
  notifications: PlatformNotification[];
  unreadNotificationCount: number;
}

export type ReportType =
  | 'management'
  | 'students'
  | 'counselors'
  | 'study'
  | 'exams'
  | 'finance';

export type JalaliDatePreset =
  | 'today'
  | 'current_month'
  | 'last_30_days'
  | 'last_90_days'
  | 'current_year';

export interface ReportsMetadataResponse {
  permittedReports: ReportType[];
  defaultRange: {
    jalaliFrom: string;
    jalaliTo: string;
    fromDate: string;
    toDate: string;
  };
  filters: {
    students: Array<{
      id: string;
      studentCode: string;
      fullName: string;
      gradeLevelId: string;
      gradeLevelCode: string;
    }>;
    counselors: Array<{
      userId: string;
      fullName: string;
      status: string;
    }>;
    gradeLevels: Array<{
      id: string;
      code: string;
      track: string;
    }>;
    subjects: Array<{
      id: string;
      code: string;
      track: string;
    }>;
  };
}

export interface ReportDateMeta {
  dateRange: {
    fromDate: string;
    toDate: string;
    jalaliFrom: string;
    jalaliTo: string;
    preset: JalaliDatePreset | 'custom';
  };
  generatedAt: string;
  generatedJalaliDate: string;
  actorName: string;
  actorRole: UserRole;
  appliedFilters: {
    studentId: string | null;
    counselorUserId: string | null;
    gradeLevelId: string | null;
    subjectId: string | null;
    invoiceStatus: string | null;
  };
}

export interface ManagementReportResponse extends ReportDateMeta {
  reportType: 'management';
  kpis: {
    totalStudents: number;
    activeStudents: number;
    unassignedStudents: number;
    activeCounselors: number;
    counselorUtilizationPercentage: number;
    periodStudyHours: number;
    periodAdherencePercentage: number;
    periodAverageExamPercentage: number;
    periodInteractionsCount: number;
    overdueFollowUpsCount: number;
  };
  financeSnapshot: {
    totalInvoiced: number;
    totalCollected: number;
    totalOutstanding: number;
    overdueAmount: number;
    collectionRatePercentage: number;
  } | null;
  rows: Array<{
    gradeLevelId: string;
    gradeLevelCode: string;
    track: string;
    studentsCount: number;
    activeStudentsCount: number;
    periodStudyMinutes: number;
    periodStudyHours: number;
    averageCompletionPercentage: number;
    periodExamsTaken: number;
    averageExamPercentage: number;
    periodInteractionsCount: number;
  }>;
}

export interface StudentsReportResponse extends ReportDateMeta {
  reportType: 'students';
  kpis: {
    totalStudents: number;
    activeStudents: number;
    averageStudyHours: number;
    averageCompletionPercentage: number;
    averageExamPercentage: number;
    totalInteractions: number;
  };
  rows: Array<{
    studentId: string;
    studentCode: string;
    studentName: string;
    gradeLevelCode: string;
    track: string;
    enrollmentStatus: string;
    counselorUserId: string | null;
    counselorName: string | null;
    studyMinutes: number;
    studyHours: number;
    studySessionsCount: number;
    averageCompletionPercentage: number;
    examsTakenCount: number;
    averageExamPercentage: number;
    bestTScore: number | null;
    interactionsCount: number;
  }>;
}

export interface CounselorsReportResponse extends ReportDateMeta {
  reportType: 'counselors';
  kpis: {
    totalCounselors: number;
    totalActiveAssigned: number;
    totalCapacity: number;
    utilizationPercentage: number;
    totalInteractions: number;
    followUpCompletionPercentage: number;
  };
  rows: Array<{
    counselorUserId: string;
    counselorName: string;
    specialtyTrack: string;
    status: string;
    activeStudentsCount: number;
    maxCapacity: number;
    utilizationPercentage: number;
    studyPlansCount: number;
    reviewedLogsCount: number;
    totalInteractionsCount: number;
    parentMeetingsCount: number;
    completedFollowUpsCount: number;
    pendingFollowUpsCount: number;
    followUpCompletionPercentage: number;
  }>;
}

export interface StudyAnalyticsReportResponse extends ReportDateMeta {
  reportType: 'study';
  kpis: {
    totalPlannedHours: number;
    totalActualHours: number;
    adherencePercentage: number;
    totalCompletedTests: number;
    averageCompletionPercentage: number;
    averageQualityScore: number;
  };
  subjectBreakdown: Array<{
    subjectId: string;
    subjectCode: string;
    plannedMinutes: number;
    actualMinutes: number;
    plannedHours: number;
    actualHours: number;
    adherencePercentage: number;
    completedTests: number;
  }>;
  rows: Array<{
    key: string;
    studentId: string;
    studentCode: string;
    studentName: string;
    subjectId: string;
    subjectCode: string;
    plannedMinutes: number;
    actualMinutes: number;
    plannedHours: number;
    actualHours: number;
    adherencePercentage: number;
    completedTests: number;
    logsCount: number;
    averageCompletionPercentage: number;
    averageQualityScore: number;
  }>;
}

export interface ExamAnalyticsReportResponse extends ReportDateMeta {
  reportType: 'exams';
  kpis: {
    examsCount: number;
    totalScoresCount: number;
    averagePercentage: number;
    highestTScore: number | null;
    weakSubjectFlagsCount: number;
  };
  examBreakdown: Array<{
    examId: string;
    examTitle: string;
    examDate: string;
    scoresCount: number;
    averagePercentage: number;
    highestTScore: number | null;
  }>;
  rows: Array<{
    scoreId: string;
    examId: string;
    examTitle: string;
    examProvider: string | null;
    examDate: string;
    gradeLevelCode: string;
    studentId: string;
    studentCode: string;
    studentName: string;
    subjectId: string | null;
    subjectCode: string | null;
    percentage: number;
    tScore: number | null;
    cohortRank: number | null;
    isWeakSubject: boolean;
  }>;
}

export interface FinanceReportResponse extends ReportDateMeta {
  reportType: 'finance';
  kpis: {
    totalContractedNet: number;
    totalInvoiced: number;
    totalCollected: number;
    totalOutstanding: number;
    overdueAmount: number;
    collectionRatePercentage: number;
  };
  paymentMethodBreakdown: Array<{
    paymentMethod: string;
    paymentsCount: number;
    totalAmount: number;
  }>;
  rows: Array<{
    invoiceId: string;
    invoiceNumber: string;
    contractNumber: string | null;
    studentId: string;
    studentCode: string;
    studentName: string;
    issuedDate: string;
    dueDate: string;
    effectiveStatus: string;
    totalDue: number;
    paidAmount: number;
    remainingBalance: number;
    isOverdue: boolean;
  }>;
}

export type AnyReportResponse =
  | ManagementReportResponse
  | StudentsReportResponse
  | CounselorsReportResponse
  | StudyAnalyticsReportResponse
  | ExamAnalyticsReportResponse
  | FinanceReportResponse;

