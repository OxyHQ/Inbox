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
import { useEmptyMailbox, useMarkMailboxRead } from '@/hooks/mutations/useMessageMutations';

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

function setup(api: object) {
  const client = createInboxQueryClient();
  client.mount();
  useEmailStore.setState({ _api: api as never });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

it('empties the mailbox with one request, not one per message', async () => {
  const emptyMailbox = jest.fn().mockResolvedValue({ deleted: 1100 });
  const deleteMessage = jest.fn();
  const { client, wrapper } = setup({ emptyMailbox, deleteMessage });
  const { result, unmount } = renderHook(() => useEmptyMailbox(), { wrapper });
  act(() => result.current.mutate({ mailboxId: 'trash' }));
  await waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.status).toBe('success'));
  expect(emptyMailbox).toHaveBeenCalledTimes(1);
  expect(emptyMailbox).toHaveBeenCalledWith('trash');
  expect(deleteMessage).not.toHaveBeenCalled();
  unmount();
  client.unmount();
  client.clear();
});

it('marks the whole mailbox read with one request', async () => {
  const markMailboxRead = jest.fn().mockResolvedValue({ modified: 250 });
  const { client, wrapper } = setup({ markMailboxRead });
  const { result, unmount } = renderHook(() => useMarkMailboxRead(), { wrapper });
  act(() => result.current.mutate({ mailboxId: 'inbox' }));
  await waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.status).toBe('success'));
  expect(markMailboxRead).toHaveBeenCalledWith('inbox');
  unmount();
  client.unmount();
  client.clear();
});

it('sends nothing when the account changed before the request', async () => {
  const emptyMailbox = jest.fn().mockResolvedValue({ deleted: 1 });
  const { client, wrapper } = setup({ emptyMailbox });
  const { result, unmount } = renderHook(() => useEmptyMailbox(), { wrapper });
  mockUser = 'bob';
  mockOxy.session.setAccessToken(token('bob', 'b-session'));
  mockRuntime.batch(() => {
    mockRuntime.setAccount({ id: 'bob' });
    mockRuntime.setActiveSessionId('b-session');
  });
  act(() => result.current.mutate({ mailboxId: 'trash' }));
  await waitFor(() =>
    expect(client.getMutationCache().getAll()[0]?.state.status).not.toBe('pending'),
  );
  expect(emptyMailbox).not.toHaveBeenCalled();
  unmount();
  client.unmount();
  client.clear();
});
