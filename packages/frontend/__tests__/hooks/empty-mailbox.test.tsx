import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { OxyServices } from '@oxy.so/core';
import { useEmailStore } from '@/hooks/useEmail';
import { createInboxQueryClient } from '@/hooks/queries/queryClient';

let mockOxy: OxyServices;
let mockUser = 'alice';
let mockRuntime: ReturnType<typeof import('@oxy.so/services/runtime').useOxyRuntime>;
const mockTranslate = (key: string) => key;
jest.mock('@oxy.so/services/runtime', () => ({ useOxyRuntime: () => mockRuntime }));
jest.mock('@oxy.so/services/ui/client', () => ({
  useOxy: () => ({ oxyServices: mockOxy, user: { id: mockUser } }),
}));
jest.mock('@oxy.so/bloom/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: mockTranslate }) }));
import { useEmptyMailbox } from '@/hooks/mutations/useMessageMutations';

function token(subject: string, session: string) {
  return `e30.${Buffer.from(JSON.stringify({ userId: subject, sessionId: session, exp: 2000000000 })).toString('base64url')}.fixture`;
}
let previousFetch: typeof fetch;
beforeEach(() => {
  jest.clearAllMocks();
  previousFetch = globalThis.fetch;
  mockUser = 'alice';
  mockOxy = new OxyServices({
    baseURL: 'https://api.test',
    enableRetry: false,
    enableCache: false,
  });
  mockOxy.session.setAccessToken(token('alice', 'a-session'));
  const { dirname, join } = require('node:path');
  const dir = dirname(require.resolve('@oxy.so/services/package.json'));
  const { createOxyRuntime } = require(join(dir, 'lib/commonjs/ui/runtime/createOxyRuntime.js'));
  mockRuntime = createOxyRuntime({
    oxyServices: mockOxy,
    sessionClient: {
      getState: () => null,
      getDirectory: () => null,
      subscribe: () => () => {},
      refreshDirectory: async () => {},
      activateContext: async () => {},
      signOutContext: async () => {},
      signOutPrincipal: async () => {},
    },
    sessionClientHost: { setCurrentAccountId: () => {} },
    identity: null,
    onDeviceEmpty: async () => {},
    logger: () => {},
  });
  mockRuntime.batch(() => {
    mockRuntime.setAccount({ id: 'alice' });
    mockRuntime.setActiveSessionId('a-session');
  });
});
afterEach(() => {
  onlineManager.setOnline(true);
  useEmailStore.getState().resetAccountScopedState();
  mockOxy.dispose();
  globalThis.fetch = previousFetch;
});

function page(ids: string[], next?: string) {
  return {
    data: ids.map((_id) => ({ _id })),
    unreadable: [],
    pagination: { hasMore: !!next, nextCursor: next ?? null, limit: 2, total: 0, offset: 0 },
  };
}
function setup(api: object) {
  const client = createInboxQueryClient();
  client.mount();
  useEmailStore.setState({ _api: api as never });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

it('deletes for good every message of the mailbox across all pages', async () => {
  const listMessages = jest
    .fn()
    .mockResolvedValueOnce(page(['a', 'b'], 'c1'))
    .mockResolvedValueOnce(page(['c', 'd'], 'c2'))
    .mockResolvedValueOnce(page(['e']));
  const deleteMessage = jest.fn().mockResolvedValue(undefined);
  const { client, wrapper } = setup({ listMessages, deleteMessage });
  const { result, unmount } = renderHook(() => useEmptyMailbox(), { wrapper });
  act(() => result.current.mutate({ mailboxId: 'trash' }));
  await waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.status).toBe('success'));
  expect(listMessages).toHaveBeenCalledTimes(3);
  expect(listMessages.mock.calls[1][0]).toMatchObject({ mailboxId: 'trash', cursor: 'c1' });
  expect(deleteMessage.mock.calls.map((c) => c[0]).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  expect(deleteMessage.mock.calls.every((c) => c[1] === true)).toBe(true);
  unmount();
  client.unmount();
  client.clear();
});

it('deletes nothing when the account changes while the mailbox is being listed', async () => {
  let release: (v: ReturnType<typeof page>) => void = () => {};
  const listMessages = jest.fn(
    () => new Promise<ReturnType<typeof page>>((resolve) => (release = resolve)),
  );
  const deleteMessage = jest.fn().mockResolvedValue(undefined);
  const { client, wrapper } = setup({ listMessages, deleteMessage });
  const { result, unmount } = renderHook(() => useEmptyMailbox(), { wrapper });
  act(() => result.current.mutate({ mailboxId: 'trash' }));
  await waitFor(() => expect(listMessages).toHaveBeenCalled());
  mockUser = 'bob';
  mockOxy.session.setAccessToken(token('bob', 'b-session'));
  mockRuntime.batch(() => {
    mockRuntime.setAccount({ id: 'bob' });
    mockRuntime.setActiveSessionId('b-session');
  });
  release(page(['a', 'b']));
  await waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.status).toBe('error'));
  expect(deleteMessage).not.toHaveBeenCalled();
  unmount();
  client.unmount();
  client.clear();
});
