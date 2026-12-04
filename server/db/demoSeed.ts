import crypto from 'node:crypto';
import type {SystemRole} from '../config/security.ts';
import type {AuthStore, UserRecord} from './authStore.ts';
import {withActorTransaction, type PgDatabaseHandle} from './pgClient.ts';
import {syncAuthUsersToPg} from '../modules/admin/adminService.ts';
import {hashPassword} from '../utils/crypto.ts';

export interface DemoAccountCredential {
  username: string;
  password: string;
  phone: string;
  firstName: string;
  lastName: string;
  role: SystemRole;
  status?: 'active' | 'suspended';
  note: string;
}

export const DEMO_ACCOUNTS: readonly DemoAccountCredential[] = [
  {
    username: 'admin',
    password: 'Admin@1405',
    phone: '09121000001',
    firstName: 'نسترن',
    lastName: 'کریمی',
    role: 'admin',
    note: 'مدیر کل سامانه (دسترسی کامل به تمام بخش‌ها)',
  },
  {
    username: 'supervisor1',
    password: 'Super@1405',
    phone: '09121000002',
    firstName: 'رضا',
    lastName: 'امینی',
    role: 'supervisor',
    note: 'ناظر ارشد آموزشی',
  },
  {
    username: 'supervisor2',
    password: 'Super@1405',
    phone: '09121000003',
    firstName: 'سهیلا',
    lastName: 'نادری',
    role: 'supervisor',
    note: 'ناظر پایه دوازدهم',
  },
  {
    username: 'finance1',
    password: 'Finance@1405',
    phone: '09121000004',
    firstName: 'ندا',
    lastName: 'طاهری',
    role: 'finance',
    note: 'کارشناس ارشد مالی و شهریه',
  },
  {
    username: 'finance2',
    password: 'Finance@1405',
    phone: '09121000005',
    firstName: 'بهروز',
    lastName: 'شریفی',
    role: 'finance',
    note: 'حسابدار صدور فاکتور و دریافت اقساط',
  },
  {
    username: 'counselor1',
    password: 'Counsel@1405',
    phone: '09122000001',
    firstName: 'مریم',
    lastName: 'کاظمی',
    role: 'counselor',
    note: 'مشاور تخصصی علوم تجربی (دارای ۲ دانش‌آموز فعال)',
  },
  {
    username: 'counselor2',
    password: 'Counsel@1405',
    phone: '09122000002',
    firstName: 'سعید',
    lastName: 'بهرامی',
    role: 'counselor',
    note: 'مشاور تخصصی ریاضی و فیزیک (دارای ۱ دانش‌آموز فعال)',
  },
  {
    username: 'counselor3',
    password: 'Counsel@1405',
    phone: '09122000003',
    firstName: 'الهام',
    lastName: 'فرهادی',
    role: 'counselor',
    note: 'مشاور تخصصی علوم انسانی (دارای ۱ دانش‌آموز فعال)',
  },
  {
    username: 'staff_paused',
    password: 'Staff@1405',
    phone: '09122000099',
    firstName: 'فرهاد',
    lastName: 'مرادی',
    role: 'counselor',
    status: 'suspended',
    note: 'حساب کاربری معلق (نمونه وضعیت غیرفعال در مدیریت پرسنل)',
  },
  {
    username: 'student1',
    password: 'Student@1405',
    phone: '09123000001',
    firstName: 'سارا',
    lastName: 'رضایی',
    role: 'student',
    note: 'دانش‌آموز دوازدهم تجربی (STU-1405-01، هدف پزشکی تهران)',
  },
  {
    username: 'student2',
    password: 'Student@1405',
    phone: '09123000002',
    firstName: 'امیرحسین',
    lastName: 'محمدی',
    role: 'student',
    note: 'دانش‌آموز دوازدهم ریاضی (STU-1405-02، هدف مهندسی کامپیوتر)',
  },
  {
    username: 'student3',
    password: 'Student@1405',
    phone: '09123000003',
    firstName: 'نازنین',
    lastName: 'حسینی',
    role: 'student',
    note: 'دانش‌آموز یازدهم تجربی (STU-1405-03، هدف داروسازی)',
  },
  {
    username: 'student4',
    password: 'Student@1405',
    phone: '09123000004',
    firstName: 'کیانوش',
    lastName: 'صادقی',
    role: 'student',
    note: 'دانش‌آموز دوازدهم انسانی (STU-1405-04، هدف حقوق)',
  },
  {
    username: 'student5',
    password: 'Student@1405',
    phone: '09123000005',
    firstName: 'مهسا',
    lastName: 'جلالی',
    role: 'student',
    note: 'دانش‌آموز داوطلب کنکور در وضعیت توقف موقت بدون مشاور فعال (STU-1405-05)',
  },
  {
    username: 'parent1',
    password: 'Parent@1405',
    phone: '09124000001',
    firstName: 'مجید',
    lastName: 'رضایی',
    role: 'parent',
    note: 'ولی سارا رضایی و مهسا جلالی (با دسترسی مالی و انتخابگر فرزند)',
  },
  {
    username: 'parent2',
    password: 'Parent@1405',
    phone: '09124000002',
    firstName: 'فاطمه',
    lastName: 'محمدی',
    role: 'parent',
    note: 'ولی امیرحسین محمدی (با دسترسی مالی و فاکتور سررسید گذشته)',
  },
  {
    username: 'parent3',
    password: 'Parent@1405',
    phone: '09124000003',
    firstName: 'کامران',
    lastName: 'حسینی',
    role: 'parent',
    note: 'ولی نازنین حسینی (بدون دسترسی مشاهده امور مالی)',
  },
  {
    username: 'parent4',
    password: 'Parent@1405',
    phone: '09124000004',
    firstName: 'زهرا',
    lastName: 'صادقی',
    role: 'parent',
    note: 'ولی کیانوش صادقی (با دسترسی مالی)',
  },
];

