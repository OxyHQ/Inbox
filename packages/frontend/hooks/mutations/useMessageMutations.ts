import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@oxy.so/bloom/toast';
import { useOxy } from '@oxy.so/services/ui/client';
import { useInboxPrefs } from '@/contexts/inbox-prefs-context';
import { useOxyRuntime } from '@oxy.so/services/runtime';
import { useEmailStore } from '@/hooks/useEmail';
import { useTranslation } from '@/lib/i18n';
import { emailKeys } from '@/hooks/queries/queryKeys';
import { invalidateMailViews } from '@/hooks/queries/invalidateMailViews';
import {
  INBOX_MEMORY_ONLY_MUTATION_KEYS,
  INBOX_MUTATION_KEYS,
  RETRY_IDEMPOTENT,
} from '@/hooks/queries/queryClient';
import { SPECIAL_USE } from '@/constants/mailbox';
import type { EmailApiInstance, Mailbox, Message } from '@/services/emailApi';
import {
  emailMutationApi,
  isCurrentEmailOwner,
  ownsEmailMutation,
  type EmailMutationContext,
  type OwnedVariables,
  useEmailMutationOwner,
  useStableOwnedEmailMutation,
} from '@/hooks/mutations/ownedEmailMutation';
import { eachWithConcurrency, PER_MESSAGE_CONCURRENCY } from '@/utils/concurrency';
import { recordInboxMetric } from '@/utils/inboxTelemetry';
import {
  assertMessageOwner,
  ownsMessageOperation,
  useGuardedMessageMutation,
} from '@/hooks/mutations/guardedMessageMutation';
import { type AlreadySent, alreadySentUnderKey } from '@/utils/sendIdempotency';
import {
  cancelMessageQueries,
  findCachedMessage,
  flatMessages,
  mergeServerMessage,
  patchMailboxUnseen,
  patchMessageFlags,
  patchMessageInList,
  removeMessageFromList,
  removeMessagesFromLists,
  removeMessagesFromStarredLists,
  restoreSnapshot,
  snapshotForRollback,
  snapshotOrigins,
  type MessageSnapshot,
  type MessagesInfinite,
} from '@/utils/messageCache';

export function useToggleStar() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.starSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.toggleStar,
      // Offline-first: when the device is offline this mutation is queued
      // (status "paused") and auto-resumes when connectivity returns. The
      // mutationFn re-runs through the SDK `httpService`, so auth + CSRF are
      // preserved on replay (`hooks/queries/queryClient.ts`).
      networkMode: 'offlineFirst',
      mutationFn: async ({ messageId, starred }: { messageId: string; starred: boolean }) => {
        if (!api) throw new Error('Email API not initialized');
        return await api.updateFlags(messageId, { starred });
      },
      onMutate: async (variables: { messageId: string; starred: boolean }) => {
        const { messageId, starred } = variables;
        await cancelMessageQueries(queryClient, messageId);
        assertMessageOwner(variables);
        const snapshot = snapshotForRollback(queryClient, messageId, userId);
        // Unstarred, it leaves Starred — and only Starred, whatever view is open.
        if (!starred) removeMessagesFromStarredLists(queryClient, [messageId]);
        patchMessageFlags(queryClient, messageId, userId, { starred });
        return { snapshot };
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.starFailed'));
      },
      onSuccess: (updatedMessage, { messageId }) => {
        // Merged into the rows still listed; one taken out of Starred stays out.
        if (updatedMessage) mergeServerMessage(queryClient, messageId, userId, updatedMessage);
      },
      onSettled: () => {
        // Reconcile filtered caches (e.g. Starred) with the server.
        invalidateMailViews(queryClient);
      },
    },
    onUnavailable,
  );
}

