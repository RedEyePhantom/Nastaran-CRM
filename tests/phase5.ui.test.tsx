import {render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import App from '../src/App';
import {t} from '../src/lib/i18n';
import type {
  AuthenticatedUser,
  EducationContextData,
  ExamAnalyticsResponse,
  ExamRecord,
  StudyLogRecord,
  StudyPlanRecord,
} from '../src/types/foundation';

describe('NASTARAN CRM Phase 5 Educational Modules UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createMockEducationBackend(options?: {
    role?: 'counselor' | 'student';
    failStudyLogs?: boolean;
  }) {
    const role = options?.role ?? 'counselor';
    const studentId = '11111111-1111-4111-8111-111111111111';
    const studentUserId = '22222222-2222-4222-8222-222222222222';
    const counselorUserId = '33333333-3333-4333-8333-333333333333';
    const physicsId = '44444444-4444-4444-8444-444444444444';
    const biologyId = '55555555-5555-4555-8555-555555555555';
    const examId = '66666666-6666-4666-8666-666666666666';

    const user: AuthenticatedUser =
      role === 'counselor'
        ? {
            id: counselorUserId,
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
          }
        : {
            id: studentUserId,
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
          };

    const context: EducationContextData = {
      students: [
        {
          id: studentId,
          userId: studentUserId,
          studentCode: 'STU-501',
          firstName: 'Sara',
          lastName: 'Karimi',
          gradeLevelId: '77777777-7777-4777-8777-777777777777',
          gradeLevelCode: 'grade_12_exp',
          track: 'experimental_science',
          academicYearId: '88888888-8888-4888-8888-888888888888',
          academicYearCode: '1405-1406',
          dailyStudyGoalMinutes: 360,
          enrollmentStatus: 'active',
          counselorName: 'Maryam Kazemi',
        },
      ],
      subjects: [
        {id: physicsId, code: 'physics', track: 'math_physics', isSpecialized: true},
        {
          id: biologyId,
          code: 'biology',
          track: 'experimental_science',
          isSpecialized: true,
        },
      ],
      academicYears: [
        {
          id: '88888888-8888-4888-8888-888888888888',
          code: '1405-1406',
          startDate: '2026-03-21',
          endDate: '2027-03-20',
          isActive: true,
        },
      ],
      gradeLevels: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          code: 'grade_12_exp',
          track: 'experimental_science',
          sortOrder: 1,
        },
      ],
      capabilities: {
        canManagePlans: role === 'counselor',
        canCreateExams: false,
        canRecordScores: role === 'counselor',
        canSubmitStudyLogs: true,
        canGiveFeedback: role === 'counselor',
      },
    };

    const plans: StudyPlanRecord[] = [
      {
        id: '99999999-9999-4999-8999-999999999999',
        studentId,
        studentCode: 'STU-501',
        studentName: 'Sara Karimi',
        counselorUserId,
        counselorName: 'Maryam Kazemi',
        title: 'Initial Study Plan',
        weekStartDate: '2026-11-28',
        weekEndDate: '2026-12-04',
        revisionNumber: 1,
        status: 'published',
        counselorNotes: 'Keep steady morning focus.',
        totalPlannedMinutes: 120,
        totalLoggedMinutes: 90,
        totalPlannedTests: 30,
        completionPercentage: 85,
        items: [
          {
            id: 'aaaa1111-1111-4111-8111-111111111111',
            studyPlanId: '99999999-9999-4999-8999-999999999999',
            subjectId: biologyId,
            subjectCode: 'biology',
            subjectTrack: 'experimental_science',
            scheduledDate: '2026-11-29',
            topic: 'Genetics Chapter 1',
            plannedMinutes: 120,
            plannedTestCount: 30,
            priority: 'high',
            sortOrder: 0,
            loggedMinutes: 90,
            loggedTestCount: 25,
            logsCount: 1,
            completionPercentage: 85,
          },
        ],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    const logs: StudyLogRecord[] = [
      {
        id: 'bbbb1111-1111-4111-8111-111111111111',
        studentId,
        studentCode: 'STU-501',
        studentName: 'Sara Karimi',
        studyPlanItemId: 'aaaa1111-1111-4111-8111-111111111111',
        planItemTopic: 'Genetics Chapter 1',
        plannedMinutes: 120,
        subjectId: biologyId,
        subjectCode: 'biology',
        studyDate: '2026-11-29',
        actualMinutes: 90,
        completedTestCount: 25,
        completionPercentage: 85,
        qualityScore: 4,
        studentNote: 'Completed text and summary.',
        counselorFeedback: null,
        reviewedByUserId: null,
        reviewedByName: null,
        reviewedAt: null,
        createdAt: new Date().toISOString(),
      },
    ];

    const exams: ExamRecord[] = [
      {
        id: examId,
        academicYearId: '88888888-8888-4888-8888-888888888888',
        academicYearCode: '1405-1406',
        gradeLevelId: '77777777-7777-4777-8777-777777777777',
        gradeLevelCode: 'grade_12_exp',
        track: 'experimental_science',
        title: 'Azmoon Bahman 1',
        examProvider: 'Ghalamchi',
        examDate: '2026-11-20',
        maxTScore: 10000,
        recordedScoreCount: 1,
        createdAt: new Date().toISOString(),
      },
    ];

    const scores: ExamAnalyticsResponse['scores'] = [
      {
        id: 'cccc1111-1111-4111-8111-111111111111',
        examId,
        examTitle: 'Azmoon Bahman 1',
        examProvider: 'Ghalamchi',
        examDate: '2026-11-20',
        maxTScore: 10000,
        studentId,
        subjectId: biologyId,
        subjectCode: 'biology',
        correctCount: 25,
        wrongCount: 5,
        blankCount: 10,
        percentage: 58.33,
        tScore: 6250,
        cohortRank: 80,
        nationalRank: 4500,
        isWeakSubject: false,
        counselorAnalysis: 'Good mastery.',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : null;

      if (url === '/api/auth/bootstrap-status' && method === 'GET') {
        return new Response(JSON.stringify({needsBootstrap: false}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url === '/api/auth/login' && method === 'POST') {
        return new Response(
          JSON.stringify({
            accessToken: 'phase5-token',
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            user,
            theme: role,
            permissions: [],
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url === '/api/education/context' && method === 'GET') {
        return new Response(JSON.stringify(context), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.startsWith('/api/education/study-plans') && method === 'GET') {
        return new Response(JSON.stringify({plans}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url === '/api/education/study-plans' && method === 'POST') {
        const nextPlan: StudyPlanRecord = {
          id: '99999999-9999-4999-8999-999999999902',
          studentId: body.studentId,
          studentCode: 'STU-501',
          studentName: 'Sara Karimi',
          counselorUserId,
          counselorName: 'Maryam Kazemi',
          title: body.title,
          weekStartDate: body.weekStartDate,
          weekEndDate: body.weekEndDate,
          revisionNumber: 1,
          status: body.status,
          counselorNotes: body.counselorNotes ?? null,
          totalPlannedMinutes: 90,
          totalLoggedMinutes: 0,
          totalPlannedTests: 30,
          completionPercentage: 0,
          items: body.items.map((it: {subjectId: string; scheduledDate: string; topic: string; plannedMinutes: number; plannedTestCount: number; priority: 'low' | 'normal' | 'high'}, idx: number) => ({
            id: `item-new-${idx}`,
            studyPlanId: '99999999-9999-4999-8999-999999999902',
            subjectId: it.subjectId,
            subjectCode: it.subjectId === physicsId ? 'physics' : 'biology',
            subjectTrack: 'math_physics',
            scheduledDate: it.scheduledDate,
            topic: it.topic,
            plannedMinutes: it.plannedMinutes,
            plannedTestCount: it.plannedTestCount,
            priority: it.priority,
            sortOrder: idx,
            loggedMinutes: 0,
            loggedTestCount: 0,
            logsCount: 0,
            completionPercentage: 0,
          })),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        plans.unshift(nextPlan);
        return new Response(JSON.stringify({plan: {id: nextPlan.id}}), {
          status: 201,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.startsWith('/api/education/study-logs') && method === 'GET') {
        if (options?.failStudyLogs) {
          return new Response(
            JSON.stringify({errorCode: 'INTERNAL_ERROR', message: 'Failed'}),
            {status: 500, headers: {'Content-Type': 'application/json'}},
          );
        }
        return new Response(
          JSON.stringify({
            logs,
            summary: {
              totalLogs: logs.length,
              totalMinutes: logs.reduce((s, l) => s + l.actualMinutes, 0),
              totalPlannedMinutes: 120,
              averageCompletionPercentage: Math.round(
                logs.reduce((s, l) => s + l.completionPercentage, 0) / logs.length,
              ),
              averageQualityScore: 4,
              pendingFeedbackCount: logs.filter((l) => !l.reviewedAt).length,
              adherencePercentage: 75,
            },
            progressSeries: [
              {
                date: '2026-11-29',
                actualMinutes: 90,
                plannedMinutes: 120,
                averageCompletionPercentage: 85,
                completedTestCount: 25,
              },
            ],
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      if (url === '/api/education/study-logs' && method === 'POST') {
        const sub = context.subjects.find((s) => s.id === body.subjectId);
        const created: StudyLogRecord = {
          id: `log-${logs.length + 1}`,
          studentId: body.studentId,
          studentCode: 'STU-501',
          studentName: 'Sara Karimi',
          studyPlanItemId: body.studyPlanItemId ?? null,
          planItemTopic: null,
          plannedMinutes: null,
          subjectId: body.subjectId,
          subjectCode: sub?.code ?? 'physics',
          studyDate: body.studyDate,
          actualMinutes: body.actualMinutes,
          completedTestCount: body.completedTestCount,
          completionPercentage: body.completionPercentage,
          qualityScore: body.qualityScore,
          studentNote: body.studentNote ?? null,
          counselorFeedback: null,
          reviewedByUserId: null,
          reviewedByName: null,
          reviewedAt: null,
          createdAt: new Date().toISOString(),
        };
        logs.unshift(created);
        return new Response(JSON.stringify({log: created}), {
          status: 201,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.endsWith('/feedback') && method === 'POST') {
        const id = url.split('/')[4];
        const target = logs.find((l) => l.id === id);
        if (target) {
          target.counselorFeedback = body.counselorFeedback;
          target.reviewedByUserId = counselorUserId;
          target.reviewedByName = 'Maryam Kazemi';
          target.reviewedAt = new Date().toISOString();
        }
        return new Response(JSON.stringify({log: target}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.startsWith('/api/education/exams') && method === 'GET') {
        return new Response(JSON.stringify({exams}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url === '/api/education/exam-scores' && method === 'POST') {
        const sub = context.subjects.find((s) => s.id === body.subjectId);
        scores.push({
          id: `score-${scores.length + 1}`,
          examId: body.examId,
          examTitle: 'Azmoon Bahman 1',
          examProvider: 'Ghalamchi',
          examDate: '2026-11-20',
          maxTScore: 10000,
          studentId: body.studentId,
          subjectId: body.subjectId ?? null,
          subjectCode: sub?.code ?? null,
          correctCount: body.correctCount,
          wrongCount: body.wrongCount,
          blankCount: body.blankCount,
          percentage: body.percentage,
          tScore: body.tScore ?? null,
          cohortRank: body.cohortRank ?? null,
          nationalRank: body.nationalRank ?? null,
          isWeakSubject: body.isWeakSubject,
          counselorAnalysis: body.counselorAnalysis ?? null,
        });
        return new Response(JSON.stringify({score: scores[scores.length - 1]}), {
          status: 201,
          headers: {'Content-Type': 'application/json'},
        });
      }

      if (url.startsWith('/api/education/analytics') && method === 'GET') {
        return new Response(
          JSON.stringify({
            studentId,
            scores,
            examTrend: [
              {
                examId,
                examTitle: 'Azmoon Bahman 1',
                examProvider: 'Ghalamchi',
                examDate: '2026-11-20',
                overallPercentage: scores[scores.length - 1].percentage,
                tScore: scores[scores.length - 1].tScore,
                cohortRank: 80,
                nationalRank: 4500,
                subjectCount: scores.length,
                weakSubjectCount: scores.filter((s) => s.isWeakSubject).length,
              },
            ],
            subjectBreakdown: [
              {
                subjectId: biologyId,
                subjectCode: 'biology',
                latestPercentage: 58.33,
                previousPercentage: null,
                deltaPercentage: null,
                averagePercentage: 58.33,
                bestPercentage: 58.33,
                latestTScore: 6250,
                examCount: 1,
                isWeakLatest: false,
                totalStudyMinutes: 90,
              },
            ],
            summary: {
              examsTakenCount: 1,
              latestOverallPercentage: scores[scores.length - 1].percentage,
              bestTScore: 6250,
              averagePercentage: 58.33,
              weakSubjectsCount: scores.filter((s) => s.isWeakSubject).length,
            },
          } satisfies ExamAnalyticsResponse),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }

      return new Response(JSON.stringify({}), {
        status: 404,
        headers: {'Content-Type': 'application/json'},
      });
    });
  }

  async function loginViaUi(username: string) {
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
      username,
    );
    await user.type(
      screen.getByLabelText(new RegExp(t('auth.form.passwordLabel')), {
        selector: 'input',
      }),
      'StrongPassword!123',
    );
    await user.click(
      screen.getByRole('button', {name: t('auth.form.submit')}),
    );
    return user;
  }

  it('supports counselor workflow: weekly plan creation, study log feedback, and exam score recording with charts', async () => {
    createMockEducationBackend({role: 'counselor'});
    const user = await loginViaUi('cns_maryam');

    const nav = screen.getAllByRole('navigation')[0];
    await user.click(
      within(nav).getByRole('button', {name: t('navigation.nav.planning')}),
    );

    await waitFor(() => {
      expect(screen.getByText('Initial Study Plan')).toBeInTheDocument();
    });

    // Create a new weekly plan
    await user.click(
      screen.getByRole('button', {name: t('education.planning.createButton')}),
    );
    const planDialog = screen.getByRole('dialog');
    await user.type(
      within(planDialog).getByLabelText(
        new RegExp(t('education.planning.planTitleLabel')),
      ),
      'Week 2 Intensive Physics',
    );
    await user.type(
      within(planDialog).getByLabelText(
        new RegExp(t('education.planning.itemTopicLabel')),
      ),
      'Optics & Waves',
    );
    await user.click(
      within(planDialog).getByRole('button', {name: t('actions.save')}),
    );

    await waitFor(() => {
      expect(screen.getByText('Week 2 Intensive Physics')).toBeInTheDocument();
    });

    // Navigate to study reports, inspect progress chart, and add counselor feedback
    await user.click(
      within(nav).getByRole('button', {name: t('navigation.nav.studyReports')}),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('img', {name: t('education.studyReports.chartTitle')}),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', {
        name: t('education.studyReports.giveFeedbackButton'),
      }),
    );
    const fbDialog = screen.getByRole('dialog');
    await user.type(
      within(fbDialog).getByLabelText(
        new RegExp(t('education.studyReports.feedbackInputLabel')),
      ),
      'Great consistency in biology tests.',
    );
    await user.click(
      within(fbDialog).getByRole('button', {name: t('actions.save')}),
    );

    await waitFor(() => {
      expect(
        screen.getByText('Great consistency in biology tests.'),
      ).toBeInTheDocument();
    });

    // Navigate to exams and view historical chart + record score
    await user.click(
      within(nav).getByRole('button', {name: t('navigation.nav.exams')}),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('img', {name: t('education.exams.trendChartTitle')}),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', {name: t('education.exams.recordScoreButton')}),
    );
    const scoreDialog = screen.getByRole('dialog');
    await user.type(
      within(scoreDialog).getByLabelText(
        new RegExp(t('education.exams.scoreAnalysisLabel')),
      ),
      'Need faster pacing on last 10 items.',
    );
    await user.click(
      within(scoreDialog).getByRole('button', {name: t('actions.save')}),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('supports student workflow: read-only planning, submitting daily study report, and viewing exam analysis without edit permissions', async () => {
    createMockEducationBackend({role: 'student'});
    const user = await loginViaUi('stu_sara');

    const nav = screen.getAllByRole('navigation')[0];
    await user.click(
      within(nav).getByRole('button', {name: t('navigation.nav.planning')}),
    );

    await waitFor(() => {
      expect(screen.getByText('Initial Study Plan')).toBeInTheDocument();
    });

    // Student cannot create or edit weekly plans
    expect(
      screen.queryByRole('button', {name: t('education.planning.createButton')}),
    ).not.toBeInTheDocument();

    // Navigate to study reports and submit a daily study log
    await user.click(
      within(nav).getByRole('button', {name: t('navigation.nav.studyReports')}),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: t('education.studyReports.submitButton'),
        }),
      ).toBeInTheDocument();
    });

    expect(
      screen.queryByRole('button', {
        name: t('education.studyReports.giveFeedbackButton'),
      }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {name: t('education.studyReports.submitButton')}),
    );
    const logDialog = screen.getByRole('dialog');
    await user.type(
      within(logDialog).getByLabelText(
        new RegExp(t('education.studyReports.studentNoteLabel')),
      ),
      'Solved 45 physics mechanics problems.',
    );
    await user.click(
      within(logDialog).getByRole('button', {name: t('actions.confirm')}),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Navigate to exams and check score ledger tab without score-recording controls
    await user.click(
      within(nav).getByRole('button', {name: t('navigation.nav.exams')}),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('img', {name: t('education.exams.trendChartTitle')}),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', {name: t('education.exams.recordScoreButton')}),
    ).not.toBeInTheDocument();
  });

  it('renders error recovery state when educational data fetch fails', async () => {
    createMockEducationBackend({role: 'student', failStudyLogs: true});
    const user = await loginViaUi('stu_sara');

    const nav = screen.getAllByRole('navigation')[0];
    await user.click(
      within(nav).getByRole('button', {name: t('navigation.nav.studyReports')}),
    );

    await waitFor(() => {
      expect(screen.getByText(t('states.errorTitle'))).toBeInTheDocument();
    });
  });
});
