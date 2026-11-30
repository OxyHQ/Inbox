/**
 * Email API client
 *
 * Wraps the Oxy email REST API for use in the Inbox app.
 * Uses OxyServices.http for automatic auth and CSRF handling.
 * All responses validated with zod schemas at runtime.
 */

import { chunk } from '@oxy.so/utils/text';
import { z } from 'zod';
import type { OxyServices } from '@oxy.so/core';

// Runtime schemas + inferred types live in `@/schemas/emailSchemas`. They are
// re-exported here so existing `@/services/emailApi` imports keep working.
import {
  MessageSchema,
  MailboxSchema,
  LabelSchema,
  PaginationSchema,
  QuotaUsageSchema,
  EmailSettingsSchema,
  SubscriptionSchema,
  UnsubscribeResultSchema,
  BundleSchema,
  ReminderSchema,
  ContactSuggestionSchema,
  ContactSchema,
  EmailFilterSchema,
  EmailTemplateSchema,
  SavedEmailSearchSchema,
  SendResultSchema,
} from '@/schemas/emailSchemas';
import { recordInboxMetric } from '@/utils/inboxTelemetry';
import { noteOwnChange } from '@/utils/ownChanges';
import type {
  RecipientInput,
  Message,
  UnreadableMessage,
  Mailbox,
  Label,
  Pagination,
  MessageFlags,
  QuotaUsage,
  EmailSettings,
  Subscription,
  UnsubscribeResult,
  Bundle,
  Reminder,
  ContactSuggestion,
  Contact,
  EmailFilter,
  EmailFilterCondition,
  EmailFilterAction,
  EmailTemplate,
  SavedEmailSearch,
  SavedEmailSearchFilters,
  SendResult,
} from '@/schemas/emailSchemas';

export * from '@/schemas/emailSchemas';

type HttpService = OxyServices['http'];

// ─── Response Helpers ──────────────────────────────────────────────

// HttpService.unwrapResponse() already strips the { data: ... } wrapper for
// non-paginated responses and returns paginated { data, pagination } as-is.
// So http.get() returns the inner value directly (or { data, pagination } for
// paginated endpoints). No extra unwrapping needed here.

interface PaginatedResult<T> {
  data: T[];
  pagination: Pagination;
}

export interface EmailSearchOptions {
  q?: string;
  from?: string;
  to?: string;
  subject?: string;
  hasAttachment?: boolean;
  dateAfter?: string;
  dateBefore?: string;
  mailbox?: string;
  starred?: boolean;
  unread?: boolean;
  label?: string;
  limit?: number;
  offset?: number;
  cursor?: string;
}

/**
 * A read that returns several messages. `unreadable` holds the rows the API
 * sent that fail the schema — reported, and shown degraded by the UI, never
 * silently dropped.
 */
export interface ThreadData {
  messages: Message[];
  unreadable: UnreadableMessage[];
}

export interface BundledMessages {
  primary: Message[];
  primaryUnreadable: UnreadableMessage[];
  bundles: {
    bundle: Bundle;
    messages: Message[];
    unreadable: UnreadableMessage[];
    unreadCount: number;
  }[];
  pagination: Pagination;
}

function readString(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === 'string' ? field : null;
}

/**
 * What can still be read from a row that failed the schema: enough to show the
 * user that a message IS there and let them open it, never enough to mistake
 * it for a `Message`.
 */
function toUnreadable(item: unknown): UnreadableMessage {
  const from =
    typeof item === 'object' && item !== null ? (item as { from?: unknown }).from : undefined;
  return {
    kind: 'unreadable',
    _id: readString(item, '_id'),
    from: readString(from, 'name') || readString(from, 'address'),
    subject: readString(item, 'subject'),
    receivedAt: readString(item, 'receivedAt') ?? readString(item, 'date'),
  };
}

/**
 * Parse an array of messages.
 *
 * A row that fails the schema is a CONTRACT bug between this client and the
 * API, never a "stale cache item": the Ramp verification mails vanished from
 * the inbox because an attachment's `contentId: null` failed here and the row
 * was skipped without a word. So a failure is reported, loudly and in
 * production, with the fields that failed — never the message content — and
 * the row comes back as an `UnreadableMessage` for the list to show.
 */