export function useToggleRead() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    (options?: { quiet?: boolean }) => {
      if (!options?.quiet) toast.error(t('ui.mutations.messageSessionUnavailable'));
    },
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.toggleRead,
      // Offline-first — see useToggleStar for the queue/replay rationale.
      networkMode: 'offlineFirst',
      mutationFn: async ({ messageId, seen }: { messageId: string; seen: boolean }) => {
        if (!api) throw new Error('Email API not initialized');
        return await api.updateFlags(messageId, { seen });
      },
      onMutate: async (variables: { messageId: string; seen: boolean }) => {
        const { messageId, seen } = variables;
        await cancelMessageQueries(queryClient, messageId);
        assertMessageOwner(variables);
        const snapshot = snapshotForRollback(queryClient, messageId, userId);

        // Only adjust the mailbox badge if the seen state actually changes.
        const cached = findCachedMessage(queryClient, messageId, userId);
        if (cached && cached.flags.seen !== seen) {
          // seen=true → one fewer unread; seen=false → one more unread.
          patchMailboxUnseen(queryClient, cached.mailboxId, seen ? -1 : 1);
        }

        patchMessageFlags(queryClient, messageId, userId, { seen });

        return { snapshot };
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.readFailed'));
      },
      onSuccess: (updatedMessage, { messageId }) => {
        if (updatedMessage) {
          mergeServerMessage(queryClient, messageId, userId, updatedMessage);
        }
      },
      onSettled: () => {
        // Lists, message and thread are already synced from the server response
        // in onSuccess; search, bundles and the unseen counts are not.
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

/**
 * What a move does, as the toast after it says. A single move used to report
 * "Archived" whatever the destination — Spam and Inbox included.
 */
export type MoveKind = 'archive' | 'inbox' | 'spam' | 'move';

const MOVE_TOAST: Record<MoveKind, string> = {
  archive: 'ui.mutations.archived',
  inbox: 'ui.mutations.movedToInbox',
  spam: 'ui.mutations.movedToSpam',
  move: 'ui.mutations.moved',
};

type EmailApi = NonNullable<ReturnType<typeof useEmailStore.getState>['_api']>;

/**
 * A success toast with Undo. Archive, Trash, Spam, a folder, Snooze: each
 * takes mail out of the list, and there was no way to bring it back — no Undo,
 * and nothing in Archive to move a message back to the Inbox with.
 *
 * Undo puts the rows back where they were at once (the mutation's own
 * snapshot), returns each message to the folder it came from, then re-reads.
 * It lives in the mutation, not the screen, so it still works when the screen
 * that acted has closed — archiving from the reader goes back to the list.
 */
function toastWithUndo({
  message,
  snapshot,
  reverse,
  queryClient,
  t,
  isCurrent,
  undoErrorMessage,
}: {
  message: string;
  snapshot: MessageSnapshot;
  reverse: (origins: Map<string, string>) => Promise<unknown>;
  queryClient: ReturnType<typeof useQueryClient>;
  t: (key: string) => string;
  isCurrent?: () => boolean;
  undoErrorMessage?: string;
}) {
  const origins = snapshotOrigins(snapshot);
  if (origins.size === 0) {
    toast.success(message);
    return;
  }
  toast.success(message, {
    action: {
      label: t('common.undo'),
      onClick: () => {
        if (isCurrent && !isCurrent()) return;
        restoreSnapshot(queryClient, snapshot, { reread: false });
        if (isCurrent && !isCurrent()) return;
        reverse(origins)
          .catch(() => {
            if (!isCurrent || isCurrent())
              toast.error(undoErrorMessage ?? t('ui.mutations.undoFailed'));
          })
          .finally(() => {
            if (!isCurrent || isCurrent()) invalidateMailViews(queryClient);
          });
      },
    },
  } as Record<string, unknown>);
}

/** Every message back to the folder it came from — one request per folder. */
function moveBack(
  api: EmailApi,
  origins: Map<string, string>,
  assertCurrent?: () => void,
): Promise<unknown> {
  const byMailbox = new Map<string, string[]>();
  for (const [id, mailboxId] of origins) {
    byMailbox.set(mailboxId, [...(byMailbox.get(mailboxId) ?? []), id]);
  }
  return Promise.all(
    [...byMailbox].map(async ([mailboxId, ids]) => {
      assertCurrent?.();
      const result = assertCurrent
        ? await api.bulkMoveMessages(ids, mailboxId, assertCurrent)
        : await api.bulkMoveMessages(ids, mailboxId);
      assertCurrent?.();
      return result;
    }),
  );
}

export function useArchiveMessage() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.archive,
      // Offline-first — see useToggleStar for the queue/replay rationale.
      networkMode: 'offlineFirst',
      mutationFn: async ({
        messageId,
        archiveMailboxId,
      }: {
        messageId: string;
        archiveMailboxId: string;
        kind?: MoveKind;
      }) => {
        if (!api) throw new Error('Email API not initialized');
        await api.moveMessage(messageId, archiveMailboxId);
      },
      onMutate: async (variables) => {
        const { messageId } = variables;
        await cancelMessageQueries(queryClient, messageId);
        assertMessageOwner(variables);
        // The account's own detail key: under `null` the open message was never
        // in the snapshot, and opened alone (from search, a notification) its
        // archive had nowhere to Undo to.
        const snapshot = snapshotForRollback(queryClient, messageId, userId);
        removeMessageFromList(queryClient, messageId);
        return { snapshot };
      },
      onSuccess: (_data, variables, context) => {
        const { kind = 'archive' } = variables;
        if (!api || !context) {
          toast.success(t(MOVE_TOAST[kind]));
          return;
        }
        toastWithUndo({
          message: t(MOVE_TOAST[kind]),
          snapshot: context.snapshot,
          reverse: (origins) => moveBack(api, origins),
          queryClient,
          t,
          isCurrent: () => ownsMessageOperation(variables),
        });
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.archiveFailed'));
      },
      onSettled: () => {
        // Mark stale but don't trigger immediate refetch — optimistic update is already applied
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

export function useDeleteMessage() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.delete,
      // Offline-first — see useToggleStar for the queue/replay rationale.
      networkMode: 'offlineFirst',
      mutationFn: async ({
        messageId,
        trashMailboxId,
        isInTrash,
      }: {
        messageId: string;
        trashMailboxId?: string;
        isInTrash: boolean;
      }) => {
        if (!api) throw new Error('Email API not initialized');
        if (isInTrash) {
          await api.deleteMessage(messageId, true);
        } else if (trashMailboxId) {
          await api.moveMessage(messageId, trashMailboxId);
        } else {
          await api.deleteMessage(messageId);
        }
      },
      onMutate: async (variables) => {
        const { messageId } = variables;
        await cancelMessageQueries(queryClient, messageId);
        assertMessageOwner(variables);
        const snapshot = snapshotForRollback(queryClient, messageId, userId);
        removeMessageFromList(queryClient, messageId);
        return { snapshot };
      },
      onSuccess: (_data, variables, context) => {
        const { isInTrash, trashMailboxId } = variables;
        // Deleted for good (or without a Trash to come back from): nothing to undo.
        if (isInTrash || !trashMailboxId || !api || !context) {
          toast.success(isInTrash ? t('ui.mutations.deletedForever') : t('ui.mutations.trashed'));
          return;
        }
        toastWithUndo({
          message: t('ui.mutations.trashed'),
          snapshot: context.snapshot,
          reverse: (origins) => moveBack(api, origins),
          queryClient,
          t,
          isCurrent: () => ownsMessageOperation(variables),
        });
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.deleteFailed'));
      },
      onSettled: () => {
        // Mark stale but don't trigger immediate refetch — optimistic update is already applied
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

export function useSendMessage() {
  const owner = useEmailMutationOwner(true);
  const queryClient = useQueryClient();
  type Input = Parameters<EmailApiInstance['sendMessage']>[0];
  type Result = Awaited<ReturnType<EmailApiInstance['sendMessage']>>;
  const mutation = useMutation<Result, Error, OwnedVariables<Input>, EmailMutationContext>({
    mutationKey: INBOX_MEMORY_ONLY_MUTATION_KEYS.sendMessage,
    mutationFn: async (variables) => {
      // The key travels in the mutation VARIABLES, so react-query's retry
      // re-sends the same key rather than minting a second message.
      return emailMutationApi(variables).sendMessage(variables.input);
    },
    onSettled: (_data, _error, variables) => {
      if (ownsEmailMutation(variables)) invalidateAfterSend(queryClient);
    },
  });
  return useStableOwnedEmailMutation(owner, mutation);
}

/**
 * A send changes the lists and the mailbox counts, and a send of a draft also
 * removes that draft — so its own detail and any thread it was shown in are
 * stale too.
 */
function invalidateAfterSend(queryClient: ReturnType<typeof useQueryClient>) {
  invalidateMailViews(queryClient);
}

/** A send waiting out its undo window. */
export interface PendingSend {
  /**
   * Call the send off. True when it was still waiting; false once it has gone
   * to the server, when nothing can stop it any more.
   */
  cancel: () => boolean;
  /** The invocation lost its session; this does not mean an in-flight request was cancelled. */
  abandoned: Promise<void>;
  /** Stop observing the session when the composer unmounts; the request may still complete. */
  detach: () => void;
}

export function useSendMessageWithUndo() {
  const { t } = useTranslation();
  const undoDelayMs = useInboxPrefs().prefs.undoSendSeconds * 1000;
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { oxyServices, user } = useOxy();
  const http = oxyServices.http;
  const subjectId = user?.id ?? null;
  const subscribe = useCallback(
    (notify: () => void) => http.addTokenChangeListener(notify),
    [http],
  );
  const snapshot = useCallback(() => http.getSessionEpoch(), [http]);
  const epoch = useSyncExternalStore(subscribe, snapshot, snapshot);
  const renderedOwner = useMemo(() => ({ api, epoch, subjectId }), [api, epoch, subjectId]);
  const committedOwner = useRef(renderedOwner);
  const ownerListeners = useRef(new Set<() => void>());
  useLayoutEffect(() => {
    committedOwner.current = renderedOwner;
    for (const listener of ownerListeners.current) listener();
  }, [renderedOwner]);
  const [pendingOwner, setPendingOwner] = useState<{
    api: typeof api;
    epoch: number;
    subjectId: string | null;
  } | null>(null);

  const ownsSession = useCallback(() => {
    const tokenSubject = oxyServices.session.userId;
    return (
      api !== null &&
      committedOwner.current === renderedOwner &&
      useEmailStore.getState()._api === api &&
      http.getSessionEpoch() === epoch &&
      subjectId !== null &&
      Boolean(http.getAccessToken()) &&
      (tokenSubject === null || tokenSubject === subjectId)
    );
  }, [api, epoch, http, oxyServices, renderedOwner, subjectId]);

  const sendWithUndo = useCallback(
    (
      params: Parameters<NonNullable<typeof api>['sendMessage']>[0],
      options?: {
        /**
         * The API accepted it: the message is filed in Sent and its delivery
         * follows in the background, shown on the message itself (`delivery`).
         * Safe to discard the local recovery snapshot — the server holds the
         * message, and a delivery that fails is retried from there.
         */
        onSuccess?: () => void;
        onError?: (err: unknown) => void;
        /**
         * The API refused the key: it already sent a different message for this
         * compose session (see `alreadySentUnderKey`). Not a failure — the
         * message is in Sent — so no error toast; the caller says so and closes.
         */
        onAlreadySent?: (sent: AlreadySent) => void;
        /** Undo was pressed: nothing was sent and the composer is live again. */
        onCancel?: () => void;
      },
    ): PendingSend => {
      if (!api) {
        if (committedOwner.current === renderedOwner && http.getSessionEpoch() === epoch)
          options?.onError?.(new Error('Email API not initialized'));
        return { cancel: () => false, abandoned: Promise.resolve(), detach: () => undefined };
      }
      if (!ownsSession())
        return { cancel: () => false, abandoned: Promise.resolve(), detach: () => undefined };

      // Each send owns its window. The window is the timer's, not the toast's:
      // a toast pauses while hovered or while the page is hidden, so it can
      // still offer Undo after the timer has sent the message. Once the send
      // has fired the toast is dismissed and Undo does nothing.
      let state: 'waiting' | 'cancelled' | 'fired' | 'abandoned' | 'completed' = 'waiting';
      let resolveAbandoned: () => void = () => undefined;
      let unsubscribe: () => void = () => undefined;
      const abandoned = new Promise<void>((resolve) => {
        resolveAbandoned = resolve;
      });
      const owner = { api, epoch, subjectId };
      setPendingOwner(owner);

      const abandon = () => {
        if (state !== 'waiting' && state !== 'fired') return;
        state = 'abandoned';
        clearTimeout(timer);
        toast.dismiss(toastId);
        unsubscribe();
        setPendingOwner((pending) => (pending === owner ? null : pending));
        resolveAbandoned();
      };

      const cancel = (): boolean => {
        if (state !== 'waiting') return false;
        state = 'cancelled';
        clearTimeout(timer);
        toast.dismiss(toastId);
        unsubscribe();
        setPendingOwner((pending) => (pending === owner ? null : pending));
        if (ownsSession()) options?.onCancel?.();
        return true;
      };

      const toastId = toast(t('ui.mutations.sending'), {
        // Without an undo window there is nothing to offer Undo for.
        duration: undoDelayMs || undefined,
        action: undoDelayMs
          ? {
              label: t('common.undo'),
              onClick: () => {
                if (cancel() && ownsSession()) toast(t('ui.mutations.sendCancelled'));
              },
            }
          : undefined,
      } as Record<string, unknown>);

      const timer = setTimeout(async () => {
        if (state !== 'waiting') return;
        // The account changed in the undo window. The SDK's HTTP client now
        // carries the other account's credentials, so sending would send this
        // message FROM that account. Called off, as Undo would.
        if (!ownsSession()) {
          abandon();
          return;
        }
        state = 'fired';
        toast.dismiss(toastId);

        try {
          const result = await api.sendMessage(params);
          if (!ownsSession()) {
            abandon();
            return;
          }
          state = 'completed';
          invalidateAfterSend(queryClient);

          toast.success(result.message);
          recordInboxMetric('composer_send_succeeded');
          options?.onSuccess?.();
        } catch (err: unknown) {
          if (!ownsSession()) {
            abandon();
            return;
          }
          state = 'completed';
          const alreadySent = alreadySentUnderKey(err);
          if (alreadySent) {
            invalidateAfterSend(queryClient);
            recordInboxMetric('composer_send_already_sent');
            options?.onAlreadySent?.(alreadySent);
            return;
          }
          const message = err instanceof Error ? err.message : t('compose.toast.sendFailed');
          toast.error(message);
          recordInboxMetric('composer_send_failed');
          options?.onError?.(err);
        } finally {
          unsubscribe();
          setPendingOwner((pending) => (pending === owner ? null : pending));
        }
      }, undoDelayMs);
      const checkOwner = () => {
        if (!ownsSession()) abandon();
      };
      ownerListeners.current.add(checkOwner);
      const release = http.addTokenChangeListener(checkOwner);
      let detached = false;
      unsubscribe = () => {
        if (detached) return;
        detached = true;
        ownerListeners.current.delete(checkOwner);
        release();
      };
      if (!ownsSession()) {
        abandon();
        unsubscribe();
      }

      return { cancel, abandoned, detach: () => unsubscribe() };
    },
    [api, queryClient, t, http, epoch, subjectId, renderedOwner, ownsSession, undoDelayMs],
  );

  return {
    sendWithUndo,
    isPending:
      pendingOwner !== null &&
      pendingOwner.api === api &&
      pendingOwner.epoch === epoch &&
      pendingOwner.subjectId === subjectId,
  };
}

export function useUpdateMessageLabels() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;

  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.updateLabels,
      ...RETRY_IDEMPOTENT,
      mutationFn: async ({
        messageId,
        add,
        remove,
      }: {
        messageId: string;
        add: string[];
        remove: string[];
      }) => {
        if (!api) throw new Error('Email API not initialized');
        return await api.updateLabels(messageId, add, remove);
      },
      onMutate: async (variables) => {
        const { messageId, add, remove } = variables;
        await cancelMessageQueries(queryClient, messageId);
        assertMessageOwner(variables);
        const snapshot = snapshotForRollback(queryClient, messageId, userId);
        const applyLabels = (labels: string[]): string[] => [
          ...labels.filter((l) => !remove.includes(l)),
          ...add.filter((l) => !labels.includes(l)),
        ];
        queryClient.setQueryData<Message | null>(
          emailKeys.message.detail(messageId, userId),
          (old) => (old ? { ...old, labels: applyLabels(old.labels) } : old),
        );
        assertMessageOwner(variables);
        patchMessageInList(queryClient, messageId, (m) => ({
          ...m,
          labels: applyLabels(m.labels),
        }));
        return { snapshot };
      },
      onError: (_err, variables, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        if (ownsMessageOperation(variables)) toast.error(t('ui.mutations.labelsFailed'));
      },
      onSettled: (_data, _err, variables) => {
        // The list is updated optimistically; the message, thread and search are not.
        void queryClient.invalidateQueries({
          queryKey: emailKeys.message.byId(variables.messageId),
        });
        if (ownsMessageOperation(variables)) invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

export function useTogglePin() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    (options?: { quiet?: boolean }) => {
      if (!options?.quiet) toast.error(t('ui.mutations.messageSessionUnavailable'));
    },
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.togglePin,
      ...RETRY_IDEMPOTENT,
      mutationFn: async ({ messageId, pinned }: { messageId: string; pinned: boolean }) => {
        if (!api) throw new Error('Email API not initialized');
        return await api.updateFlags(messageId, { pinned });
      },
      onMutate: async (variables: { messageId: string; pinned: boolean }) => {
        const { messageId, pinned } = variables;
        await cancelMessageQueries(queryClient, messageId);
        assertMessageOwner(variables);
        const snapshot = snapshotForRollback(queryClient, messageId, userId);
        patchMessageFlags(queryClient, messageId, userId, { pinned });
        return { snapshot };
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.pinFailed'));
      },
      onSettled: () => {
        // Re-read, not just marked stale: a pin MOVES the message — the API lists
        // pinned messages first — and the optimistic flag cannot. An unpinned
        // message sat on top of the list under its date heading until the poll.
        invalidateMailViews(queryClient);
      },
    },
    onUnavailable,
  );
}

export function useSnoozeMessage() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.snooze,
      ...RETRY_IDEMPOTENT,
      // A conversation is one mutation: one toast, and one rollback that covers
      // exactly its messages. Snoozed message by message, it showed a toast per
      // message, and one failure's rollback brought back the ones that had
      // snoozed.
      mutationFn: async (variables: { messageIds: string[]; until: string }) => {
        const { messageIds, until } = variables;
        if (!api) throw new Error('Email API not initialized');
        await eachWithConcurrency(messageIds, PER_MESSAGE_CONCURRENCY, async (id) => {
          assertMessageOwner(variables);
          await api.snoozeMessage(id, until);
          assertMessageOwner(variables);
        });
      },
      onMutate: async (variables) => {
        const { messageIds } = variables;
        await cancelMessageQueries(queryClient);
        assertMessageOwner(variables);
        const snapshot = snapshotForRollback(queryClient, messageIds, userId);
        for (const messageId of messageIds) removeMessageFromList(queryClient, messageId);
        return { snapshot };
      },
      onSuccess: (_data, variables, context) => {
        if (!api || !context) {
          toast.success(t('ui.mutations.snoozed'));
          return;
        }
        toastWithUndo({
          message: t('ui.mutations.snoozed'),
          snapshot: context.snapshot,
          reverse: (origins) =>
            eachWithConcurrency([...origins.keys()], PER_MESSAGE_CONCURRENCY, async (id) => {
              assertMessageOwner(variables);
              await api.unsnoozeMessage(id);
              assertMessageOwner(variables);
            }),
          queryClient,
          t,
          isCurrent: () => ownsMessageOperation(variables),
          undoErrorMessage: t('ui.mutations.partialMessagesFailed'),
        });
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.partialMessagesFailed'));
      },
      onSettled: () => {
        // Mark stale but don't trigger immediate refetch — optimistic update is already applied
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

export function useUnsnoozeMessage() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.unsnooze,
      ...RETRY_IDEMPOTENT,
      mutationFn: async ({ messageId }: { messageId: string }) => {
        if (!api) throw new Error('Email API not initialized');
        return await api.unsnoozeMessage(messageId);
      },
      onMutate: async (variables) => {
        const { messageId } = variables;
        // Same optimistic pattern as useSnoozeMessage: unsnoozing removes the row
        // from the current (Snoozed) view. Rollback via snapshot on error.
        await cancelMessageQueries(queryClient, messageId);
        assertMessageOwner(variables);
        const snapshot = snapshotForRollback(queryClient, messageId, userId);
        removeMessageFromList(queryClient, messageId);
        return { snapshot };
      },
      onSuccess: () => {
        toast.success(t('ui.mutations.unsnoozed'));
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.unsnoozeFailed'));
      },
      onSettled: () => {
        // Mark stale but don't trigger immediate refetch — optimistic update is already applied
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

// ─── Bulk Operations ─────────────────────────────────────────────

export function useBulkUpdateFlags() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    (_options: { quiet?: boolean } | undefined, variables: { quiet?: boolean }) => {
      if (!variables.quiet) toast.error(t('ui.mutations.messageSessionUnavailable'));
    },
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.bulkFlags,
      ...RETRY_IDEMPOTENT,
      mutationFn: async (variables: {
        messageIds: string[];
        flags: Partial<Message['flags']>;
        /** No success toast: the change is its own feedback (a conversation read on open). */
        quiet?: boolean;
      }) => {
        const { messageIds, flags } = variables;
        if (!api) throw new Error('Email API not initialized');
        return api.bulkUpdateFlags(messageIds, flags, () => assertMessageOwner(variables));
      },
      onMutate: async (variables) => {
        const { messageIds, flags } = variables;
        await queryClient.cancelQueries({ queryKey: emailKeys.messages.root });
        assertMessageOwner(variables);

        const snapshot = snapshotForRollback(queryClient, messageIds, userId);
        const prevMessages = queryClient.getQueriesData<MessagesInfinite>({
          queryKey: emailKeys.messages.root,
        });

        if (flags.seen !== undefined) {
          // Each message once: the same message is cached in every list it
          // appears in (Inbox and Starred, say), and counting it per list moved
          // the badge by two.
          const ids = new Set(messageIds);
          const seenIds = new Set<string>();
          const unseenDeltas = new Map<string, number>();
          for (const [, data] of prevMessages) {
            for (const message of flatMessages(data)) {
              if (!ids.has(message._id) || seenIds.has(message._id)) continue;
              seenIds.add(message._id);
              if (message.flags.seen !== flags.seen && message.mailboxId) {
                const delta = flags.seen ? -1 : 1;
                unseenDeltas.set(
                  message.mailboxId,
                  (unseenDeltas.get(message.mailboxId) ?? 0) + delta,
                );
              }
            }
          }
          for (const [mailboxId, delta] of unseenDeltas) {
            patchMailboxUnseen(queryClient, mailboxId, delta);
          }
        }

        // Unstarred, they leave Starred, as one message does (useToggleStar).
        if (flags.starred === false) removeMessagesFromStarredLists(queryClient, messageIds);
        // Lists, the open message and the open conversation alike.
        for (const messageId of messageIds) {
          patchMessageFlags(queryClient, messageId, userId, flags);
        }

        return { snapshot };
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.partialMessagesFailed'));
      },
      onSuccess: (_data, { quiet }) => {
        if (!quiet) toast.success(t('ui.mutations.bulkUpdated'));
      },
      onSettled: () => {
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

export function useBulkMoveMessages() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationKey: INBOX_MUTATION_KEYS.bulkMove,
      ...RETRY_IDEMPOTENT,
      mutationFn: async (variables: {
        messageIds: string[];
        mailboxId: string;
        kind?: MoveKind;
      }) => {
        const { messageIds, mailboxId } = variables;
        if (!api) throw new Error('Email API not initialized');
        return api.bulkMoveMessages(messageIds, mailboxId, () => assertMessageOwner(variables));
      },
      onMutate: async (variables) => {
        const { messageIds } = variables;
        await queryClient.cancelQueries({ queryKey: emailKeys.messages.root });
        assertMessageOwner(variables);
        const snapshot = snapshotForRollback(queryClient, messageIds, userId);
        removeMessagesFromLists(queryClient, messageIds);
        return { snapshot };
      },
      onSuccess: (_data, variables, context) => {
        const { kind = 'move' } = variables;
        if (!api || !context) {
          toast.success(t(MOVE_TOAST[kind]));
          return;
        }
        toastWithUndo({
          message: t(MOVE_TOAST[kind]),
          snapshot: context.snapshot,
          reverse: (origins) => moveBack(api, origins, () => assertMessageOwner(variables)),
          queryClient,
          t,
          isCurrent: () => ownsMessageOperation(variables),
          undoErrorMessage: t('ui.mutations.partialMessagesFailed'),
        });
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.partialMessagesFailed'));
      },
      onSettled: () => {
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

/**
 * Delete several messages: to Trash, or — for messages already in Trash —
 * for good. Bulk delete used to MOVE everything to Trash, which the server
 * skips for rows already there; in Trash the selection vanished optimistically
 * and came back on the next refresh, never deleted.
 */
export function useBulkDeleteMessages() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationFn: async (variables: {
        /** Messages to move to Trash. */
        toTrash: string[];
        /** Messages already in Trash, deleted for good. */
        permanent: string[];
        trashMailboxId?: string;
      }) => {
        const { toTrash, permanent, trashMailboxId } = variables;
        if (!api) throw new Error('Email API not initialized');
        if (toTrash.length > 0) {
          if (!trashMailboxId) throw new Error('Trash mailbox not found');
          await api.bulkMoveMessages(toTrash, trashMailboxId, () => assertMessageOwner(variables));
          assertMessageOwner(variables);
        }
        if (permanent.length > 0) {
          await api.bulkDeleteForever(permanent, () => assertMessageOwner(variables));
          assertMessageOwner(variables);
        }
      },
      onMutate: async (variables) => {
        const { toTrash, permanent } = variables;
        await queryClient.cancelQueries({ queryKey: emailKeys.messages.root });
        assertMessageOwner(variables);
        const ids = [...toTrash, ...permanent];
        const snapshot = snapshotForRollback(queryClient, ids, userId);
        removeMessagesFromLists(queryClient, ids);
        return { snapshot };
      },
      onSuccess: (_data, variables, context) => {
        const { permanent, toTrash } = variables;
        if (permanent.length > 0 || toTrash.length === 0 || !api || !context) {
          toast.success(
            permanent.length > 0 ? t('ui.mutations.deletedForever') : t('ui.mutations.trashed'),
          );
          return;
        }
        toastWithUndo({
          message: t('ui.mutations.trashed'),
          snapshot: context.snapshot,
          reverse: (origins) => moveBack(api, origins, () => assertMessageOwner(variables)),
          queryClient,
          t,
          isCurrent: () => ownsMessageOperation(variables),
          undoErrorMessage: t('ui.mutations.partialMessagesFailed'),
        });
      },
      onError: (_err, _vars, context) => {
        if (context) restoreSnapshot(queryClient, context.snapshot);
        toast.error(t('ui.mutations.partialMessagesFailed'));
      },
      onSettled: () => {
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

export function useSaveDraft() {
  const owner = useEmailMutationOwner(true);
  const queryClient = useQueryClient();
  const { user } = useOxy();
  const userId = user?.id ?? null;
  type Input = Parameters<EmailApiInstance['saveDraft']>[0];
  const mutation = useMutation<Message, Error, OwnedVariables<Input>, EmailMutationContext>({
    mutationKey: INBOX_MEMORY_ONLY_MUTATION_KEYS.saveDraft,
    mutationFn: async (variables) => emailMutationApi(variables).saveDraft(variables.input),
    // No toast here: this runs for every autosave. The composer shows the save
    // state beside the subject, and says "saved" itself when the user asked.
    //
    // What a save changes: the Drafts list (the draft appears or changes), the
    // counts, the draft's own cached copy, and — for a reply — the
    // conversation it is shown in. It used to re-read every view that shows
    // mail, every 8 seconds of typing.
    onSettled: (saved, _error, variables) => {
      if (!ownsEmailMutation(variables)) return;
      const params = variables.input;
      const drafts = queryClient
        .getQueryData<Mailbox[]>(emailKeys.mailboxes.list(userId))
        ?.find((mailbox) => mailbox.specialUse === SPECIAL_USE.DRAFTS);
      void queryClient.invalidateQueries({
        queryKey: drafts ? emailKeys.messages.mailboxScope(drafts._id) : emailKeys.messages.root,
      });
      void queryClient.invalidateQueries({ queryKey: emailKeys.mailboxes.root });
      const draftId = saved?._id ?? params.existingDraftId;
      if (draftId) {
        void queryClient.invalidateQueries({
          queryKey: emailKeys.message.byId(draftId),
          refetchType: 'none',
        });
      }
      if (params.inReplyTo) void queryClient.invalidateQueries({ queryKey: emailKeys.thread.root });
    },
  });
  return useStableOwnedEmailMutation(owner, mutation);
}

/**
 * Throw a draft away for good. A discarded draft is not mail: moving it to
 * Trash would keep it a draft there, editable and sendable from the bin.
 */
export function useDiscardDraft() {
  const owner = useEmailMutationOwner(true);
  const runtime = useOxyRuntime();
  const projection = runtime.getAccountSessionIdentity();
  const { accountId, sessionId, revision } = projection;
  const bearer = owner.http.getAccessToken();
  const queryClient = useQueryClient();
  const mutation = useMutation<void, Error, OwnedVariables<string>, EmailMutationContext>({
    mutationFn: async (variables) => {
      await emailMutationApi(variables).deleteMessage(variables.input, true);
    },
    onSettled: (_data, _error, variables) => {
      if (ownsEmailMutation(variables)) invalidateMailViews(queryClient);
    },
  });
  const { api, http, session, subjectId, checkKnownSubject, epoch } = owner;
  // Only controls error feedback. The projection is not actor authorization.
  const discardErrorNotice = useCallback((): 'current' | 'unavailable' | 'stale' => {
    const currentProjection = runtime.getAccountSessionIdentity();
    const sessionProjectionCompleted =
      accountId !== null &&
      sessionId === null &&
      currentProjection.accountId === accountId &&
      currentProjection.sessionId !== null &&
      currentProjection.revision === revision + 1 &&
      bearer !== null &&
      http.getAccessToken() === bearer;
    if (
      useEmailStore.getState()._api !== api ||
      http.getSessionEpoch() !== epoch ||
      (subjectId !== null && accountId !== subjectId) ||
      (currentProjection.revision !== revision && !sessionProjectionCompleted) ||
      (subjectId !== null && session.userId !== null && session.userId !== subjectId)
    )
      return 'stale';
    return isCurrentEmailOwner({ api, http, session, subjectId, checkKnownSubject, epoch })
      ? 'current'
      : 'unavailable';
  }, [
    api,
    http,
    session,
    subjectId,
    checkKnownSubject,
    epoch,
    runtime,
    accountId,
    sessionId,
    revision,
    bearer,
  ]);
  return { ...useStableOwnedEmailMutation(owner, mutation), discardErrorNotice };
}

/**
 * Empty Trash or Spam: delete for good EVERY message of the mailbox, not just
 * the loaded pages, in ONE request (the server sweeps). Unkeyed
 * on purpose, like `useBulkDeleteMessages`: a destructive sweep is never
 * replayed from the persisted queue.
 */
export function useEmptyMailbox() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationFn: async (variables: { mailboxId: string }) => {
        if (!api) throw new Error('Email API not initialized');
        assertMessageOwner(variables);
        assertMessageOwner(variables);
        const result = await api.emptyMailbox(variables.mailboxId);
        assertMessageOwner(variables);
        return result.deleted;
      },
      onMutate: async () => {
        await queryClient.cancelQueries({ queryKey: emailKeys.messages.root });
      },
      onSuccess: () => {
        toast.success(t('ui.mutations.emptied'));
      },
      onError: () => {
        toast.error(t('ui.mutations.emptyFailed'));
      },
      onSettled: () => {
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

/**
 * Mark EVERY unread message of a mailbox read, not just the loaded pages.
 * Unkeyed like `useEmptyMailbox`: a sweep is never replayed from the queue.
 */
export function useMarkMailboxRead() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationFn: async (variables: { mailboxId: string }) => {
        if (!api) throw new Error('Email API not initialized');
        assertMessageOwner(variables);
        const result = await api.markMailboxRead(variables.mailboxId);
        assertMessageOwner(variables);
        return result.modified;
      },
      onMutate: async () => {
        await queryClient.cancelQueries({ queryKey: emailKeys.messages.root });
      },
      onSuccess: () => {
        toast.success(t('ui.mutations.allRead'));
      },
      onError: () => {
        toast.error(t('ui.mutations.readFailed'));
      },
      onSettled: () => {
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}

/**
 * Move EVERY message of one mailbox into another, in one request ("select all"
 * for archive and restore). Unkeyed like `useEmptyMailbox`.
 */
export function useMoveMailbox() {
  const { t } = useTranslation();
  const api = useEmailStore((s) => s._api);
  const queryClient = useQueryClient();
  const onUnavailable = useCallback(
    () => toast.error(t('ui.mutations.messageSessionUnavailable')),
    [t],
  );

  return useGuardedMessageMutation(
    {
      mutationFn: async (variables: { fromMailboxId: string; toMailboxId: string }) => {
        if (!api) throw new Error('Email API not initialized');
        assertMessageOwner(variables);
        const result = await api.moveMailbox(variables.fromMailboxId, variables.toMailboxId);
        assertMessageOwner(variables);
        return result.moved;
      },
      onMutate: async () => {
        await queryClient.cancelQueries({ queryKey: emailKeys.messages.root });
      },
      onSuccess: () => {
        toast.success(t('ui.mutations.folderMoved'));
      },
      onError: () => {
        toast.error(t('ui.mutations.moveFailed'));
      },
      onSettled: () => {
        invalidateMailViews(queryClient, { views: 'stale' });
      },
    },
    onUnavailable,
  );
}
