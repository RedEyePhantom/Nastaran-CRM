import {render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import App from '../src/App';
import {t} from '../src/lib/i18n';
import type {
  AdminActivityEvent,
  AdminAssignmentItem,
  AdminCatalogs,
  AdminCounselorItem,
  AdminDashboardData,
  AdminStudentHistory,
  AdminStudentItem,
  AuthenticatedUser,
} from '../src/types/foundation';

describe('NASTARAN CRM Phase 4 Administrative Modules UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createMockAdminBackend(options?: {failDashboardOnce?: boolean}) {
    let failDash = options?.failDashboardOnce ?? false;

    const catalogs: AdminCatalogs = {
      academicYears: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          code: '1405-1406',
          startDate: '2026-09-23',
          endDate: '2027-06-21',
          isActive: true,
        },
      ],
      gradeLevels: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          code: 'grade_12_exp',
          track: 'experimental_science',
          sortOrder: 1,
        },
        {
          id: '33333333-3333-4333-8333-333333333333',
          code: 'grade_11_math',
          track: 'math_physics',
          sortOrder: 2,
        },
      ],
    };

    const staffUsers: AuthenticatedUser[] = [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        username: 'execadmin',
        phone: '09120000001',
        firstName: 'Parisa',
        lastName: 'Farhadi',
        role: 'admin',
        status: 'active',
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        username: 'cns_maryam',
        phone: '09120000002',
        firstName: 'Maryam',
        lastName: 'Kazemi',
        role: 'counselor',
        status: 'active',
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: new Date().toISOString(),
      },
    ];

    const counselors: AdminCounselorItem[] = [
      {
        userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        firstName: 'Maryam',
        lastName: 'Kazemi',
        username: 'cns_maryam',
        phone: '09120000002',
        status: 'active',
        nationalId: '0011223344',
        specialtyTrack: 'experimental_science',
        maxCapacity: 20,
        bio: null,
        activeStudentCount: 1,
        createdAt: new Date().toISOString(),
      },
    ];

    const students: AdminStudentItem[] = [
      {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        userId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        studentCode: 'STU-1405-010',
        firstName: 'Amirhossein',
        lastName: 'Rezaei',
        username: 'stu_amir',
        phone: '09120000010',
        accountStatus: 'active',
        academicYearId: catalogs.academicYears[0].id,
        academicYearCode: '1405-1406',
        gradeLevelId: catalogs.gradeLevels[0].id,
        gradeLevelCode: 'grade_12_exp',
        track: 'experimental_science',
        schoolName: 'Shahid Beheshti',
        targetMajor: 'Medicine',
        enrollmentStatus: 'active',
        dailyStudyGoalMinutes: 400,
        enrollmentDate: '2026-09-25',
        counselorUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        counselorName: 'Maryam Kazemi',
        guardianName: 'Nasser Rezaei',
        guardianPhone: '09120000011',
        guardianRelationship: 'father',
      },
    ];

    const assignments: AdminAssignmentItem[] = [
      {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        studentId: students[0].id,
        studentCode: students[0].studentCode,
        studentName: 'Amirhossein Rezaei',
        counselorUserId: counselors[0].userId,
        counselorName: 'Maryam Kazemi',
        assignedByName: 'Parisa Farhadi',
        assignedAt: new Date().toISOString(),
        unassignedAt: null,
        isActive: true,
        notes: 'Initial placement',
      },
    ];

    const activity: AdminActivityEvent[] = [
      {
        id: 'act-1',
        actorUserId: staffUsers[0].id,
        actorName: 'Parisa Farhadi',
        actorRole: 'admin',
        action: 'student.enrolled',
        targetEntity: 'students',
        targetRecordId: students[0].id,
        correlationId: 'corr-12345678',
        ipAddress: '127.0.0.1',
        metadata: {studentCode: 'STU-1405-010'},
        createdAt: new Date().toISOString(),
        source: 'postgres',
      },
      {
        id: 'act-2',
        actorUserId: staffUsers[0].id,
        actorName: 'Parisa Farhadi',
        actorRole: 'admin',
        action: 'auth.login.success',
        targetEntity: 'users',
        targetRecordId: staffUsers[0].id,
        correlationId: 'corr-87654321',
        ipAddress: '127.0.0.1',
        metadata: {username: 'execadmin'},
        createdAt: new Date().toISOString(),
        source: 'auth',
      },
    ];

    const buildDashboard = (): AdminDashboardData => ({
      students: {
        total: students.length,
        active: students.filter((s) => s.enrollmentStatus === 'active').length,
        paused: students.filter((s) => s.enrollmentStatus === 'paused').length,
        graduated: 0,
        withdrawn: 0,
        unassigned: students.filter(
          (s) => s.enrollmentStatus === 'active' && !s.counselorUserId,
        ).length,
      },
      counselors: {
        total: counselors.length,
        active: counselors.filter((c) => c.status === 'active').length,
        totalCapacity: counselors.reduce((acc, c) => acc + c.maxCapacity, 0),
        assignedCount: assignments.filter((a) => a.isActive).length,
        utilizationPercent: 5,
        items: counselors.map((c) => ({
          userId: c.userId,
          fullName: `${c.firstName} ${c.lastName}`,
          status: c.status,
          specialtyTrack: c.specialtyTrack,
          maxCapacity: c.maxCapacity,
          activeCount: c.activeStudentCount,
        })),
      },
      staff: {
        total: staffUsers.length,
        active: staffUsers.length,
        suspended: 0,
        locked: 0,
        byRole: {admin: 1, counselor: 1},
      },
      recentAssignments: assignments.map((a) => ({
        id: a.id,
        studentId: a.studentId,
        studentCode: a.studentCode,
        studentName: a.studentName,
        counselorName: a.counselorName,
        assignedAt: a.assignedAt,
        isActive: a.isActive,
      })),
      recentActivity: activity,
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const jsonBody =
        typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

      if (url.endsWith('/api/auth/bootstrap-status')) {
        return new Response(
          JSON.stringify({needsSetup: false, passcodeRequired: false}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/auth/login')) {
        return new Response(
          JSON.stringify({
            accessToken: 'admin-test-token',
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            theme: 'admin',
            permissions: ['audit:read', 'students:manage', 'users:manage'],
            user: staffUsers[0],
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/admin/dashboard')) {
        if (failDash) {
          failDash = false;
          return new Response(
            JSON.stringify({errorCode: 'INTERNAL_ERROR'}),
            {status: 500, headers: {'Content-Type': 'application/json'}},
          );
        }
        return new Response(JSON.stringify(buildDashboard()), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.endsWith('/api/admin/catalogs')) {
        return new Response(JSON.stringify(catalogs), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.endsWith('/api/admin/students') && method === 'GET') {
        return new Response(JSON.stringify({students}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.endsWith('/api/admin/students') && method === 'POST') {
        const grade =
          catalogs.gradeLevels.find((g) => g.id === jsonBody.gradeLevelId) ??
          catalogs.gradeLevels[0];
        const created: AdminStudentItem = {
          id: '99999999-9999-4999-8999-999999999999',
          userId: '88888888-8888-4888-8888-888888888888',
          studentCode: jsonBody.studentCode,
          firstName: jsonBody.firstName,
          lastName: jsonBody.lastName,
          username: jsonBody.username,
          phone: jsonBody.phone,
          accountStatus: 'active',
          academicYearId: jsonBody.academicYearId,
          academicYearCode: '1405-1406',
          gradeLevelId: grade.id,
          gradeLevelCode: grade.code,
          track: grade.track,
          schoolName: jsonBody.schoolName ?? null,
          targetMajor: jsonBody.targetMajor ?? null,
          enrollmentStatus: 'active',
          dailyStudyGoalMinutes: jsonBody.dailyStudyGoalMinutes ?? 360,
          enrollmentDate: '2026-10-01',
          counselorUserId: null,
          counselorName: null,
          guardianName: null,
          guardianPhone: null,
          guardianRelationship: null,
        };
        students.unshift(created);
        return new Response(JSON.stringify({student: created}), {
          status: 201,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.includes('/api/admin/students/') && url.endsWith('/history')) {
        const target = students[0];
        const history: AdminStudentHistory = {
          student: {
            id: target.id,
            userId: target.userId,
            studentCode: target.studentCode,
            firstName: target.firstName,
            lastName: target.lastName,
            username: target.username,
            phone: target.phone,
            accountStatus: target.accountStatus,
            academicYearCode: target.academicYearCode,
            gradeLevelCode: target.gradeLevelCode,
            track: target.track,
            schoolName: target.schoolName,
            targetMajor: target.targetMajor,
            enrollmentStatus: target.enrollmentStatus,
            dailyStudyGoalMinutes: target.dailyStudyGoalMinutes,
            enrollmentDate: target.enrollmentDate,
            createdAt: new Date().toISOString(),
          },
          guardians: [
            {
              guardianId: 'g-1',
              fullName: 'Nasser Rezaei',
              phone: '09120000011',
              relationshipType: 'father',
              canViewFinance: true,
              occupation: 'Physician',
            },
          ],
          assignments: [
            {
              id: assignments[0].id,
              counselorUserId: counselors[0].userId,
              counselorName: 'Maryam Kazemi',
              assignedByName: 'Parisa Farhadi',
              assignedAt: assignments[0].assignedAt,
              unassignedAt: null,
              isActive: true,
              notes: 'Initial placement',
            },
          ],
          metrics: {
            studyPlansCount: 2,
            studyLogsCount: 14,
            examScoresCount: 3,
            interactionsCount: 4,
          },
          timeline: [
            {
              id: 't-1',
              action: 'student.enrolled',
              actorName: 'Parisa Farhadi',
              createdAt: new Date().toISOString(),
              details: 'STU-1405-010',
            },
          ],
        };
        return new Response(JSON.stringify(history), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.endsWith('/api/admin/counselors') && method === 'GET') {
        return new Response(JSON.stringify({counselors}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.endsWith('/api/admin/counselors') && method === 'POST') {
        const added: AdminCounselorItem = {
          userId: '77777777-7777-4777-8777-777777777777',
          firstName: jsonBody.firstName,
          lastName: jsonBody.lastName,
          username: jsonBody.username,
          phone: jsonBody.phone,
          status: 'active',
          nationalId: jsonBody.nationalId ?? null,
          specialtyTrack: jsonBody.specialtyTrack,
          maxCapacity: jsonBody.maxCapacity,
          bio: jsonBody.bio ?? null,
          activeStudentCount: 0,
          createdAt: new Date().toISOString(),
        };
        counselors.push(added);
        return new Response(JSON.stringify({counselor: added}), {
          status: 201,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.endsWith('/api/admin/assignments') && method === 'GET') {
        return new Response(JSON.stringify({assignments}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.endsWith('/unassign') && method === 'POST') {
        students[0].counselorUserId = null;
        students[0].counselorName = null;
        assignments[0].isActive = false;
        assignments[0].unassignedAt = new Date().toISOString();
        return new Response(
          JSON.stringify({unassigned: true, assignmentId: assignments[0].id}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/users') && method === 'GET') {
        return new Response(JSON.stringify({users: staffUsers}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.includes('/api/admin/staff/') && method === 'PATCH') {
        const id = url.split('/').pop();
        const user = staffUsers.find((u) => u.id === id);
        if (user) {
          user.firstName = jsonBody.firstName;
          user.lastName = jsonBody.lastName;
          user.phone = jsonBody.phone;
        }
        return new Response(JSON.stringify({user}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.includes('/api/admin/activity')) {
        const parsedUrl = new URL(url, 'http://localhost');
        const category = parsedUrl.searchParams.get('category') ?? 'all';
        const filtered =
          category === 'student'
            ? activity.filter((e) => e.action.startsWith('student.'))
            : activity;
        return new Response(JSON.stringify({events: filtered}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      return new Response(JSON.stringify({}), {status: 404});
    });
  }

  async function loginAsAdmin() {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {name: t('auth.form.title')}),
      ).toBeInTheDocument();
    });

    await user.type(
      screen.getByLabelText(new RegExp(t('auth.form.identifierLabel')), {
        selector: 'input',
      }),
      'execadmin',
    );
    await user.type(
      screen.getByLabelText(new RegExp(t('auth.form.passwordLabel')), {
        selector: 'input',
      }),
      'AdminPassword!123',
    );
    await user.click(screen.getByRole('button', {name: t('auth.form.submit')}));
    return user;
  }

  it('recovers from dashboard error state on retry and navigates across student, counselor, staff, and activity workflows', async () => {
    createMockAdminBackend({failDashboardOnce: true});
    const user = await loginAsAdmin();

    // Error state appears first, then Retry recovers into Management Dashboard
    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('actions.retry')}),
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', {name: t('actions.retry')}));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {name: t('management.dashboard.title')}),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Maryam Kazemi')).toBeInTheDocument();

    // Navigate to Students Management and test enroll + validation + history modal
    await user.click(
      screen.getByRole('button', {name: t('navigation.nav.students')}),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('heading', {name: t('management.students.title')}),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Amirhossein Rezaei')).toBeInTheDocument();

    // Open Enroll Student modal
    await user.click(
      screen.getByRole('button', {name: t('management.students.enrollButton')}),
    );
    const enrollDialog = screen.getByRole('dialog', {
      name: t('management.students.enrollModalTitle'),
    });

    const matchLabel = (key: string) => (_: string, element: Element | null) => {
      if (!element || element.tagName !== 'INPUT') return false;
      const id = element.getAttribute('id');
      if (!id) return false;
      const labelEl = enrollDialog.querySelector(`label[for="${id}"]`);
      const primarySpan = labelEl?.querySelector('span');
      return primarySpan?.textContent?.trim() === t(key);
    };

    await user.type(
      within(enrollDialog).getByLabelText(
        matchLabel('workspace.accounts.firstNameLabel'),
      ),
      'Kiana',
    );
    await user.type(
      within(enrollDialog).getByLabelText(
        matchLabel('workspace.accounts.lastNameLabel'),
      ),
      'Shirazi',
    );
    await user.type(
      within(enrollDialog).getByLabelText(
        matchLabel('workspace.accounts.usernameLabel'),
      ),
      'stu_kiana',
    );
    await user.type(
      within(enrollDialog).getByLabelText(
        matchLabel('workspace.accounts.phoneLabel'),
      ),
      '09120004444',
    );
    await user.type(
      within(enrollDialog).getByLabelText(
        matchLabel('workspace.accounts.passwordLabel'),
      ),
      'StrongPass!1',
    );
    await user.type(
      within(enrollDialog).getByLabelText(
        matchLabel('management.students.studentCodeLabel'),
      ),
      'STU-1405-099',
    );
    await user.click(
      within(enrollDialog).getByRole('button', {name: t('actions.save')}),
    );

    await waitFor(() => {
      expect(screen.getByText('Kiana Shirazi')).toBeInTheDocument();
    });

    // Open Student History modal
    const historyButtons = screen.getAllByRole('button', {
      name: t('management.students.historyButton'),
    });
    await user.click(historyButtons[0]);
    const historyDialog = await screen.findByRole('dialog', {
      name: t('management.history.modalTitle'),
    });
    expect(within(historyDialog).getByText(/Nasser Rezaei/)).toBeInTheDocument();
    await user.click(
      within(historyDialog).getByRole('button', {name: t('actions.close')}),
    );

    // Navigate to Counselors & Assignments
    await user.click(
      screen.getByRole('button', {name: t('navigation.nav.counselors')}),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('heading', {name: t('management.counselors.title')}),
      ).toBeInTheDocument();
    });

    // Switch to Assignments tab and trigger Unassign confirm
    await user.click(
      screen.getByRole('button', {
        name: t('management.counselors.tabAssignments'),
      }),
    );
    const unassignButtons = await screen.findAllByRole('button', {
      name: t('management.counselors.unassignButton'),
    });
    await user.click(unassignButtons[0]);
    const confirmDialog = await screen.findByRole('dialog', {
      name: t('management.counselors.assignments.unassignConfirmTitle'),
    });
    await user.click(
      within(confirmDialog).getByRole('button', {
        name: t('management.counselors.unassignButton'),
      }),
    );
    await waitFor(() => {
      expect(
        screen.getByText(t('management.students.unassignedLabel')),
      ).toBeInTheDocument();
    });

    // Navigate to Staff Management and edit staff identity
    await user.click(
      screen.getByRole('button', {name: t('navigation.nav.staff')}),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('heading', {name: t('workspace.accounts.pageTitle')}),
      ).toBeInTheDocument();
    });
    const staffEditButtons = screen.getAllByRole('button', {
      name: t('management.staff.editButton'),
    });
    await user.click(staffEditButtons[0]);
    const editStaffDialog = await screen.findByRole('dialog', {
      name: t('management.staff.editModalTitle'),
    });
    const editPhoneInput = within(editStaffDialog).getByLabelText(
      new RegExp(t('workspace.accounts.phoneLabel')),
    );
    await user.clear(editPhoneInput);
    await user.type(editPhoneInput, '09128887766');
    await user.click(
      within(editStaffDialog).getByRole('button', {name: t('actions.save')}),
    );
    await waitFor(() => {
      expect(screen.getByText('09128887766')).toBeInTheDocument();
    });

    // Navigate to Activity Monitoring and filter by Student events
    await user.click(
      screen.getByRole('button', {name: t('navigation.nav.settings')}),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('heading', {name: t('management.activity.title')}),
      ).toBeInTheDocument();
    });

    const mainArea = screen.getByRole('main');
    await user.click(
      within(mainArea).getByRole('button', {
        name: t('management.activity.categoryStudent'),
      }),
    );
    await waitFor(() => {
      expect(
        screen.queryByText(t('management.activity.actionsMap.auth.login.success')),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.getByText(t('management.activity.actionsMap.student.enrolled')),
    ).toBeInTheDocument();

    // Open Event Details inspection dialog
    await user.click(
      within(mainArea).getByRole('button', {name: t('actions.viewDetails')}),
    );
    expect(
      await screen.findByRole('dialog', {
        name: t('management.activity.detailsModalTitle'),
      }),
    ).toBeInTheDocument();
  });
});
