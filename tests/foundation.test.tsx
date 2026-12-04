import {render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import App from '../src/App';
import {formatCurrency, formatPersianNumber} from '../src/lib/formatters';
import {t} from '../src/lib/i18n';
import {formatJalaliDate} from '../src/lib/jalali';
import {getNavigationForRole} from '../src/theme/themes';

describe('NASTARAN CRM UI Foundation & Auth Integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockAuthEndpoints(options?: {needsSetup?: boolean}) {
    const needsSetup = options?.needsSetup ?? false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/auth/bootstrap-status')) {
        return new Response(
          JSON.stringify({needsSetup, passcodeRequired: false}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (url.endsWith('/api/auth/forgot-password')) {
        return new Response(JSON.stringify({success: true}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
      if (url.endsWith('/api/auth/login')) {
        return new Response(
          JSON.stringify({
            accessToken: 'mock-bearer-token-for-ui-test',
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            theme: 'counselor',
            permissions: ['students:read_assigned', 'planning:manage'],
            user: {
              id: 'user-1',
              username: 'maryam',
              phone: '09123456789',
              firstName: 'Maryam',
              lastName: 'Kazemi',
              role: 'counselor',
              status: 'active',
              failedLoginCount: 0,
              lockedUntil: null,
              lastLoginAt: null,
              createdAt: new Date().toISOString(),
            },
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      return new Response(JSON.stringify({}), {status: 404});
    });
  }

  it('sets Persian RTL attributes and renders first-run admin setup when unbootstrapped', async () => {
    mockAuthEndpoints({needsSetup: true});
    render(<App />);
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('fa');

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {name: t('auth.bootstrap.title')}),
      ).toBeInTheDocument();
    });
  });

  it('validates login fields, toggles password visibility, and authenticates into server-derived role shell', async () => {
    mockAuthEndpoints({needsSetup: false});
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {name: t('auth.form.title')}),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', {name: t('auth.form.submit')}));
    expect(
      screen.getByText(t('auth.validation.identifierRequired')),
    ).toBeInTheDocument();

    const passwordInput = screen.getByLabelText(
      new RegExp(t('auth.form.passwordLabel')),
      {selector: 'input'},
    ) as HTMLInputElement;
    expect(passwordInput.type).toBe('password');

    await user.click(
      screen.getByRole('button', {name: t('auth.form.showPassword')}),
    );
    expect(passwordInput.type).toBe('text');

    await user.type(
      screen.getByLabelText(new RegExp(t('auth.form.identifierLabel')), {
        selector: 'input',
      }),
      'maryam',
    );
    await user.type(passwordInput, 'StrongPass!1');
    await user.click(screen.getByRole('button', {name: t('auth.form.submit')}));

    await waitFor(() => {
      expect(
        document.documentElement.getAttribute('data-theme'),
      ).toBe('counselor');
    });

    expect(
      screen.queryByRole('button', {name: t('navigation.nav.finance')}),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {name: t('navigation.nav.counseling')}),
    ).toBeInTheDocument();
  });

  it('supports password recovery modal flow', async () => {
    mockAuthEndpoints({needsSetup: false});
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: t('auth.form.forgotPassword')}),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', {name: t('auth.form.forgotPassword')}),
    );
    const dialog = screen.getByRole('dialog', {name: t('auth.recovery.title')});

    await user.type(
      within(dialog).getByLabelText(new RegExp(t('auth.recovery.phoneLabel'))),
      '09123456789',
    );
    await user.click(
      within(dialog).getByRole('button', {name: t('auth.recovery.submit')}),
    );

    await waitFor(() => {
      expect(
        within(dialog).getByText(t('auth.recovery.successBody')),
      ).toBeInTheDocument();
    });
  });

  it('isolates navigation per server role and formats Jalali dates and currency', () => {
    const counselorNav = getNavigationForRole('counselor').map((n) => n.id);
    const studentNav = getNavigationForRole('student').map((n) => n.id);
    const financeNav = getNavigationForRole('finance').map((n) => n.id);

    expect(counselorNav).not.toContain('finance');
    expect(counselorNav).not.toContain('staff');
    expect(studentNav).not.toContain('finance');
    expect(financeNav).toContain('finance');

    const jalali = formatJalaliDate(new Date('2026-12-01T12:00:00Z'), 'long');
    expect(jalali.length).toBeGreaterThan(4);
    expect(formatPersianNumber(1405)).toBeTruthy();
    expect(formatCurrency(45000000, 'IRT')).toContain(
      t('common.currency.toman'),
    );
  });
});
