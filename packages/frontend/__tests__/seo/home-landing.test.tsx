/** Who gets the public home page at `/`, and who goes straight to the mail. */

import { act, renderHook } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import { HOME_LANDING_TEST_ID, SIGNED_IN_HINT_KEY } from '@/constants/home-landing';
import { useShowHomeLanding } from '@/hooks/useShowHomeLanding';

let mockPathname = '/';
let mockSession = { isAuthenticated: false, isAuthResolved: false };
let mockOS = 'web';

jest.mock('expo-router', () => ({ usePathname: () => mockPathname }));
jest.mock('@oxy.so/services/ui/client', () => ({ useOxy: () => mockSession }));
jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockOS;
    },
  },
}));

function show(): boolean {
  return renderHook(() => useShowHomeLanding()).result.current;
}

beforeEach(() => {
  mockPathname = '/';
  mockSession = { isAuthenticated: false, isAuthResolved: false };
  mockOS = 'web';
  localStorage.clear();
});

test('a visitor sees it, while the session resolves and once signed out', () => {
  expect(show()).toBe(true);
  mockSession = { isAuthenticated: false, isAuthResolved: true };
  expect(show()).toBe(true);
});

test('a signed-in account gets the workspace and is remembered', () => {
  mockSession = { isAuthenticated: true, isAuthResolved: true };
  expect(show()).toBe(false);
  expect(localStorage.getItem(SIGNED_IN_HINT_KEY)).toBe('1');
});

test('a browser last signed in skips it while resolving, and is forgotten if signed out', () => {
  localStorage.setItem(SIGNED_IN_HINT_KEY, '1');
  expect(show()).toBe(false);
  mockSession = { isAuthenticated: false, isAuthResolved: true };
  expect(show()).toBe(true);
  expect(localStorage.getItem(SIGNED_IN_HINT_KEY)).toBeNull();
});

test('other screens and native apps never show it', () => {
  mockPathname = '/sent';
  expect(show()).toBe(false);
  mockPathname = '/';
  mockOS = 'android';
  expect(show()).toBe(false);
});

test.each([
  ['/', '/search', false],
  ['/', '/compose', false],
  ['/search', '/', true],
  ['/', '/', true],
  ['/compose', '/search', false],
] as const)(
  'hydrates the cached %s document before opening %s offline',
  async (cached, requested, landing) => {
    function Page() {
      return useShowHomeLanding() ? (
        <main data-testid={HOME_LANDING_TEST_ID}>Welcome</main>
      ) : (
        <section>Mailbox</section>
      );
    }

    mockPathname = cached;
    const container = document.createElement('div');
    container.id = 'root';
    container.innerHTML = renderToString(<Page />);
    document.body.appendChild(container);
    const original = container.firstElementChild;
    const onRecoverableError = jest.fn();
    let root: Root | undefined;
    try {
      expect(container.textContent).toBe(cached === '/' ? 'Welcome' : 'Mailbox');
      mockPathname = requested;
      await act(async () => {
        root = hydrateRoot(container, <Page />, { onRecoverableError });
      });
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(container.textContent).toBe(landing ? 'Welcome' : 'Mailbox');
      if ((cached === '/') === landing) expect(container.firstElementChild).toBe(original);
    } finally {
      await act(async () => root?.unmount());
      container.remove();
    }
  },
);