function parseMessageList(
  items: unknown,
  source: string,
): { messages: Message[]; unreadable: UnreadableMessage[] } {
  const messages: Message[] = [];
  const unreadable: UnreadableMessage[] = [];
  if (!Array.isArray(items)) return { messages, unreadable };
  for (const item of items) {
    const result = MessageSchema.safeParse(item);
    if (result.success) {
      messages.push(result.data);
      continue;
    }
    const row = toUnreadable(item);
    console.error('[inbox] message failed schema validation', {
      source,
      id: row._id,
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    recordInboxMetric('message_parse_failed');
    unreadable.push(row);
  }
  return { messages, unreadable };
}

/**
 * A single message the API sent that fails the schema, with what can still be
 * read of it — the same `UnreadableMessage` a list row degrades to.
 */
export class UnreadableMessageError extends Error {
  constructor(
    readonly unreadable: UnreadableMessage,
    readonly issues: z.ZodError['issues'],
  ) {
    super('The message failed schema validation');
    this.name = 'UnreadableMessageError';
  }
}

/**
 * A single-message read. Throws an `UnreadableMessageError` — the reader shows
 * the unreadable entry with its source download, as a conversation does, since
 * a retry parses the same row again — and reports the failing fields exactly
 * as a list row would.
 */
function parseMessageStrict(item: unknown, source: string): Message {
  const result = MessageSchema.safeParse(item);
  if (result.success) return result.data;
  console.error('[inbox] message failed schema validation', {
    source,
    id: readString(item, '_id'),
    issues: result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  });
  recordInboxMetric('message_parse_failed');
  throw new UnreadableMessageError(toUnreadable(item), result.error.issues);
}

/** Long enough for a synchronous SMTP relay; see `sendMessage`. */
/** The most message ids one bulk request may carry (`bulk*Schema` in the API). */
export const BULK_LIMIT = 100;

const BulkResultSchema = z.object({ matched: z.number(), modified: z.number() });

async function inBatches(
  ids: string[],
  run: (batch: string[]) => Promise<{ matched: number; modified: number }>,
  assertCurrent?: () => void,
): Promise<{ matched: number; modified: number }> {
  const total = { matched: 0, modified: 0 };
  for (const batch of chunk(ids, BULK_LIMIT)) {
    // Live callers can fence each batch; omitted for existing replay callers.
    assertCurrent?.();
    const result = await run(batch);
    assertCurrent?.();
    total.matched += result.matched;
    total.modified += result.modified;
  }
  return total;
}

// ─── API Client ────────────────────────────────────────────────────

/**
 * What a read is bound to. React Query passes the `signal` of the query that
 * asked, and aborts it when the answer is no longer wanted — a superseded
 * refetch, a list scrolled away from, a search retyped. Without it every
 * cancelled read still ran to completion over the network.
 */
export interface ReadScope {
  signal?: AbortSignal;
}

/** `POST /email/import`'s per-request file limit (`IMPORT_MAX_FILES` in OxyHQ/oxy). */
export const EML_IMPORT_MAX_FILES_PER_REQUEST = 5;
/** Byte budget per import request, well under the proxy's 100 MB body cap. */
export const EML_IMPORT_MAX_BYTES_PER_REQUEST = 48 * 1024 * 1024;

/**
 * Split files into import batches, in order: at most
 * {@link EML_IMPORT_MAX_FILES_PER_REQUEST} files and
 * {@link EML_IMPORT_MAX_BYTES_PER_REQUEST} bytes each.
 */
export function batchImportFiles<T extends { size: number }>(files: readonly T[]): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let bytes = 0;
  for (const file of files) {
    const full = current.length >= EML_IMPORT_MAX_FILES_PER_REQUEST;
    const over = current.length > 0 && bytes + file.size > EML_IMPORT_MAX_BYTES_PER_REQUEST;
    if (full || over) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(file);
    bytes += file.size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export function createEmailApi(http: HttpService) {
  return {
    // ─── Mailboxes ──────────────────────────────────────────────────

    async listMailboxes({ signal }: ReadScope = {}): Promise<Mailbox[]> {
      const res = await http.get('/email/mailboxes', { signal });
      return z.array(MailboxSchema).parse(res);
    },

    async createMailbox(name: string, parentPath?: string): Promise<Mailbox> {
      const res = await http.post('/email/mailboxes', { name, parentPath });
      return MailboxSchema.parse(res);
    },

    async deleteMailbox(mailboxId: string): Promise<void> {
      await http.delete(`/email/mailboxes/${mailboxId}`);
    },

    /** Delete for good every message of Trash or Spam: one request, done server-side. */
    async emptyMailbox(mailboxId: string): Promise<{ deleted: number }> {
      const res = await http.post(`/email/mailboxes/${mailboxId}/empty`);
      return z.object({ deleted: z.number() }).parse(res);
    },

    /** Move every message of one mailbox into another: one request, done server-side. */
    async moveMailbox(fromMailboxId: string, toMailboxId: string): Promise<{ moved: number }> {
      const res = await http.post(`/email/mailboxes/${fromMailboxId}/move`, {
        mailboxId: toMailboxId,
      });
      return z.object({ moved: z.number() }).parse(res);
    },

    /** Mark every unread message of a mailbox read: one request, done server-side. */
    async markMailboxRead(mailboxId: string): Promise<{ modified: number }> {
      const res = await http.post(`/email/mailboxes/${mailboxId}/read`);
      return z.object({ modified: z.number() }).parse(res);
    },

    // ─── Messages ───────────────────────────────────────────────────

    async listMessages(
      options: {
        mailboxId?: string;
        starred?: boolean;
        label?: string;
        limit?: number;
        offset?: number;
        cursor?: string;
        unseenOnly?: boolean;
      } = {},
      { signal }: ReadScope = {},
    ): Promise<{ data: Message[]; unreadable: UnreadableMessage[]; pagination: Pagination }> {
      const params: Record<string, string> = {};
      if (options.mailboxId) params.mailbox = options.mailboxId;
      if (options.starred) params.starred = 'true';
      if (options.label) params.label = options.label;
      if (options.limit !== undefined) params.limit = String(options.limit);
      if (options.offset !== undefined) params.offset = String(options.offset);
      // The first page has no cursor: `''` is what the infinite query starts
      // from, and `cursor=` is a cursor the API has to parse, not its absence.
      if (options.cursor) params.cursor = options.cursor;
      if (options.unseenOnly) params.unseen = 'true';

      const res = (await http.get('/email/messages', {
        params,
        signal,
      })) as PaginatedResult<unknown>;
      const { messages, unreadable } = parseMessageList(res.data, 'list');
      return {
        data: messages,
        unreadable,
        pagination: PaginationSchema.parse(res.pagination),
      };
    },

    async getMessage(messageId: string, { signal }: ReadScope = {}): Promise<Message> {
      const res = await http.get(`/email/messages/${messageId}`, { signal });
      return parseMessageStrict(res, 'detail');
    },

    async getThread(messageId: string, { signal }: ReadScope = {}): Promise<ThreadData> {
      const res = await http.get(`/email/messages/${messageId}/thread`, { signal });
      return parseMessageList(res, 'thread');
    },

    async updateFlags(messageId: string, flags: Partial<MessageFlags>): Promise<Message> {
      noteOwnChange([messageId]);
      const res = await http.put(`/email/messages/${messageId}/flags`, { flags });
      return MessageSchema.parse(res);
    },

    async updateLabels(messageId: string, add: string[], remove: string[]): Promise<Message> {
      noteOwnChange([messageId]);
      const res = await http.put(`/email/messages/${messageId}/labels`, { add, remove });
      return MessageSchema.parse(res);
    },

    async moveMessage(messageId: string, mailboxId: string): Promise<Message> {
      noteOwnChange([messageId]);
      const res = await http.post(`/email/messages/${messageId}/move`, { mailboxId });
      return MessageSchema.parse(res);
    },

    async snoozeMessage(messageId: string, until: string): Promise<Message> {
      noteOwnChange([messageId]);
      const res = await http.post(`/email/messages/${messageId}/snooze`, { until });
      return MessageSchema.parse(res);
    },

    async unsnoozeMessage(messageId: string): Promise<Message> {
      noteOwnChange([messageId]);
      const res = await http.post(`/email/messages/${messageId}/unsnooze`);
      return MessageSchema.parse(res);
    },

    async deleteMessage(messageId: string, permanent = false): Promise<void> {
      noteOwnChange([messageId]);
      const params = permanent ? '?permanent=true' : '';
      await http.delete(`/email/messages/${messageId}${params}`);
    },

    // ─── Bulk Operations ──────────────────────────────────────────────

    // The API takes at most BULK_LIMIT ids per request, and one conversation
    // can hold more than that: a selection or a long thread is sent in batches,
    // one after another. Both operations set state, so a batch that is repeated
    // after a partial failure does no harm.
    async bulkUpdateFlags(
      messageIds: string[],
      flags: Partial<MessageFlags>,
      assertCurrent?: () => void,
    ): Promise<{ matched: number; modified: number }> {
      assertCurrent?.();
      noteOwnChange(messageIds);
      return inBatches(
        messageIds,
        async (batch) => {
          const res = await http.post('/email/messages/bulk/flags', { messageIds: batch, flags });
          return BulkResultSchema.parse(res);
        },
        assertCurrent,
      );
    },

    /** Delete for good, a hundred ids a request: was one DELETE per message. */
    async bulkDeleteForever(
      messageIds: string[],
      assertCurrent?: () => void,
    ): Promise<{ matched: number; modified: number }> {
      assertCurrent?.();
      noteOwnChange(messageIds);
      return inBatches(
        messageIds,
        async (batch) => {
          const res = await http.post('/email/messages/bulk/delete', { messageIds: batch });
          return BulkResultSchema.parse(res);
        },
        assertCurrent,
      );
    },

    async bulkMoveMessages(
      messageIds: string[],
      mailboxId: string,
      assertCurrent?: () => void,
    ): Promise<{ matched: number; modified: number }> {
      assertCurrent?.();
      noteOwnChange(messageIds);
      return inBatches(
        messageIds,
        async (batch) => {
          const res = await http.post('/email/messages/bulk/move', {
            messageIds: batch,
            mailboxId,
          });
          return BulkResultSchema.parse(res);
        },
        assertCurrent,
      );
    },

    // ─── Labels ─────────────────────────────────────────────────────

    async listLabels(): Promise<Label[]> {
      const res = await http.get('/email/labels');
      return z.array(LabelSchema).parse(res);
    },

    async createLabel(name: string, color: string): Promise<Label> {
      const res = await http.post('/email/labels', { name, color });
      return LabelSchema.parse(res);
    },

    async updateLabel(labelId: string, updates: { name?: string; color?: string }): Promise<Label> {
      const res = await http.put(`/email/labels/${labelId}`, updates);
      return LabelSchema.parse(res);
    },

    async deleteLabel(labelId: string): Promise<void> {
      await http.delete(`/email/labels/${labelId}`);
    },

    // ─── Compose ────────────────────────────────────────────────────

    async sendMessage(message: {
      to: RecipientInput[];
      cc?: RecipientInput[];
      bcc?: RecipientInput[];
      subject: string;
      text?: string;
      html?: string;
      inReplyTo?: string;
      references?: string[];
      attachments?: { fileId: string; contentId?: string; isInline?: boolean }[];
      scheduledAt?: string;
      /**
       * Row id of the draft this message was composed from. The API removes the
       * draft once the message is sent or scheduled.
       */
      draftId?: string;
      /** Required: one per compose session, see `utils/sendIdempotency.ts`. */
      idempotencyKey: string;
    }): Promise<SendResult> {
      const { idempotencyKey, ...payload } = message;
      // The API files the message in Sent and answers before it talks to any
      // relay, so the SDK's default timeout is ample. `retry` is safe only
      // because the key makes a repeat the same message.
      const res = await http.post('/email/messages', payload, {
        headers: { 'Idempotency-Key': idempotencyKey },
        cache: false,
        retry: true,
      });
      return SendResultSchema.parse(res);
    },

    /**
     * Deliver a message whose delivery failed again, now, with a fresh retry
     * budget. Answers with the message, its delivery back at `sending`.
     */
    async retryDelivery(messageId: string): Promise<Message> {
      const res = await http.post(`/email/messages/${messageId}/delivery/retry`);
      return MessageSchema.parse(res);
    },

    async saveDraft(draft: {
      to?: RecipientInput[];
      cc?: RecipientInput[];
      bcc?: RecipientInput[];
      subject?: string;
      text?: string;
      html?: string;
      inReplyTo?: string;
      references?: string[];
      attachments?: { fileId: string; contentId?: string; isInline?: boolean }[];
      existingDraftId?: string;
      expectedRevision?: number;
    }): Promise<Message> {
      const res = await http.post('/email/drafts', draft);
      return MessageSchema.parse(res);
    },

    // ─── Search ─────────────────────────────────────────────────────

    async search(
      options: EmailSearchOptions = {},
      { signal }: ReadScope = {},
    ): Promise<{ data: Message[]; unreadable: UnreadableMessage[]; pagination: Pagination }> {
      const params: Record<string, string> = {};
      const readStateOperator =
        options.unread === undefined ? undefined : options.unread ? 'is:unread' : 'is:read';
      const query = [readStateOperator, options.q].filter(Boolean).join(' ');
      if (query) params.q = query;
      if (options.from) params.from = options.from;
      if (options.to) params.to = options.to;
      if (options.subject) params.subject = options.subject;
      if (options.hasAttachment) params.hasAttachment = 'true';
      if (options.dateAfter) params.dateAfter = options.dateAfter;
      if (options.dateBefore) params.dateBefore = options.dateBefore;
      if (options.mailbox) params.mailbox = options.mailbox;
      if (options.starred) params.starred = 'true';
      if (options.label) params.label = options.label;
      if (options.limit !== undefined) params.limit = String(options.limit);
      if (options.offset !== undefined) params.offset = String(options.offset);
      if (options.cursor) params.cursor = options.cursor;

      const res = (await http.get('/email/search', { params, signal })) as PaginatedResult<unknown>;
      const { messages, unreadable } = parseMessageList(res.data, 'search');
      return {
        data: messages,
        unreadable,
        pagination: PaginationSchema.parse(res.pagination),
      };
    },

    async listSavedSearches(): Promise<SavedEmailSearch[]> {
      const res = await http.get('/email/saved-searches');
      return z.array(SavedEmailSearchSchema).parse(res);
    },

    async createSavedSearch(data: {
      name: string;
      query: string;
      filters: SavedEmailSearchFilters;
      order?: number;
    }): Promise<SavedEmailSearch> {
      const res = await http.post('/email/saved-searches', data);
      return SavedEmailSearchSchema.parse(res);
    },

    async deleteSavedSearch(savedSearchId: string): Promise<void> {
      await http.delete(`/email/saved-searches/${savedSearchId}`);
    },

    // ─── Quota ──────────────────────────────────────────────────────

    async getQuota(): Promise<QuotaUsage> {
      const res = await http.get('/email/quota');
      return QuotaUsageSchema.parse(res);
    },

    // ─── Settings ───────────────────────────────────────────────────

    async getSettings(): Promise<EmailSettings> {
      const res = await http.get('/email/settings');
      return EmailSettingsSchema.parse(res);
    },

    async updateSettings(settings: {
      signature?: string;
      autoReply?: Partial<EmailSettings['autoReply']>;
      autoForwardTo?: string;
      autoForwardKeepCopy?: boolean;
    }): Promise<void> {
      await http.put('/email/settings', settings);
    },

    // ─── Subscriptions ───────────────────────────────────────────────

    async listSubscriptions(
      options: { limit?: number; offset?: number } = {},
    ): Promise<{ data: Subscription[]; pagination: Pagination }> {
      const params: Record<string, string> = {};
      if (options.limit !== undefined) params.limit = String(options.limit);
      if (options.offset !== undefined) params.offset = String(options.offset);

      const res = (await http.get('/email/subscriptions', {
        params,
      })) as PaginatedResult<Subscription>;
      return {
        data: z.array(SubscriptionSchema).parse(res.data),
        pagination: PaginationSchema.parse(res.pagination),
      };
    },

    async unsubscribe(
      senderAddress: string,
      method?: 'list-unsubscribe' | 'block',
    ): Promise<UnsubscribeResult> {
      const res = await http.post('/email/subscriptions/unsubscribe', {
        senderAddress,
        method,
      });
      return UnsubscribeResultSchema.parse(res);
    },

    // ─── Bundles ────────────────────────────────────────────────────

    async listBundles(): Promise<Bundle[]> {
      const res = await http.get('/email/bundles');
      return z.array(BundleSchema).parse(res);
    },

    async updateBundle(
      bundleId: string,
      updates: { enabled?: boolean; collapsed?: boolean; matchLabels?: string[]; order?: number },
    ): Promise<Bundle> {
      const res = await http.put(`/email/bundles/${bundleId}`, updates);
      return BundleSchema.parse(res);
    },

    async listBundledMessages(
      options: { mailboxId?: string; limit?: number; offset?: number } = {},
    ): Promise<BundledMessages> {
      const params: Record<string, string> = {};
      if (options.mailboxId) params.mailbox = options.mailboxId;
      if (options.limit !== undefined) params.limit = String(options.limit);
      if (options.offset !== undefined) params.offset = String(options.offset);

      const res = (await http.get('/email/messages/bundled', { params })) as {
        data: {
          primary: unknown[];
          bundles: { bundle: unknown; messages: unknown[]; unreadCount: number }[];
        };
        pagination: Pagination;
      };
      const primary = parseMessageList(res.data.primary, 'bundles.primary');
      return {
        primary: primary.messages,
        primaryUnreadable: primary.unreadable,
        bundles: res.data.bundles.map((b) => {
          const { messages, unreadable } = parseMessageList(b.messages, 'bundles.bundle');
          // `unreadCount` is the server's count over the raw rows, so a row
          // this client cannot read is still counted there.
          return {
            bundle: BundleSchema.parse(b.bundle),
            messages,
            unreadable,
            unreadCount: b.unreadCount,
          };
        }),
        pagination: PaginationSchema.parse(res.pagination),
      };
    },

    // ─── Reminders ────────────────────────────────────────────────

    async createReminder(data: {
      text: string;
      remindAt: string;
      relatedMessageId?: string;
    }): Promise<Reminder> {
      const res = await http.post('/email/reminders', data);
      return ReminderSchema.parse(res);
    },

    async listReminders(
      options: { includeCompleted?: boolean; limit?: number; offset?: number } = {},
    ): Promise<{ data: Reminder[]; pagination: Pagination }> {
      const params: Record<string, string> = {};
      if (options.includeCompleted) params.completed = 'true';
      if (options.limit !== undefined) params.limit = String(options.limit);
      if (options.offset !== undefined) params.offset = String(options.offset);

      const res = (await http.get('/email/reminders', { params })) as PaginatedResult<Reminder>;
      return {
        data: z.array(ReminderSchema).parse(res.data),
        pagination: PaginationSchema.parse(res.pagination),
      };
    },

    async getReminder(reminderId: string): Promise<Reminder> {
      const res = await http.get(`/email/reminders/${reminderId}`);
      return ReminderSchema.parse(res);
    },

    async updateReminder(
      reminderId: string,
      updates: {
        text?: string;
        remindAt?: string;
        completed?: boolean;
        pinned?: boolean;
        snoozedUntil?: string | null;
      },
    ): Promise<Reminder> {
      const res = await http.put(`/email/reminders/${reminderId}`, updates);
      return ReminderSchema.parse(res);
    },

    async deleteReminder(reminderId: string): Promise<void> {
      await http.delete(`/email/reminders/${reminderId}`);
    },

    // ─── Contacts ────────────────────────────────────────────────────

    async suggestContacts(query: string, signal?: AbortSignal): Promise<ContactSuggestion[]> {
      const res = await http.get('/email/contacts/suggest', {
        params: { q: query },
        signal,
      });
      const parsed = z.object({ data: z.array(ContactSuggestionSchema) }).parse(res);
      return parsed.data;
    },

    async listContacts(
      options: { q?: string; starred?: boolean; limit?: number; offset?: number } = {},
    ): Promise<{ data: Contact[]; pagination: Pagination }> {
      const params: Record<string, string> = {};
      if (options.q) params.q = options.q;
      if (options.starred) params.starred = 'true';
      if (options.limit !== undefined) params.limit = String(options.limit);
      if (options.offset !== undefined) params.offset = String(options.offset);

      const res = (await http.get('/email/contacts', { params })) as PaginatedResult<Contact>;
      return {
        data: z.array(ContactSchema).parse(res.data),
        pagination: PaginationSchema.parse(res.pagination),
      };
    },

    async createContact(data: {
      name: string;
      email: string;
      company?: string;
      notes?: string;
      starred?: boolean;
    }): Promise<Contact> {
      const res = await http.post('/email/contacts', data);
      return ContactSchema.parse(res);
    },

    async updateContact(
      contactId: string,
      updates: {
        name?: string;
        email?: string;
        company?: string;
        notes?: string;
        starred?: boolean;
      },
    ): Promise<Contact> {
      const res = await http.put(`/email/contacts/${contactId}`, updates);
      return ContactSchema.parse(res);
    },

    async deleteContact(contactId: string): Promise<void> {
      await http.delete(`/email/contacts/${contactId}`);
    },

    // ─── Templates ────────────────────────────────────────────────────

    async listTemplates(): Promise<EmailTemplate[]> {
      const res = await http.get('/email/templates');
      return z.array(EmailTemplateSchema).parse(res);
    },

    async createTemplate(data: {
      name: string;
      subject?: string;
      body: string;
    }): Promise<EmailTemplate> {
      const res = await http.post('/email/templates', data);
      return EmailTemplateSchema.parse(res);
    },

    async updateTemplate(
      templateId: string,
      updates: { name?: string; subject?: string; body?: string },
    ): Promise<EmailTemplate> {
      const res = await http.put(`/email/templates/${templateId}`, updates);
      return EmailTemplateSchema.parse(res);
    },

    async deleteTemplate(templateId: string): Promise<void> {
      await http.delete(`/email/templates/${templateId}`);
    },

    // ─── Filters ─────────────────────────────────────────────────────

    async listFilters(): Promise<EmailFilter[]> {
      const res = await http.get('/email/filters');
      return z.array(EmailFilterSchema).parse(res);
    },

    async createFilter(data: {
      name: string;
      enabled?: boolean;
      conditions: EmailFilterCondition[];
      matchAll?: boolean;
      actions: EmailFilterAction[];
      order?: number;
    }): Promise<EmailFilter> {
      const res = await http.post('/email/filters', data);
      return EmailFilterSchema.parse(res);
    },

    async updateFilter(
      filterId: string,
      updates: {
        name?: string;
        enabled?: boolean;
        conditions?: EmailFilterCondition[];
        matchAll?: boolean;
        actions?: EmailFilterAction[];
        order?: number;
      },
    ): Promise<EmailFilter> {
      const res = await http.put(`/email/filters/${filterId}`, updates);
      return EmailFilterSchema.parse(res);
    },

    async deleteFilter(filterId: string): Promise<void> {
      await http.delete(`/email/filters/${filterId}`);
    },

    // ─── Import / Export ────────────────────────────────────────────

    /**
     * Export a message as .eml file. Returns the raw content as a string.
     * The caller is responsible for triggering the download.
     */
    async exportMessage(messageId: string): Promise<{ content: string; filename: string }> {
      // The export endpoint responds with `message/rfc822`; HttpService returns
      // non-JSON content types as raw text.
      const res = await http.get<string>(`/email/messages/${messageId}/export`, {
        headers: { Accept: 'message/rfc822' },
      });
      return {
        content: res,
        filename: 'message.eml',
      };
    },

    /**
     * Import .eml files. Returns the count of successfully imported messages.
     *
     * Sent in batches: `POST /email/import` takes at most
     * {@link EML_IMPORT_MAX_FILES_PER_REQUEST} files per request, and no
     * request body may approach the Cloudflare proxy's 100 MB cap in front of
     * api.oxy.so, so each batch also stays under
     * {@link EML_IMPORT_MAX_BYTES_PER_REQUEST}. A file larger than that budget
     * travels alone (the API refuses anything over its own 25 MiB per-file
     * limit). Counts are summed across batches.
     */
    async importMessages(files: File[]): Promise<{ imported: number; total: number }> {
      const parse = z.object({ imported: z.number(), total: z.number() });
      let imported = 0;
      let total = 0;
      for (const batch of batchImportFiles(files)) {
        const formData = new FormData();
        for (const file of batch) {
          formData.append('files', file, file.name);
        }
        const res = parse.parse(await http.post('/email/import', formData));
        imported += res.imported;
        total += res.total;
      }
      return { imported, total };
    },
  };
}

export type EmailApiInstance = ReturnType<typeof createEmailApi>;
