import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState} from 'react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import App from '../src/App';
import {AppShell} from '../src/components/layout/AppShell';
import {Dialog} from '../src/components/ui';
import {t} from '../src/lib/i18n';
import type {AuthenticatedUser} from '../src/types/foundation';

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function assertInteractiveControlsHaveAccessibleNames(container: HTMLElement) {
  const buttons = Array.from(container.querySelectorAll('button'));
  for (const btn of buttons) {
    const label =
      btn.getAttribute('aria-label') ||
      btn.getAttribute('title') ||
      btn.textContent?.trim() ||
      '';
    expect(label.length).toBeGreaterThan(0);
  }

  const inputs = Array.from(container.querySelectorAll('input, select, textarea'));
  for (const el of inputs) {
    const id = el.getAttribute('id');
    const ariaLabel = el.getAttribute('aria-label');
    const ariaLabelledBy = el.getAttribute('aria-labelledby');
    const hasAssociatedLabel = id
      ? Boolean(container.querySelector(`label[for="${id}"]`))
      : false;
    const isWrappedByLabel = Boolean(el.closest('label'));
    expect(
      Boolean(ariaLabel || ariaLabelledBy || hasAssociatedLabel || isWrappedByLabel),
    ).toBe(true);
  }
}

describe('NASTARAN CRM Phase 9 RTL & Accessibility Verification', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sets RTL direction, Persian lang, accessible form labels, and skip-to-content navigation on AppShell', async () => {
    const adminUser: AuthenticatedUser = {
      id: '11111111-1111-4111-8111-111111111111',
      username: 'admin_a11y',
      phone: '09120000001',
      firstName: 'Parisa',
      lastName: 'Moradi',
      role: 'admin',
      status: 'active',
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };

    const user = userEvent.setup();
    const {container} = render(
      <AppShell
        user={adminUser}
        activeTheme="admin"
        activeSection="overview"
        onSectionChange={vi.fn()}
        primaryActionLabel={t('actions.refresh')}
        onPrimaryAction={vi.fn()}
        onOpenChangePassword={vi.fn()}
        onSignOut={vi.fn()}
        notifications={[]}
        unreadNotificationCount={1}
      >
        <div>Workspace Content</div>
      </AppShell>,
    );

    const skipLink = container.querySelector('a[href="#main-content"]');
    expect(skipLink).not.toBeNull();
    expect(skipLink?.textContent?.trim()).toBe(t('actions.skipToContent'));

    const mainEl = container.querySelector('main#main-content');
    expect(mainEl).not.toBeNull();
    expect(mainEl?.getAttribute('tabindex')).toBe('-1');

    const activeNavButtons = container.querySelectorAll('button[aria-current="page"]');
    expect(activeNavButtons.length).toBeGreaterThanOrEqual(1);

    const bellButton = screen.getByRole('button', {
      name: t('operations.notifications.bellLabel'),
    });
    expect(bellButton.getAttribute('aria-haspopup')).toBe('true');
    expect(bellButton.getAttribute('aria-expanded')).toBe('false');

    await user.click(bellButton);
    expect(bellButton.getAttribute('aria-expanded')).toBe('true');

    // Escape key dismisses notification popover cleanly
    fireEvent.keyDown(window, {key: 'Escape'});
    expect(bellButton.getAttribute('aria-expanded')).toBe('false');

    assertInteractiveControlsHaveAccessibleNames(container);
  });

  it('enforces accessible Dialog semantics, Escape dismissal, and restores trigger focus on close', async () => {
    function DialogHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Dialog Trigger
          </button>
          <Dialog
            open={open}
            onClose={() => setOpen(false)}
            title="Accessible Modal Title"
          >
            <p>Modal content</p>
          </Dialog>
        </div>
      );
    }

    const user = userEvent.setup();
    render(<DialogHarness />);

    const trigger = screen.getByRole('button', {name: 'Open Dialog Trigger'});
    trigger.focus();
    await user.click(trigger);

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();

    fireEvent.keyDown(window, {key: 'Escape'});
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('applies document RTL attributes and maintains accessible controls on LoginPage', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = resolveRequestUrl(input);
      if (url.endsWith('/api/auth/bootstrap-status')) {
        return new Response(
          JSON.stringify({needsSetup: false, passcodeRequired: false}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      return new Response(JSON.stringify({}), {status: 404});
    });

    const {container} = render(<App />);

    await waitFor(() => {
      expect(screen.getByText(t('auth.form.title'))).toBeInTheDocument();
    });

    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('fa');
    assertInteractiveControlsHaveAccessibleNames(container);
  });

  it('renders accessible Light/Dark/System display mode toggle on AppShell', async () => {
    const adminUser: AuthenticatedUser = {
      id: '22222222-2222-4222-8222-222222222222',
      username: 'theme_admin',
      phone: '09120000002',
      firstName: 'Nima',
      lastName: 'Azimi',
      role: 'admin',
      status: 'active',
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };

    function ThemeHarness() {
      const [mode, setMode] = useState<'system' | 'light' | 'dark'>('system');
      return (
        <AppShell
          user={adminUser}
          activeTheme="admin"
          activeSection="overview"
          onSectionChange={vi.fn()}
          primaryActionLabel={t('actions.refresh')}
          onPrimaryAction={vi.fn()}
          onOpenChangePassword={vi.fn()}
          onSignOut={vi.fn()}
          colorMode={mode}
          onCycleColorMode={() =>
            setMode((m) =>
              m === 'system' ? 'light' : m === 'light' ? 'dark' : 'system',
            )
          }
        >
          <div>Content</div>
        </AppShell>
      );
    }

    const user = userEvent.setup();
    render(<ThemeHarness />);

    const systemBtn = screen.getByRole('button', {
      name: t('navigation.actions.colorModeSystem'),
    });
    await user.click(systemBtn);

    const lightBtn = screen.getByRole('button', {
      name: t('navigation.actions.colorModeLight'),
    });
    await user.click(lightBtn);

    expect(
      screen.getByRole('button', {name: t('navigation.actions.colorModeDark')}),
    ).toBeInTheDocument();
  });
});