function isoDateOffset(offsetDays: number): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function isoTimestampOffset(offsetDays: number, hourUtc = 10): string {
  const d = new Date();
  d.setUTCHours(hourUtc, 30, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString();
}

export async function seedDemoWorkspace(
  authStore: AuthStore,
  pgDb: PgDatabaseHandle,
): Promise<{seeded: boolean; userCount: number}> {
  if (authStore.hasAnyAdmin()) {
    return {seeded: false, userCount: 0};
  }

  const createdUsers = new Map<string, UserRecord>();
  const adminAccount = DEMO_ACCOUNTS.find((a) => a.role === 'admin')!;
  const adminHash = await hashPassword(adminAccount.password);

  let adminUser: UserRecord;
  try {
    adminUser = authStore.createFirstAdmin({
      username: adminAccount.username,
      phone: adminAccount.phone,
      passwordHash: adminHash,
      firstName: adminAccount.firstName,
      lastName: adminAccount.lastName,
    });
  } catch {
    return {seeded: false, userCount: 0};
  }

  createdUsers.set(adminAccount.username, adminUser);
  const adminActor = {userId: adminUser.id, role: 'admin' as const};

  const hashByPassword = new Map<string, string>();
  hashByPassword.set(adminAccount.password, adminHash);

  for (const account of DEMO_ACCOUNTS) {
    if (account.username === adminAccount.username) {
      continue;
    }
    let pwdHash = hashByPassword.get(account.password);
    if (!pwdHash) {
      pwdHash = await hashPassword(account.password);
      hashByPassword.set(account.password, pwdHash);
    }

    const user = authStore.createUserScoped(adminActor, {
      username: account.username,
      phone: account.phone,
      firstName: account.firstName,
      lastName: account.lastName,
      role: account.role,
      passwordHash: pwdHash,
    });

    if (account.status === 'suspended') {
      authStore.updateUserStatusScoped(adminActor, user.id, 'suspended');
    }

    createdUsers.set(account.username, user);
  }

  authStore.insertAuditEvent({
    actorUserId: adminUser.id,
    action: 'auth.demo_workspace_seeded',
    targetEntity: 'users',
    targetRecordId: adminUser.id,
    correlationId: crypto.randomUUID(),
    ipAddress: '127.0.0.1',
    metadata: {accountsSeeded: createdUsers.size},
  });

  await syncAuthUsersToPg(authStore, pgDb);

  const u = (username: string): UserRecord => {
    const found = createdUsers.get(username);
    if (!found) {
      throw new Error(`Missing demo user: ${username}`);
    }
    return found;
  };

  await withActorTransaction(
    pgDb,
    {
      userId: adminUser.id,
      role: 'admin',
      enforceAppRole: 'nastaran_app',
    },
    async (tx) => {
      const yearRes = await tx.query<{id: string}>(
        'SELECT id FROM academic_years WHERE is_active = TRUE LIMIT 1',
      );
      const academicYearId = yearRes.rows[0]?.id;
      if (!academicYearId) {
        throw new Error('Active academic year not initialized');
      }

      const gradesRes = await tx.query<{id: string; code: string}>(
        'SELECT id, code FROM grade_levels',
      );
      const gradeMap = new Map(gradesRes.rows.map((r) => [r.code, r.id]));

      const subjectsRes = await tx.query<{id: string; code: string}>(
        'SELECT id, code FROM subjects',
      );
      const subjectMap = new Map(subjectsRes.rows.map((r) => [r.code, r.id]));

      const g12Exp = gradeMap.get('grade_12_exp')!;
      const g11Exp = gradeMap.get('grade_11_exp')!;
      const g12Math = gradeMap.get('grade_12_math')!;
      const g12Hum = gradeMap.get('grade_12_hum')!;
      const gGrad = gradeMap.get('graduate_konkur')!;

      const subBio = subjectMap.get('biology')!;
      const subChem = subjectMap.get('chemistry')!;
      const subPhys = subjectMap.get('physics')!;
      const subCalc = subjectMap.get('calculus')!;
      const subGeom = subjectMap.get('geometry_discrete')!;
      const subPhil = subjectMap.get('philosophy_logic')!;
      const subEcon = subjectMap.get('social_economics')!;
      const subPersian = subjectMap.get('persian_lit')!;
      const subArabic = subjectMap.get('arabic')!;
      const subEnglish = subjectMap.get('english')!;

      // 1. Counselor Profiles
      const counselorProfiles = [
        {
          userId: u('counselor1').id,
          nationalId: '0011223344',
          track: 'experimental_science',
          maxCapacity: 25,
          bio: 'رتبه ۱۲۵ کنکور تجربی؛ ۸ سال سابقه برنامه‌ریزی و تحلیل آزمون داوطلبان پزشکی.',
        },
        {
          userId: u('counselor2').id,
          nationalId: '0011223355',
          track: 'math_physics',
          maxCapacity: 20,
          bio: 'کارشناس ارشد مهندسی صنایع شریف؛ متخصص هدف‌گذاری تست ریاضی و فیزیک.',
        },
        {
          userId: u('counselor3').id,
          nationalId: '0011223366',
          track: 'humanities',
          maxCapacity: 18,
          bio: 'مشاور ارشد گروه علوم انسانی با تمرکز بر فلسفه، منطق و اقتصاد.',
        },
      ];

      for (const prof of counselorProfiles) {
        await tx.query(
          `INSERT INTO profiles (
            id, user_id, national_id, specialty_track, max_capacity, bio, preferred_currency
          ) VALUES ($1, $2, $3, $4, $5, $6, 'IRT')
          ON CONFLICT (user_id) DO NOTHING`,
          [
            crypto.randomUUID(),
            prof.userId,
            prof.nationalId,
            prof.track,
            prof.maxCapacity,
            prof.bio,
          ],
        );
      }

      // 2. Students
      const student1Id = crypto.randomUUID();
      const student2Id = crypto.randomUUID();
      const student3Id = crypto.randomUUID();
      const student4Id = crypto.randomUUID();
      const student5Id = crypto.randomUUID();

      const studentRows = [
        {
          id: student1Id,
          userId: u('student1').id,
          code: 'STU-1405-01',
          gradeId: g12Exp,
          school: 'دبیرستان فرزانگان ۱ تهران',
          major: 'پزشکی دانشگاه تهران',
          status: 'active',
          goal: 360,
          enrolled: isoDateOffset(-45),
        },
        {
          id: student2Id,
          userId: u('student2').id,
          code: 'STU-1405-02',
          gradeId: g12Math,
          school: 'دبیرستان علامه حلی ۱',
          major: 'مهندسی کامپیوتر صنعتی شریف',
          status: 'active',
          goal: 330,
          enrolled: isoDateOffset(-42),
        },
        {
          id: student3Id,
          userId: u('student3').id,
          code: 'STU-1405-03',
          gradeId: g11Exp,
          school: 'دبیرستان نمونه دولتی نرجس',
          major: 'داروسازی شهید بهشتی',
          status: 'active',
          goal: 300,
          enrolled: isoDateOffset(-35),
        },
        {
          id: student4Id,
          userId: u('student4').id,
          code: 'STU-1405-04',
          gradeId: g12Hum,
          school: 'دبیرستان البرز',
          major: 'حقوق دانشگاه تهران',
          status: 'active',
          goal: 270,
          enrolled: isoDateOffset(-28),
        },
        {
          id: student5Id,
          userId: u('student5').id,
          code: 'STU-1405-05',
          gradeId: gGrad,
          school: 'فارغ‌التحصیل دوره ۱۴۰۴',
          major: 'دندانپزشکی',
          status: 'paused',
          goal: 300,
          enrolled: isoDateOffset(-60),
        },
      ];

      for (const s of studentRows) {
        await tx.query(
          `INSERT INTO students (
            id, user_id, student_code, academic_year_id, grade_level_id,
            school_name, target_major, enrollment_status, daily_study_goal_minutes, enrollment_date
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date)`,
          [
            s.id,
            s.userId,
            s.code,
            academicYearId,
            s.gradeId,
            s.school,
            s.major,
            s.status,
            s.goal,
            s.enrolled,
          ],
        );
      }

      // 3. Guardians & Student-Guardian links
      const guardian1Id = crypto.randomUUID();
      const guardian2Id = crypto.randomUUID();
      const guardian3Id = crypto.randomUUID();
      const guardian4Id = crypto.randomUUID();

      const guardians = [
        {
          id: guardian1Id,
          userId: u('parent1').id,
          occupation: 'مهندس عمران',
          emergencyPhone: '09124000011',
        },
        {
          id: guardian2Id,
          userId: u('parent2').id,
          occupation: 'پزشک متخصص',
          emergencyPhone: '09124000012',
        },
        {
          id: guardian3Id,
          userId: u('parent3').id,
          occupation: 'استاد دانشگاه',
          emergencyPhone: '09124000013',
        },
        {
          id: guardian4Id,
          userId: u('parent4').id,
          occupation: 'دبیر ادبیات',
          emergencyPhone: '09124000014',
        },
      ];

      for (const g of guardians) {
        await tx.query(
          `INSERT INTO guardians (id, user_id, occupation, emergency_phone)
           VALUES ($1, $2, $3, $4)`,
          [g.id, g.userId, g.occupation, g.emergencyPhone],
        );
      }

      const links = [
        {studentId: student1Id, guardianId: guardian1Id, rel: 'father', primary: true, fin: true},
        {studentId: student5Id, guardianId: guardian1Id, rel: 'legal_guardian', primary: true, fin: true},
        {studentId: student2Id, guardianId: guardian2Id, rel: 'mother', primary: true, fin: true},
        {studentId: student3Id, guardianId: guardian3Id, rel: 'father', primary: true, fin: false},
        {studentId: student4Id, guardianId: guardian4Id, rel: 'mother', primary: true, fin: true},
      ];

      for (const l of links) {
        await tx.query(
          `INSERT INTO student_guardians (
            student_id, guardian_id, relationship_type, is_primary_contact, can_view_finance
          ) VALUES ($1, $2, $3, $4, $5)`,
          [l.studentId, l.guardianId, l.rel, l.primary, l.fin],
        );
      }

      // 4. Counselor Assignments (active + historical reassignment + unassigned student5)
      const c1Id = u('counselor1').id;
      const c2Id = u('counselor2').id;
      const c3Id = u('counselor3').id;
      const sup1Id = u('supervisor1').id;

      const assignmentRows = [
        {
          studentId: student1Id,
          counselorId: c2Id,
          assignedBy: adminUser.id,
          assignedAt: isoTimestampOffset(-44, 9),
          unassignedAt: isoTimestampOffset(-30, 10),
          isActive: false,
          notes: 'انتقال دانش‌آموز به مشاور تخصصی رشته تجربی',
        },
        {
          studentId: student1Id,
          counselorId: c1Id,
          assignedBy: adminUser.id,
          assignedAt: isoTimestampOffset(-30, 10),
          unassignedAt: null,
          isActive: true,
          notes: 'تخصیص فعال پایه دوازدهم تجربی',
        },
        {
          studentId: student2Id,
          counselorId: c2Id,
          assignedBy: adminUser.id,
          assignedAt: isoTimestampOffset(-41, 11),
          unassignedAt: null,
          isActive: true,
          notes: 'تخصیص فعال پایه دوازدهم ریاضی',
        },
        {
          studentId: student3Id,
          counselorId: c1Id,
          assignedBy: adminUser.id,
          assignedAt: isoTimestampOffset(-34, 10),
          unassignedAt: null,
          isActive: true,
          notes: 'تخصیص فعال پایه یازدهم تجربی',
        },
        {
          studentId: student4Id,
          counselorId: c3Id,
          assignedBy: sup1Id,
          assignedAt: isoTimestampOffset(-27, 12),
          unassignedAt: null,
          isActive: true,
          notes: 'تخصیص فعال پایه دوازدهم انسانی',
        },
        {
          studentId: student5Id,
          counselorId: c3Id,
          assignedBy: adminUser.id,
          assignedAt: isoTimestampOffset(-58, 9),
          unassignedAt: isoTimestampOffset(-15, 14),
          isActive: false,
          notes: 'لغو تخصیص موقت به دلیل مرخصی تحصیلی دانش‌آموز',
        },
      ];

      for (const a of assignmentRows) {
        await tx.query(
          `INSERT INTO counselor_assignments (
            id, student_id, counselor_user_id, assigned_by_user_id, assigned_at, unassigned_at, is_active, notes
          ) VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, $8)`,
          [
            crypto.randomUUID(),
            a.studentId,
            a.counselorId,
            a.assignedBy,
            a.assignedAt,
            a.unassignedAt,
            a.isActive,
            a.notes,
          ],
        );
      }

      // 5. Study Plans & Items (with tasks scheduled for TODAY + upcoming days)
      const plan1PrevId = crypto.randomUUID();
      const plan1CurrId = crypto.randomUUID();
      const plan2CurrId = crypto.randomUUID();
      const plan3CurrId = crypto.randomUUID();
      const plan4CurrId = crypto.randomUUID();

      await tx.query(
        `INSERT INTO study_plans (
          id, student_id, counselor_user_id, title, week_start_date, week_end_date, revision_number, status, counselor_notes
        ) VALUES
        ($1, $2, $3, 'برنامه مطالعاتی هفته گذشته - زیست و شیمی', $4::date, $5::date, 1, 'archived', 'مرور کامل فصل ۱ و ۲ زیست دوازدهم'),
        ($6, $2, $3, 'برنامه هفتگی جمع‌بندی نیم‌سال اول تجربی', $7::date, $8::date, 2, 'published', 'اولویت با تست‌های زمان‌دار زیست و مسائل استوکیومتری شیمی است.'),
        ($9, $10, $11, 'برنامه هفتگی دیفرانسیل و فیزیک حرکت‌شناسی', $7::date, $8::date, 1, 'published', 'هر شب حداقل ۳۰ تست زمان‌دار حسابان حل شود.'),
        ($12, $13, $3, 'برنامه هفتگی پایه یازدهم تجربی', $7::date, $8::date, 1, 'published', 'تمرکز بر مفاهیم سیستم عصبی و جدول تناوبی.'),
        ($14, $15, $16, 'برنامه هفتگی فلسفه، منطق و اقتصاد', $7::date, $8::date, 1, 'published', 'تست‌های ترکیبی منطق و مسائل اقتصاد با دقت تحلیل شوند.')`,
        [
          plan1PrevId,
          student1Id,
          c1Id,
          isoDateOffset(-10),
          isoDateOffset(-4),
          plan1CurrId,
          isoDateOffset(-2),
          isoDateOffset(4),
          plan2CurrId,
          student2Id,
          c2Id,
          plan3CurrId,
          student3Id,
          plan4CurrId,
          student4Id,
          c3Id,
        ],
      );

      const s1Item1 = crypto.randomUUID();
      const s1Item2 = crypto.randomUUID();
      const s1Item3 = crypto.randomUUID();
      const s1Item4 = crypto.randomUUID();
      const s1Item5 = crypto.randomUUID();
      const s1Item6 = crypto.randomUUID();
      const s2Item1 = crypto.randomUUID();
      const s2Item2 = crypto.randomUUID();
      const s2Item3 = crypto.randomUUID();
      const s3Item1 = crypto.randomUUID();
      const s3Item2 = crypto.randomUUID();
      const s4Item1 = crypto.randomUUID();
      const s4Item2 = crypto.randomUUID();

      const planItems = [
        [s1Item1, plan1CurrId, subBio, isoDateOffset(-2), 'فصل ۳ زیست دوازدهم: انتقال اطلاعات در نسل‌ها', 120, 45, 'high', 1],
        [s1Item2, plan1CurrId, subChem, isoDateOffset(-1), 'اسیدها و بازها - مسائل pH و تیتر کردن', 105, 35, 'high', 2],
        [s1Item3, plan1CurrId, subBio, isoDateOffset(0), 'تست زمان‌دار ژنتیک مندلی و مولکولی', 120, 50, 'high', 3],
        [s1Item4, plan1CurrId, subPhys, isoDateOffset(0), 'دینامیک و قوانین نیوتن - تست ترکیبی', 90, 30, 'normal', 4],
        [s1Item5, plan1CurrId, subPersian, isoDateOffset(1), 'آرایه‌های ادبی و قرابت معنایی (تست کنکور)', 60, 25, 'normal', 5],
        [s1Item6, plan1CurrId, subEnglish, isoDateOffset(2), 'درک مطلب و کلوزتست تخصصی', 60, 20, 'low', 6],
        [s2Item1, plan2CurrId, subCalc, isoDateOffset(0), 'حد و پیوستگی - تست‌های چالشی سنجش', 120, 40, 'high', 1],
        [s2Item2, plan2CurrId, subGeom, isoDateOffset(0), 'ماتریس و دترمینان - حل تمرین تشریحی و تستی', 90, 30, 'normal', 2],
        [s2Item3, plan2CurrId, subPhys, isoDateOffset(1), 'نوسان و موج - تحلیل نمودارها', 105, 35, 'high', 3],
        [s3Item1, plan3CurrId, subBio, isoDateOffset(0), 'حواس ویژه و دستگاه عصبی یازدهم', 90, 30, 'high', 1],
        [s3Item2, plan3CurrId, subChem, isoDateOffset(1), 'ترمودینامیک و آنتالپی پیوند', 90, 25, 'normal', 2],
        [s4Item1, plan4CurrId, subPhil, isoDateOffset(0), 'قیاس اقترانی و مغالطات منطق', 90, 35, 'high', 1],
        [s4Item2, plan4CurrId, subEcon, isoDateOffset(1), 'تولید ناخالص داخلی و تورم', 75, 25, 'normal', 2],
      ];

      for (const item of planItems) {
        await tx.query(
          `INSERT INTO study_plan_items (
            id, study_plan_id, subject_id, scheduled_date, topic, planned_minutes, planned_test_count, priority, sort_order
          ) VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9)`,
          item,
        );
      }

      // 6. Study Logs (past 7 days + today so charts, streak, and feedback queue populate)
      const studyLogsData = [
        [student1Id, s1Item1, subBio, isoDateOffset(-6), 110, 40, 92, 5, 'مطالعه عمیق با خلاصه‌نویسی نکات شکل‌ها', 'عالی، تداوم مرور شکل‌های کتاب درسی حفظ شود.', c1Id, isoTimestampOffset(-5, 16)],
        [student1Id, null, subChem, isoDateOffset(-5), 95, 32, 85, 4, 'حل تست‌های مضرب فرد فصل ۲', 'دقت در موازنه واکنش‌ها بسیار بهتر شده است.', c1Id, isoTimestampOffset(-4, 15)],
        [student1Id, null, subPhys, isoDateOffset(-4), 100, 28, 88, 4, 'مرور فرمول‌های حرکت شتاب ثابت', 'برای تست‌های نمودار سرعت-زمان تمرین اضافه انجام شود.', c1Id, isoTimestampOffset(-3, 17)],
        [student1Id, null, subEnglish, isoDateOffset(-3), 65, 22, 95, 5, '۲ ریدینگ زمان‌دار + مرور لغات درس ۲', null, null, null],
        [student1Id, s1Item1, subBio, isoDateOffset(-2), 125, 45, 100, 5, 'تکمیل کامل مبحث انتقال اطلاعات در نسل‌ها', 'عملکرد ۱۰۰ درصدی بسیار ارزشمند بود.', c1Id, isoTimestampOffset(-1, 14)],
        [student1Id, s1Item2, subChem, isoDateOffset(-1), 100, 30, 90, 4, 'تیتر کردن اسید قوی و باز ضعیف', null, null, null],
        [student1Id, s1Item3, subBio, isoDateOffset(0), 90, 35, 80, 5, 'بخشی از تست‌های ژنتیک انجام شد، مابقی شب تکمیل می‌شود.', null, null, null],

        [student2Id, null, subCalc, isoDateOffset(-4), 115, 38, 90, 4, 'تمرین‌های کتاب درسی و تست‌های پایه حد', 'روند رو به رشد بسیار مطلوب است.', c2Id, isoTimestampOffset(-3, 18)],
        [student2Id, null, subPhys, isoDateOffset(-2), 105, 30, 85, 4, 'حرکت دایره‌ای یکنواخت', null, null, null],
        [student2Id, s2Item1, subCalc, isoDateOffset(0), 110, 36, 92, 5, 'تکمیل ۹۲ درصد تست‌های زمان‌دار حد', null, null, null],

        [student3Id, null, subBio, isoDateOffset(-3), 85, 25, 82, 4, 'مطالعه نورون و پتانسیل عمل', 'نیاز به مرور مجدد نمودار پتانسیل عمل دارید.', c1Id, isoTimestampOffset(-2, 17)],
        [student3Id, s3Item1, subBio, isoDateOffset(0), 75, 24, 84, 4, 'مرور چشم و گوش', null, null, null],

        [student4Id, null, subPhil, isoDateOffset(-2), 80, 30, 88, 4, 'مرور تعاریف فلسفه یازدهم', 'تست‌های تحلیلی را در برنامه فردا قرار دهید.', c3Id, isoTimestampOffset(-1, 16)],
        [student4Id, s4Item1, subPhil, isoDateOffset(0), 85, 32, 90, 5, 'تسلط کامل بر اشکال قیاس', null, null, null],
      ];

      for (const l of studyLogsData) {
        await tx.query(
          `INSERT INTO study_logs (
            id, student_id, study_plan_item_id, subject_id, study_date,
            actual_minutes, completed_test_count, completion_percentage, quality_score,
            student_note, counselor_feedback, reviewed_by_user_id, reviewed_at
          ) VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz)`,
          [crypto.randomUUID(), ...l],
        );
      }

      // 7. Exams & Scores
      const exam1Id = crypto.randomUUID();
      const exam2Id = crypto.randomUUID();
      const exam3Id = crypto.randomUUID();
      const exam4Id = crypto.randomUUID();

      await tx.query(
        `INSERT INTO exams (
          id, academic_year_id, grade_level_id, title, exam_provider, exam_date, max_t_score, created_by_user_id
        ) VALUES
        ($1, $2, $3, 'آزمون جامع سنجش - مرحله اول پاییز', 'سنجش', $4::date, 10000, $5),
        ($6, $2, $3, 'آزمون آزمایشی قلم‌چی - مباحث نیم‌سال اول', 'قلم‌چی', $7::date, 10000, $5),
        ($8, $2, $9, 'آزمون تخصصی ریاضی و فیزیک گزینه دو', 'گزینه دو', $10::date, 10000, $11),
        ($12, $2, $13, 'آزمون جامع علوم انسانی - مرحله اول', 'سنجش', $14::date, 10000, $15)`,
        [
          exam1Id,
          academicYearId,
          g12Exp,
          isoDateOffset(-24),
          sup1Id,
          exam2Id,
          isoDateOffset(-9),
          exam3Id,
          g12Math,
          isoDateOffset(-7),
          c2Id,
          exam4Id,
          g12Hum,
          isoDateOffset(-5),
          c3Id,
        ],
      );

      const examScores = [
        // Student 1 - Exam 1 (overall + 3 subjects)
        [exam1Id, student1Id, null, 118, 22, 20, 69.17, 6420, 18, 840, false, 'عملکرد پایدار در شروع نیم‌سال', c1Id],
        [exam1Id, student1Id, subBio, 38, 6, 6, 72.00, 6680, 14, 710, false, 'تسلط مناسب در زیست گیاهی', c1Id],
        [exam1Id, student1Id, subChem, 24, 9, 2, 60.00, 6150, 26, 1290, false, 'دقت در سوالات محاسباتی افزایش یابد', c1Id],
        [exam1Id, student1Id, subPhys, 15, 11, 4, 37.78, 5410, 42, 2850, true, 'نیاز به افزایش تست زمان‌دار در دینامیک', c1Id],
        // Student 1 - Exam 2 (improved)
        [exam2Id, student1Id, null, 130, 18, 12, 76.25, 6890, 9, 430, false, 'رشد ۴۷۰ واحدی تراز نسبت به آزمون قبل', c1Id],
        [exam2Id, student1Id, subBio, 43, 4, 3, 83.33, 7180, 6, 290, false, 'جزو ۵ درصد برتر زیست', c1Id],
        [exam2Id, student1Id, subChem, 28, 5, 2, 75.24, 6790, 11, 560, false, 'بهبود چشمگیر در استوکیومتری', c1Id],
        [exam2Id, student1Id, subPhys, 19, 8, 3, 54.44, 6120, 21, 1420, false, 'رشد بیش از ۱۶ درصد در فیزیک', c1Id],
        // Student 3 - Exam 1 & 2
        [exam1Id, student3Id, null, 102, 26, 32, 58.33, 5940, 34, 2100, false, 'نیاز به تثبیت مباحث پایه', c1Id],
        [exam1Id, student3Id, subBio, 29, 10, 11, 51.33, 5780, 38, 2400, true, 'نکات شکل‌های زیست بیشتر مرور شود', c1Id],
        [exam2Id, student3Id, null, 110, 22, 28, 64.17, 6230, 24, 1580, false, 'رشد مناسب در زیست و شیمی', c1Id],
        // Student 2 - Exam 3
        [exam3Id, student2Id, null, 122, 16, 22, 72.92, 6740, 12, 510, false, 'تراز بسیار خوب در گروه ریاضی', c2Id],
        [exam3Id, student2Id, subCalc, 26, 4, 5, 70.48, 6820, 10, 490, false, 'تسلط بالا بر مشتق و حد', c2Id],
        [exam3Id, student2Id, subPhys, 24, 7, 4, 62.22, 6490, 17, 890, false, 'تست‌های نوسان با سرعت بیشتری حل شوند', c2Id],
        [exam3Id, student2Id, subGeom, 14, 9, 7, 36.67, 5580, 31, 2200, true, 'نقطه ضعف در هندسه تحلیلی نیاز به تمرین دارد', c2Id],
        // Student 4 - Exam 4
        [exam4Id, student4Id, null, 112, 20, 28, 65.83, 6310, 15, 760, false, 'عملکرد خوب در ادبیات و عربی', c3Id],
        [exam4Id, student4Id, subPhil, 19, 8, 3, 54.44, 6020, 22, 1150, true, 'تست‌های منطق و فلسفه دوازدهم تقویت شود', c3Id],
        [exam4Id, student4Id, subEcon, 22, 2, 1, 85.33, 7210, 4, 180, false, 'درصد ممتاز در اقتصاد', c3Id],
      ];

      for (const sc of examScores) {
        await tx.query(
          `INSERT INTO exam_scores (
            id, exam_id, student_id, subject_id, correct_count, wrong_count, blank_count,
            percentage, t_score, cohort_rank, national_rank, is_weak_subject, counselor_analysis, recorded_by_user_id
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [crypto.randomUUID(), ...sc],
        );
      }

      // 8. Counseling Interactions & Follow-Ups
      const interactionsData = [
        [
          student1Id,
          c1Id,
          guardian1Id,
          'parent_meeting',
          isoTimestampOffset(-6, 11),
          40,
          'جلسه ارزیابی نیم‌سال اول با حضور پدر دانش‌آموز؛ بررسی روند رشد تراز و برنامه‌ریزی دی‌ماه.',
          'پدر بسیار پیگیر است؛ فشار روانی امتحان نهایی مدیریت شود.',
          isoDateOffset(-2),
          isoTimestampOffset(-2, 9),
          'completed',
        ],
        [
          student1Id,
          c1Id,
          null,
          'in_person',
          isoTimestampOffset(-1, 14),
          35,
          'تحلیل کارنامه آزمون قلم‌چی و تنظیم برنامه فشرده ژنتیک و دینامیک.',
          'دانش‌آموز انگیزه بالایی دارد؛ کاهش خطای محاسباتی شیمی در دستور کار.',
          isoDateOffset(2),
          isoTimestampOffset(2, 10),
          'pending',
        ],
        [
          student2Id,
          c2Id,
          guardian2Id,
          'phone_call',
          isoTimestampOffset(-4, 16),
          20,
          'تماس پیگیری وضعیت مطالعه هندسه و هماهنگی ساعت مطالعه شبانه.',
          'مادر نگران ساعات خواب امیرحسین بود؛ ساعت ۲۳:۳۰ برای خواب تثبیت شد.',
          isoDateOffset(-1),
          isoTimestampOffset(-1, 11),
          'pending', // Overdue follow-up!
        ],
        [
          student3Id,
          c1Id,
          null,
          'online_video',
          isoTimestampOffset(-3, 17),
          30,
          'جلسه آنلاین رفع اشکال روش تست‌زنی زیست‌شناسی یازدهم.',
          'نیاز به اعتماد به نفس بیشتر سر جلسه آزمون.',
          isoDateOffset(-1),
          isoTimestampOffset(-1, 15),
          'pending', // Overdue follow-up!
        ],
        [
          student4Id,
          c3Id,
          guardian4Id,
          'parent_meeting',
          isoTimestampOffset(-2, 10),
          30,
          'بررسی کارنامه علوم انسانی و تعیین منابع کمک‌آموزشی فلسفه.',
          'والدین همکاری کامل با برنامه مشاور دارند.',
          isoDateOffset(5),
          isoTimestampOffset(5, 10),
          'pending',
        ],
      ];

      for (const ix of interactionsData) {
        await tx.query(
          `INSERT INTO interactions (
            id, student_id, counselor_user_id, guardian_id, channel, occurred_at,
            duration_minutes, summary, private_notes, follow_up_date, reminder_at, follow_up_status
          ) VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9, $10::date, $11::timestamptz, $12)`,
          [crypto.randomUUID(), ...ix],
        );
      }

      // 9. Notifications across roles
      const notificationsData = [
        [
          u('student1').id,
          'study_plan',
          'operations.notifications.titles.studyPlanPublished',
          {customTitle: 'برنامه هفتگی جمع‌بندی نیم‌سال اول منتشر شد', studentName: 'سارا رضایی'},
          '/planning',
          false,
        ],
        [
          u('student1').id,
          'exam',
          'operations.notifications.titles.examScoreRecorded',
          {customTitle: 'کارنامه آزمون آزمایشی قلم‌چی ثبت شد (تراز ۶۸۹۰)', studentName: 'سارا رضایی'},
          '/exams',
          false,
        ],
        [
          u('parent1').id,
          'payment_due',
          'operations.notifications.titles.invoiceCreated',
          {customTitle: 'سررسید قسط دوم شهریه سارا رضایی نزدیک است', invoiceNumber: 'INV-1405-002', totalDue: 35_000_000},
          '/finance',
          false,
        ],
        [
          u('parent2').id,
          'payment_due',
          'operations.notifications.titles.invoiceOverdue',
          {customTitle: 'فاکتور شماره INV-1405-005 سررسید گذشته است', invoiceNumber: 'INV-1405-005', totalDue: 40_000_000},
          '/finance',
          false,
        ],
        [
          c1Id,
          'follow_up',
          'operations.notifications.titles.followUpReminder',
          {customTitle: 'پیگیری معوق مشاوره آنلاین نازنین حسینی', studentName: 'نازنین حسینی'},
          '/counseling',
          false,
        ],
        [
          c2Id,
          'follow_up',
          'operations.notifications.titles.followUpReminder',
          {customTitle: 'پیگیری تماس تلفنی ولی امیرحسین محمدی', studentName: 'امیرحسین محمدی'},
          '/counseling',
          false,
        ],
        [
          adminUser.id,
          'announcement',
          'operations.notifications.titles.systemAnnouncement',
          {customTitle: 'گزارش جامع عملکرد نیم‌سال اول در مرکز گزارش‌ها آماده است'},
          '/counseling',
          true,
        ],
        [
          u('finance1').id,
          'payment_due',
          'operations.notifications.titles.paymentRecorded',
          {customTitle: '۱ فاکتور سررسید گذشته در سیستم نیاز به پیگیری دارد', invoiceNumber: 'INV-1405-005'},
          '/finance',
          false,
        ],
      ];

      for (const [recipientId, category, titleKey, payload, actionUrl, isRead] of notificationsData) {
        await tx.query(
          `INSERT INTO notifications (
            id, recipient_user_id, category, title_key, message_payload, action_url, is_read, read_at
          ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8::timestamptz)`,
          [
            crypto.randomUUID(),
            recipientId,
            category,
            titleKey,
            JSON.stringify(payload),
            actionUrl,
            isRead,
            isRead ? isoTimestampOffset(-1, 9) : null,
          ],
        );
      }

      // 10. Tuition Contracts, Invoices & Payments (strictly consistent with ledger checks)
      const finUserId = u('finance1').id;
      const ctr1Id = crypto.randomUUID();
      const ctr2Id = crypto.randomUUID();
      const ctr3Id = crypto.randomUUID();
      const ctr4Id = crypto.randomUUID();

      await tx.query(
        `INSERT INTO tuition_contracts (
          id, contract_number, student_id, academic_year_id, total_amount, discount_amount,
          currency_code, signed_date, status, created_by_user_id
        ) VALUES
        ($1, 'CNT-1405-001', $2, $3, 120000000, 10000000, 'IRR', $4::date, 'active', $5),
        ($6, 'CNT-1405-002', $7, $3, 110000000, 0, 'IRR', $8::date, 'active', $5),
        ($9, 'CNT-1405-003', $10, $3, 95000000, 5000000, 'IRR', $11::date, 'active', $5),
        ($12, 'CNT-1405-004', $13, $3, 90000000, 0, 'IRR', $14::date, 'active', $5)`,
        [
          ctr1Id,
          student1Id,
          academicYearId,
          isoDateOffset(-45),
          finUserId,
          ctr2Id,
          student2Id,
          isoDateOffset(-42),
          ctr3Id,
          student3Id,
          isoDateOffset(-35),
          ctr4Id,
          student4Id,
          isoDateOffset(-28),
        ],
      );

      const inv1Id = crypto.randomUUID();
      const inv2Id = crypto.randomUUID();
      const inv3Id = crypto.randomUUID();
      const inv4Id = crypto.randomUUID();
      const inv5Id = crypto.randomUUID();
      const inv6Id = crypto.randomUUID();
      const inv7Id = crypto.randomUUID();
      const inv8Id = crypto.randomUUID();

      await tx.query(
        `INSERT INTO invoices (
          id, invoice_number, contract_id, student_id, total_due, currency_code,
          issued_date, due_date, status, created_by_user_id
        ) VALUES
        ($1, 'INV-1405-001', $2, $3, 40000000, 'IRR', $4::date, $5::date, 'paid', $6),
        ($7, 'INV-1405-002', $2, $3, 35000000, 'IRR', $8::date, $9::date, 'partial', $6),
        ($10, 'INV-1405-003', $2, $3, 35000000, 'IRR', $11::date, $12::date, 'unpaid', $6),
        ($13, 'INV-1405-004', $14, $15, 50000000, 'IRR', $4::date, $5::date, 'paid', $6),
        ($16, 'INV-1405-005', $14, $15, 40000000, 'IRR', $17::date, $18::date, 'unpaid', $6),
        ($19, 'INV-1405-006', $20, $21, 45000000, 'IRR', $8::date, $9::date, 'paid', $6),
        ($22, 'INV-1405-007', $20, $21, 45000000, 'IRR', $11::date, $12::date, 'unpaid', $6),
        ($23, 'INV-1405-008', $24, $25, 45000000, 'IRR', $8::date, $9::date, 'partial', $6)`,
        [
          inv1Id, ctr1Id, student1Id, isoDateOffset(-45), isoDateOffset(-35), finUserId,
          inv2Id, isoDateOffset(-15), isoDateOffset(15),
          inv3Id, isoDateOffset(-2), isoDateOffset(45),
          inv4Id, ctr2Id, student2Id,
          inv5Id, isoDateOffset(-30), isoDateOffset(-8), // Overdue (due_date < today, status='unpaid')
          inv6Id, ctr3Id, student3Id,
          inv7Id,
          inv8Id, ctr4Id, student4Id,
        ],
      );

      await tx.query(
        `INSERT INTO payments (
          id, invoice_id, amount_paid, currency_code, payment_method, tracking_code, status, paid_at, recorded_by_user_id, notes
        ) VALUES
        ($1, $2, 40000000, 'IRR', 'bank_transfer', 'TRK-1405-1001', 'confirmed', $3::timestamptz, $4, 'تسویه قسط اول شهریه سارا رضایی'),
        ($5, $6, 20000000, 'IRR', 'card_to_card', 'TRK-1405-1002', 'confirmed', $7::timestamptz, $4, 'پیش‌پرداخت قسط دوم'),
        ($8, $9, 50000000, 'IRR', 'pos', 'TRK-1405-1003', 'confirmed', $10::timestamptz, $4, 'پرداخت حضوری با کارتخوان'),
        ($11, $12, 45000000, 'IRR', 'gateway', 'TRK-1405-1004', 'confirmed', $13::timestamptz, $4, 'پرداخت آنلاین درگاه بانکی'),
        ($14, $15, 25000000, 'IRR', 'cash', 'TRK-1405-1005', 'confirmed', $16::timestamptz, $4, 'پرداخت نقدی قسط اول کیانوش صادقی')`,
        [
          crypto.randomUUID(), inv1Id, isoTimestampOffset(-36, 11), finUserId,
          crypto.randomUUID(), inv2Id, isoTimestampOffset(-4, 13),
          crypto.randomUUID(), inv4Id, isoTimestampOffset(-34, 12),
          crypto.randomUUID(), inv6Id, isoTimestampOffset(-12, 10),
          crypto.randomUUID(), inv8Id, isoTimestampOffset(-5, 14),
        ],
      );

      // 11. PostgreSQL Audit Logs
      const pgAudits = [
        [adminUser.id, 'student.enrolled', 'students', student1Id, {studentCode: 'STU-1405-01'}],
        [adminUser.id, 'counselor.assigned', 'counselor_assignments', student1Id, {counselorUsername: 'counselor1'}],
        [c1Id, 'study_plan.created', 'study_plans', plan1CurrId, {studentId: student1Id}],
        [sup1Id, 'exam.created', 'exams', exam1Id, {title: 'آزمون جامع سنجش'}],
        [finUserId, 'finance.contract_created', 'tuition_contracts', ctr1Id, {contractNumber: 'CNT-1405-001'}],
        [finUserId, 'finance.payment_recorded', 'payments', inv1Id, {trackingCode: 'TRK-1405-1001', amountPaid: 40000000}],
      ] as const;

      for (const [actorId, action, targetEntity, targetRecordId, metadata] of pgAudits) {
        await tx.query(
          `INSERT INTO audit_logs (
            actor_user_id, action, target_entity, target_record_id, correlation_id, ip_address, metadata
          ) VALUES ($1, $2, $3, $4, $5, '127.0.0.1', $6::jsonb)`,
          [
            actorId,
            action,
            targetEntity,
            targetRecordId,
            crypto.randomUUID(),
            JSON.stringify(metadata),
          ],
        );
      }
    },
  );

  return {seeded: true, userCount: createdUsers.size};
}
