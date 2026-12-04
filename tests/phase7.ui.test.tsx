import {render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import App from '../src/App';
import {t} from '../src/lib/i18n';
import type {
  AuthenticatedUser,
  ParentPortalResponse,
  PlatformNotification,
  StudentPortalResponse,
} from '../src/types/foundation';

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

describe('NASTARAN CRM Phase 7 Student & Parent Portals UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupPortalMockBackend(role: 'student' | 'parent') {
    const todayIso = new Date().toISOString().slice(0, 10);
    const student1Id = '11111111-1111-4111-8111-111111111111';
    const student2Id = '22222222-2222-4222-8222-222222222222';
    const subjectId = '33333333-3333-4333-8333-333333333333';

    const user: AuthenticatedUser =
      role === 'student'
        ? {
            id: '44444444-4444-4444-8444-444444444444',
            username: 'stu_sara',
            phone: '09120000010',
            firstName: 'Sara',
            lastName: 'Karimi',
            role: 'student',
            status: 'active',
            failedLoginCount: 0,
            lockedUntil: null,
            lastLoginAt: null,
            createdAt: new Date().toISOString(),
          }
        : {
            id: '55555555-5555-4555-8555-555555555555',
            username: 'par_majid',
            phone: '09120000011',
            firstName: 'Majid',
            lastName: 'Karimi',
            role: 'parent',
            status: 'active',
            failedLoginCount: 0,
            lockedUntil: null,
            lastLoginAt: null,
            createdAt: new Date().toISOString(),
          };

    const notifications: PlatformNotification[] = [
      {
        id: '66666666-6666-4666-8666-666666666661',
        category: 'study_plan',
        titleKey: 'education.notifications.planPublished',
        messagePayload: {planTitle: 'Week 7 Plan'},
        actionUrl: '/planning',
        isRead: false,
        readAt: null,
        createdAt: new Date().toISOString(),
      },
    ];

    const studentPortalState: StudentPortalResponse = {
      todayIso,
      profile: {
        studentId: student1Id,
        studentCode: 'STU-701',
        firstName: 'Sara',
        lastName: 'Karimi',
        gradeLevelCode: 'grade_12_exp',
        track: 'experimental_science',
        academicYearCode: '1405-1406',
        schoolName: 'Farzanegan High School',
        targetMajor: 'Medicine',
        enrollmentStatus: 'active',
        dailyStudyGoalMinutes: 120,
        counselorName: 'Maryam Kazemi',
      },
      activePlan: {
        id: '77777777-7777-4777-8777-777777777771',
        title: 'Week 7 Focus Plan',
        weekStartDate: todayIso,
        weekEndDate: todayIso,
        status: 'published',
        counselorNotes: 'Complete physics timed set before evening review.',
      },
      todaySchedule: [
        {
          id: '88888888-8888-4888-8888-888888888881',
          studyPlanId: '77777777-7777-4777-8777-777777777771',
          planTitle: 'Week 7 Focus Plan',
          subjectId,
          subjectCode: 'physics',
          scheduledDate: todayIso,
          topic: 'Optics & Waves Practice',
          plannedMinutes: 120,
          plannedTestCount: 30,
          priority: 'high',
          loggedMinutes: 0,
          loggedTestCount: 0,
          completionPercentage: 0,
        },
      ],
      upcomingSchedule: [],
      fallbackSchedule: [],
      subjects: [
        {
          id: subjectId,
          code: 'physics',
          track: 'experimental_science',
          isSpecialized: true,
        },
      ],
      studySummary: {
        totalLogs: 1,
        todayMinutes: 0,
        totalMinutesLast14Days: 90,
        totalMinutesAllTime: 90,
        totalPlannedMinutes: 120,
        totalTestsLast14Days: 25,
        averageCompletionPercentage: 85,
        averageQualityScore: 4,
        adherencePercentage: 75,
        reviewedCount: 1,
        studyStreakDays: 1,
      },
      studySeries: [
        {
          date: todayIso,
          actualMinutes: 90,
          plannedMinutes: 120,
          averageCompletionPercentage: 85,
          completedTestCount: 25,
        },
      ],
      recentStudyLogs: [
        {
          id: '99999999-9999-4999-8999-999999999991',
          studyPlanItemId: null,
          planItemTopic: null,
          plannedMinutes: null,
          subjectId,
          subjectCode: 'physics',
          studyDate: todayIso,
          actualMinutes: 90,
          completedTestCount: 25,
          completionPercentage: 85,
          qualityScore: 4,
          studentNote: 'Focused study block',
          counselorFeedback: 'Strong timing in physics sets',
          reviewedByName: 'Maryam Kazemi',
          reviewedAt: new Date().toISOString(),
        },
      ],
      examSummary: {
        examsTakenCount: 1,
        latestOverallPercentage: 74,
        bestTScore: 6700,
        averagePercentage: 74,
        weakSubjectsCount: 0,
      },
      examTrend: [
        {
          examId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          examTitle: 'Mock Exam 1',
          examProvider: 'Ghalamchi',
          examDate: todayIso,
          overallPercentage: 74,
          tScore: 6700,
          cohortRank: 20,
          nationalRank: 500,
          subjectCount: 1,
          weakSubjectCount: 0,
        },
      ],
      subjectBreakdown: [
        {
          subjectId,
          subjectCode: 'physics',
          latestPercentage: 74,
          previousPercentage: null,
          deltaPercentage: null,
          averagePercentage: 74,
          bestPercentage: 74,
          latestTScore: 6700,
          examCount: 1,
          isWeakLatest: false,
          totalStudyMinutes: 90,
        },
      ],
      recentExamScores: [
        {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          examId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          examTitle: 'Mock Exam 1',
          examProvider: 'Ghalamchi',
          examDate: todayIso,
          maxTScore: 10000,
          studentId: student1Id,
          subjectId,
          subjectCode: 'physics',
          correctCount: 22,
          wrongCount: 4,
          blankCount: 4,
          percentage: 74,
          tScore: 6700,
          cohortRank: 20,
          nationalRank: 500,
          isWeakSubject: false,
          counselorAnalysis: 'Accurate calculations',
        },
      ],
      achievements: [
        {
          code: 'firstStudyLog',
          category: 'consistency',
          currentValue: 1,
          targetValue: 1,
          unlocked: true,
          progressPercentage: 100,
        },
        {
          code: 'dailyGoalMaster',
          category: 'goal',
          currentValue: 0,
          targetValue: 120,
          unlocked: false,
          progressPercentage: 0,
        },
      ],
      notifications,
      unreadNotificationCount: 1,
    };

    const child1Profile = {
      studentId: student1Id,
      studentCode: 'STU-701',
      firstName: 'Sara',
      lastName: 'Karimi',
      gradeLevelCode: 'grade_12_exp',
      track: 'experimental_science' as const,
      academicYearCode: '1405-1406',
      schoolName: 'Farzanegan High School',
      targetMajor: 'Medicine',
      enrollmentStatus: 'active' as const,
      dailyStudyGoalMinutes: 120,
      relationshipType: 'father' as const,
      isPrimaryContact: true,
      canViewFinance: true,
      counselorName: 'Maryam Kazemi',
    };

    const child2Profile = {
      studentId: student2Id,
      studentCode: 'STU-702',
      firstName: 'Parsa',
      lastName: 'Karimi',
      gradeLevelCode: 'grade_11_math',
      track: 'math_physics' as const,
      academicYearCode: '1405-1406',
      schoolName: 'Allameh Helli',
      targetMajor: 'Computer Engineering',
      enrollmentStatus: 'active' as const,
      dailyStudyGoalMinutes: 180,
      relationshipType: 'father' as const,
      isPrimaryContact: false,
      canViewFinance: false,
      counselorName: 'Maryam Kazemi',
    };

    const postedPayloads: Array<Record<string, unknown>> = [];

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = resolveRequestUrl(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        const body =
          typeof init?.body === 'string' && init.body.length > 0
            ? JSON.parse(init.body)
            : {};

        if (url.endsWith('/api/auth/bootstrap-status') && method === 'GET') {
          return new Response(
            JSON.stringify({needsSetup: false, passcodeRequired: false}),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }

        if (url.endsWith('/api/auth/login') && method === 'POST') {
          return new Response(
            JSON.stringify({
              accessToken: 'phase7-test-token',
              expiresAt: new Date(Date.now() + 3600000).toISOString(),
              theme: role,
              user,
              permissions: [],
            }),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }

        if (url.endsWith('/api/operations/notifications') && method === 'GET') {
          return new Response(
            JSON.stringify({
              notifications,
              unreadCount: notifications.filter((n) => !n.isRead).length,
            }),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }

        if (
          url.endsWith('/api/operations/notifications/read-all') &&
          method === 'POST'
        ) {
          for (const n of notifications) {
            n.isRead = true;
          }
          return new Response(JSON.stringify({markedCount: 1}), {
            status: 200,
            headers: {'Content-Type': 'application/json'},
          });
        }

        if (url.endsWith('/api/portals/student') && method === 'GET') {
          return new Response(JSON.stringify(studentPortalState), {
            status: 200,
            headers: {'Content-Type': 'application/json'},
          });
        }

        if (url.endsWith('/api/education/study-logs') && method === 'POST') {
          postedPayloads.push(body);
          studentPortalState.studySummary.todayMinutes += Number(body.actualMinutes);
          studentPortalState.studySummary.totalLogs += 1;
          studentPortalState.todaySchedule[0].loggedMinutes += Number(
            body.actualMinutes,
          );
          studentPortalState.todaySchedule[0].completionPercentage = Number(
            body.completionPercentage,
          );
          const dailyGoalAch = studentPortalState.achievements.find(
            (a) => a.code === 'dailyGoalMaster',
          );
          if (dailyGoalAch && studentPortalState.studySummary.todayMinutes >= 120) {
            dailyGoalAch.currentValue = 120;
            dailyGoalAch.unlocked = true;
            dailyGoalAch.progressPercentage = 100;
          }
          return new Response(
            JSON.stringify({
              log: {
                id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
                studentId: student1Id,
                actualMinutes: body.actualMinutes,
                completionPercentage: body.completionPercentage,
              },
            }),
            {status: 201, headers: {'Content-Type': 'application/json'}},
          );
        }

        if (url.includes('/api/portals/parent') && method === 'GET') {
          const isChild2 = url.includes(student2Id);
          const selected = isChild2 ? child2Profile : child1Profile;
          const payload: ParentPortalResponse = {
            todayIso,
            linkedChildren: [child1Profile, child2Profile],
            childProfile: selected,
            studySummary: studentPortalState.studySummary,
            studySeries: studentPortalState.studySeries,
            recentStudyLogs: studentPortalState.recentStudyLogs,
            examSummary: studentPortalState.examSummary,
            examTrend: studentPortalState.examTrend,
            subjectBreakdown: studentPortalState.subjectBreakdown,
            recentExamScores: studentPortalState.recentExamScores,
            counselingUpdates: [
              {
                id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
                channel: 'parent_meeting',
                occurredAt: new Date().toISOString(),
                durationMinutes: 30,
                summary: 'Reviewed physics timeline and weekly test focus.',
                counselorName: 'Maryam Kazemi',
                guardianName: 'Majid Karimi',
                followUpDate: todayIso,
                followUpStatus: 'pending',
                isOverdue: false,
              },
            ],
            financeSummary: selected.canViewFinance
              ? {
                  totalInvoiced: 50000000,
                  totalPaid: 20000000,
                  outstandingBalance: 30000000,
                  overdueAmount: 0,
                  overdueInvoicesCount: 0,
                  nextDueDate: todayIso,
                }
              : null,
            notifications,
            unreadNotificationCount: notifications.filter((n) => !n.isRead)
              .length,
          };
          return new Response(JSON.stringify(payload), {
            status: 200,
            headers: {'Content-Type': 'application/json'},
          });
        }

        return new Response(JSON.stringify({errorCode: 'NOT_FOUND'}), {
          status: 404,
        });
      });

    return {fetchSpy, postedPayloads, student2Id};
  }

  async function loginViaForm(
    user: ReturnType<typeof userEvent.setup>,
    identifier: string,
  ) {
    render(<App />);
    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('auth.form.submit')}),
      ).toBeInTheDocument();
    });
    await user.type(
      screen.getByLabelText(t('auth.form.identifierLabel'), {
        exact: false,
        selector: 'input',
      }),
      identifier,
    );
    await user.type(
      screen.getByLabelText(t('auth.form.passwordLabel'), {
        exact: false,
        selector: 'input',
      }),
      'StrongPassword!123',
    );
    await user.click(
      screen.getByRole('button', {name: t('auth.form.submit')}),
    );
  }

  it('renders student portal with student theme, schedule quick-log submission, achievements, and notifications', async () => {
    const {postedPayloads} = setupPortalMockBackend('student');
    const user = userEvent.setup();
    await loginViaForm(user, 'stu_sara');

    await waitFor(() => {
      expect(
        screen.getByText(
          t('portals.student.greetingTitle', {name: 'Sara Karimi'}),
        ),
      ).toBeInTheDocument();
    });

    expect(document.documentElement.getAttribute('data-theme')).toBe('student');
    expect(screen.getByText(/Optics & Waves Practice/)).toBeInTheDocument();
    expect(
      screen.getByText(t('portals.achievements.firstStudyLog.title')),
    ).toBeInTheDocument();
    expect(
      screen.getByText(t('portals.achievements.dailyGoalMaster.title')),
    ).toBeInTheDocument();
    expect(
      screen.getByText(t('education.notifications.planPublished')),
    ).toBeInTheDocument();

    // Submit study report from today's schedule row
    await user.click(
      screen.getByRole('button', {
        name: t('portals.student.logThisItemButton'),
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: t('education.studyReports.modalSubmitTitle'),
    });
    await user.click(
      within(dialog).getByRole('button', {
        name: t('education.studyReports.submitButton'),
      }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(t('education.studyReports.submitSuccess')),
      ).toBeInTheDocument();
    });

    expect(postedPayloads).toHaveLength(1);
    expect(postedPayloads[0].studyPlanItemId).toBe(
      '88888888-8888-4888-8888-888888888881',
    );
    expect(postedPayloads[0].actualMinutes).toBe(120);
  });

  it('renders parent portal with parent theme, child switcher, counseling updates, and strict finance visibility gating', async () => {
    const {fetchSpy, student2Id} = setupPortalMockBackend('parent');
    const user = userEvent.setup();
    await loginViaForm(user, 'par_majid');

    await waitFor(() => {
      expect(screen.getByText(t('portals.parent.title'))).toBeInTheDocument();
    });

    expect(document.documentElement.getAttribute('data-theme')).toBe('parent');
    expect(screen.getByText('Sara Karimi')).toBeInTheDocument();
    expect(
      screen.getByText('Reviewed physics timeline and weekly test focus.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(t('portals.parent.financeCardTitle')),
    ).toBeInTheDocument();

    // Switch to second child whose canViewFinance = false
    const selector = screen.getByLabelText(
      t('portals.parent.childSelectorLabel'),
      {exact: false, selector: 'select'},
    );
    await user.selectOptions(selector, student2Id);

    await waitFor(() => {
      expect(screen.getByText('Parsa Karimi')).toBeInTheDocument();
    });

    expect(
      screen.queryByText(t('portals.parent.financeCardTitle')),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByText(t('portals.parent.financeRestrictedNotice')).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      fetchSpy.mock.calls.some(([req]) =>
        resolveRequestUrl(req).includes(`studentId=${student2Id}`),
      ),
    ).toBe(true);
  });

  it('shows clear Persian restricted notices for unlinked guardians and finance-restricted parents', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = resolveRequestUrl(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/api/auth/bootstrap-status') && method === 'GET') {
        return new Response(
          JSON.stringify({needsSetup: false, passcodeRequired: false}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/auth/login') && method === 'POST') {
        return new Response(
          JSON.stringify({
            accessToken: 'phase7-unlinked-token',
            expiresAt: new Date(Date.now() + 3600000).toISOString(),
            theme: 'parent',
            user: {
              id: '55555555-5555-4555-8555-555555555599',
              username: 'par_unlinked',
              phone: '09120000099',
              firstName: 'Kamran',
              lastName: 'Rad',
              role: 'parent',
              status: 'active',
              failedLoginCount: 0,
              lockedUntil: null,
              lastLoginAt: null,
              createdAt: new Date().toISOString(),
            },
            permissions: [],
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.endsWith('/api/operations/notifications') && method === 'GET') {
        return new Response(JSON.stringify({notifications: [], unreadCount: 0}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.includes('/api/portals/parent') && method === 'GET') {
        return new Response(
          JSON.stringify({
            errorCode: 'GUARDIAN_LINK_REQUIRED',
            message: 'No student profile is linked to this guardian account',
          }),
          {status: 403, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url.includes('/api/operations/finance/overview') && method === 'GET') {
        return new Response(
          JSON.stringify({
            errorCode: 'FORBIDDEN_FINANCE_READ',
            message: 'No finance-permitted students linked to this guardian account',
          }),
          {status: 403, headers: {'Content-Type': 'application/json'}},
        );
      }

      return new Response(JSON.stringify({errorCode: 'NOT_FOUND'}), {status: 404});
    });

    await loginViaForm(user, 'par_unlinked');

    await waitFor(() => {
      expect(
        screen.getByText(t('portals.parent.noLinkedChildTitle')),
      ).toBeInTheDocument();
    });

    const financeButtons = screen.getAllByRole('button', {
      name: t('navigation.nav.finance'),
    });
    await user.click(financeButtons[0]);

    await waitFor(() => {
      expect(
        screen.getByText(t('portals.parent.financeRestrictedNotice')),
      ).toBeInTheDocument();
    });
  });
});
