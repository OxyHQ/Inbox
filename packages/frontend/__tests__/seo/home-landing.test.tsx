/** Who gets the public home page at `/`, and who goes straight to the mail. */

import { renderHook } from '@testing-library/react';

import { SIGNED_IN_HINT_KEY } from '@/constants/home-landing';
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
