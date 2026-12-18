# Inbosh on Bloom

Inbosh is moving from the Expo app (`main`, `packages/frontend`) to a pure Bloom app on the `bloom` branch: `.bloom` sources that
`bloom` compiles to the DOM (web), Kotlin/Compose (Android) and SwiftUI. It follows the path Gemies, Mention, Allo and oxy's
accounts app took. `main` keeps deploying production (the `oxy-inbox` Worker on inbo.sh and inbox.oxy.so, the Android app
`sh.inbo.app`) until `bloom` fully works and merges into it.

## The shape

`packages/frontend` is the app, in Bloom's app shape (Bloom ADR 0012):

| Folder               | What it holds                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `bloom.json`         | the app (`sh.inbo.app`, its icons, splash, Firebase config, the web's security headers) and its Bloom dependencies |
| `app/`               | the screens, routes by file: the same addresses as the Expo app                                                    |
| `components/`        | the app's views by area (`shell`, `mailbox`…), each folder a module                                                |
| `lib/`               | logic without views: the session, the mail API, the reads, the list's rules, the generated illustrations           |
| `state/`             | the app's own observable stores                                                                                    |
| `locales/`           | the Expo app's catalogs (`lib/i18n/locales/*.ts`), the same keys, as i18next JSON                                  |
| `assets/`, `public/` | the pictures, and the files the web serves as they are                                                             |

The locales were moved by a codemod (the TS dictionaries imported and written as JSON, keys sorted). Bloom's own
`bloom migrate` converts the Expo app's embedded-language files only (38 of them, 9 cleanly), so the rest is ported by hand from
the original code, module by module.

## Routes

| Expo Router                                        | Bloom                                      |
| -------------------------------------------------- | ------------------------------------------ |
| `(inbox)/index.tsx` `/`                            | `app/index.bloom`                          |
| `(inbox)/[view].tsx` `/sent`, `/drafts`…           | `app/[folder].bloom` (`view` is a keyword) |
| `(inbox)/label/[name].tsx`                         | `app/label/[name].bloom`                   |
| `(inbox)/conversation/[id].tsx`                    | `app/conversation/[id].bloom` (F3, partly) |
| `(inbox)/compose.tsx`                              | to port (F4)                               |
| `search/index.tsx`, `search/conversation/[id].tsx` | to port (F5)                               |
| `subscriptions.tsx`, `settings/*`                  | to port (F6)                               |
| `+not-found.tsx`                                   | `app/+not-found.bloom`                     |

The list lives in the shell's list panel and reads the folder from the address; the routed screen is the detail beside it from
`lg`, and takes the list's place below it for a conversation, the composer and Subscriptions (`components/shell/InboxShell.bloom`).

## Phases

1. **F0, the base.** The worktree and branch, the app's shape, the session (`OxyAccount` on Inbosh's client id), the locales, CI
   (`.github/workflows/ci.yml`: Biome, and `bloom check`, `bloom test` and the web build against the Bloom commit
   `packages/frontend/bloom.pin` names and oxy's `main`; `main`'s `bloom-pin.yml` moves the pin through the `bloom-pin/bloom` pull request).
2. **F1, the mail API and the shell.** `lib/email-api` (the `/email/*` calls and their Codable shapes, from `services/emailApi.ts`
   and `@oxy.so/contracts`), `lib/mail-reads` (the keyed queries), the sidebar (folders, labels, Compose, the account), the panels and
   the bottom bar.
3. **F2, the lists.** The folder's conversations (`lib/mail-list`: one row per conversation, the date sections, the row's time),
   BloomUI's `MailRow`, the skeleton, the empty and failed states, the next page. Then selection, swipe and hover actions, bundles,
   reminders and the daily brief.
4. **F3, the conversation.** The thread, the message body, attachments, actions, the summary, smart replies, the inline reply.
5. **F4, the composer.** Recipients, the editor, drafts, sending, scheduling, templates, AI help.
6. **F5, search.** Filters, chips, saved searches.
7. **F6, the rest.** Subscriptions, settings, snooze, Ask Alia (GemiesSDK).
8. **F7, Android and the web.** Push (`google-services.json` of `oxy-apps`), the Android build, parity on the Pixel, the beta.
9. **F8.** `bloom` merges into `main`.

## What Bloom lacked, and where it went

| Need                                                                           | Where                                                                                                                |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Glyphs: inbox, mail open/check, the editor's                                   | Bloom `runtime/icons` (`inbox`, `mailOpen`, `mailCheck`, `formatClear`, `listOrdered`, `strikethrough`, `underline`) |
| The inbox row                                                                  | BloomUI `Mail` module, `MailRow` (from the kit's `ListMail`)                                                         |
| Swipe actions, hover actions, a row's checkbox                                 | to add to BloomUI (from the kit's `swipe-row`, `row-actions`)                                                        |
| The mail thread and message cards, the quote toggle                            | BloomUI `Mail`'s `MailMessage` with its `trimmed` toggle (branch `bloomui-mail-thread`)                              |
| A safe, inline HTML view for a message body                                    | Bloom stdlib `HTML`: `sanitizeHTML`, `SafeHTML`, `HTMLContent` (web shadow root, Android WebView; iOS next)          |
| A toolbar whose actions fold into More by room (the kit's `HeaderActions`)     | to add to Bloom; the conversation's toolbar shows them all for now                                                   |
| The rich text editor and its toolbar, the compose surface, the recipient field | to add to BloomUI (from the kit's `note-editor`, `mail-compose`)                                                     |
| The app's mark as a themed glyph                                               | Bloom's icon set, `.inbosh` (an `oxy:` drawing, like Mention's mark)                                                 |
| A label's own colour on a glyph                                                | Bloom ADR 0019 (#2095): the view's `.seed(seedColor(label.color))`, its `.primary` at the theme's contrast, tested   |
| Push tokens Oxy's registry accepts                                             | the registry takes Expo tokens; Bloom's `Notifications` gives FCM ones (a contract question for oxy)                 |

## Where it stands (2026-12-17)

- The finish is under way in parallel, one area each: the composer and the inline reply (F4), the lists (F2), the conversation's
  rest (F3), search and Subscriptions (F5), settings and Ask Alia (F6), the web beta and the Android release (F7), and push (oxy's
  registry and sender learn FCM tokens, additively; Expo tokens keep working until the cutover).
- Approved by the coordinator: the beta at `beta.inbo.sh` (Worker `inbox-web`, from every push to `bloom`, its domain declared in
  its wrangler config), the production Worker `inbox-web-production` prepared and switched off, `https://beta.inbo.sh` in Inbosh's
  `webOrigins`/`redirectUris` until the cutover, FCM push in oxy. The cutover itself waits for the parity matrix and a new OK.

## Parity matrix

Updated 2026-12-18, evening. Every row is ported; what is left is the owner's side-by-side check on the Pixel (the last column).

The cutover (inbo.sh to the Bloom web, Play's production track to the Bloom app) waits until every row is **done** and checked
side by side on the Pixel, and for the coordinator's OK on the exact plan. A row is the Expo app's code (`main`,
`packages/frontend`), what replaces it here, and its state: **done** (ported, tested), **partial**, **to do**. "Pixel" is the
owner's side-by-side check, signed in with his own account.

| Area                                                                  | Expo (`main`)                                                                                             | Bloom (`bloom`)                                                                                         | State                                                                  | Pixel    |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------- |
| Session, sign-in                                                      | `app/_layout.tsx`, `OxyProvider`, `OxyAccountDialog`                                                      | `lib/session`, `OxyAccountSheet` in `app/_layout.bloom`                                                 | done                                                                   | to check |
| Mail API                                                              | `services/emailApi.ts`, `schemas/emailSchemas.ts`                                                         | `lib/email-api`                                                                                         | done (every area's calls)                                              | n/a      |
| Shell: sidebar, panels, bottom bar                                    | `MailboxShell.tsx`, `mailWorkspace.ts`, `InboxBottomBar.tsx`                                              | `components/shell`                                                                                      | done                                                                   | to check |
| Home page (signed out)                                                | `HomeLanding.tsx`, `+html.tsx`, #316, #317, #321                                                          | `components/landing`, bloom.json `siteName`, `web.noindex`                                              | done (#347, #367, #372)                                                | to check |
| Folder and label lists                                                | `InboxList.tsx`, `MessageRow.tsx`, `useMessages.ts`                                                       | `components/mailbox/MailListPanel.bloom`, `lib/mail-list`, BloomUI `MailRow`                            | done                                                                   | to check |
| Selection, bulk actions                                               | `SelectionToolbar.tsx`, `SelectAllBanner.tsx`                                                             | `SelectionToolbar.bloom`, `lib/mail-actions`, BloomUI `MailRow` (#2196)                                 | done (#349)                                                            |          |
| Swipe and hover actions                                               | `utils/messageSwipeActions.ts`, `MessageRow.tsx`                                                          | BloomUI `MailRow` swipes and actions (#2196), touch-only swipes (#2271), `RowCommands.bloom`            | done (#349, #390)                                                      |          |
| Bundles                                                               | `BundleRow.tsx`, `useBundles.ts`, `useBundleMutations.ts`                                                 | —                                                                                                       | n/a: unreachable in Expo (`bundleView` never switched on)              |          |
| Reminders                                                             | `ReminderRow.tsx`, `CreateReminderSheet.tsx`, `useReminders.ts`                                           | `ReminderRow.bloom`, `components/mail-sheets`, `lib/mail-reads/Reminders.bloom`                         | done (#332, #344)                                                      |          |
| Daily brief                                                           | `DailyBrief.tsx`, `useDailyBrief.ts`                                                                      | `DailyBrief.bloom`, `lib/email-api/BriefApi.bloom`                                                      | done (#349, #375, #405)                                                |          |
| Keyboard shortcuts                                                    | `useKeyboardShortcuts.ts`, `KeyboardShortcutsHelp.tsx`                                                    | `ListShortcuts(.web).bloom`, `ShortcutsHelp.bloom`                                                      | done (#338)                                                            |          |
| Realtime                                                              | `useInboxSocket.ts`                                                                                       | `state/mail-live` on OxyCore `OxyEvents` (oxy #2746), `lib/mail-attention`                              | done (#360, #375, #378)                                                |          |
| Conversation: thread, HTML body, quotes, inline pictures, attachments | `MessageDetail.tsx`, `HtmlBody.tsx`, `ThreadOverview.tsx`, `AttachmentPreview.tsx`, `useCidResolver.ts`   | `components/mail-conversation`, `lib/thread`, `lib/quotes`, stdlib `HTML`                               | done                                                                   | to check |
| Conversation toolbar actions                                          | `useMessageActions.ts`, `useMessageMutations.ts`                                                          | `lib/mail-actions`, BloomUI `ToolbarActions` (#2249)                                                    | done (#403, Bloom #2249)                                               | to check |
| Snooze                                                                | `SnoozeSheet.tsx`, `utils/timePresets.ts`                                                                 | `components/mail-sheets/SnoozeSheet.bloom`, `lib/time-presets`                                          | done (#332)                                                            |          |
| Print, save .eml                                                      | `utils/printMessage.ts`, `utils/saveEml.ts`                                                               | `.eml`; print via stdlib `printDocument` (#2242)                                                        | done (#357, #382)                                                      |          |
| Cards                                                                 | `components/cards/*`, `utils/calendarEvent.ts`, `utils/cardFormat.ts`                                     | conversation cards, `CardPreview` in rows                                                               | done (#357, #361)                                                      |          |
| AI summary, smart replies, highlights                                 | `ThreadSummary.tsx`, `SmartReplyChips.tsx`, `useSmartReplies.ts`                                          | summary, smart replies, tone, highlights                                                                | done (#339, #357, #368, #401)                                          |          |
| Stale thread, delivery status, undelivered                            | `StaleThreadBanner.tsx`, `DeliveryStatus.tsx`, `UndeliveredBanner.tsx`                                    | stale banner, `DeliveryNotice`, `UndeliveredBanner`                                                     | done (#339, #357, #361)                                                |          |
| Importance, sentiment, follow-up                                      | `ImportanceBadge.tsx`, `SentimentIndicator.tsx`, `useFollowUp.ts`                                         | tone and importance in the reader                                                                       | done (#339); follow-up/commitment: no screen in Expo (n/a)             |          |
| Inline reply                                                          | `InlineReply.tsx`, `ReplyParentNotice.tsx`                                                                | `InlineReply.bloom`, `ConversationReply.bloom`                                                          | done (#401)                                                            |          |
| Composer: recipients, editor, attachments                             | `MailComposer.tsx`, `ComposeForm.tsx`, `MailAddressFields.tsx`, `RichTextEditor.tsx`                      | BloomUI `RichTextEditor`, `MailComposeSurface`, `TagField` options (#2200, #2225), `MailComposer.bloom` | done (#401)                                                            |          |
| Drafts, send, edit as new                                             | `useComposeSession.ts`, `utils/compose*.ts`, `useEditAsNew.ts`                                            | `ComposeSession.bloom`, `lib/compose`                                                                   | done (#401)                                                            |          |
| Schedule send                                                         | `ScheduleSendSheet.tsx`                                                                                   | `ScheduleSendSheet.bloom`                                                                               | done (#401)                                                            |          |
| Templates                                                             | `TemplatePicker.tsx`, `useTemplates.ts`                                                                   | `TemplatePicker.bloom`                                                                                  | done (#401)                                                            |          |
| AI help in the composer                                               | `AiComposeToolbar.tsx`, `useAiCompose.ts`                                                                 | `AiComposeToolbar.bloom`                                                                                | done (#401)                                                            |          |
| Search                                                                | `search/*`, `SearchList.tsx`, `SearchFiltersBar.tsx`, `SavedSearchBar.tsx`, `useNaturalLanguageSearch.ts` | `app/search/*`, `lib/mail-search`, search screen, `pausesOffline` (#2265)                               | done (#335, #343, #358, #387, #391, #402)                              |          |
| Subscriptions                                                         | `subscriptions.tsx`, `SubscriptionsScreen.tsx`, `SubscriptionStacks.tsx`, `useUnsubscribe.ts`             | `/subscriptions`, senders' piles                                                                        | done (#353)                                                            |          |
| Settings                                                              | `settings/*` (12 routes), `components/settings/*`                                                         | `SettingsDialog` at `/settings/<page>`, `components/inbox-settings`, oxy account colours (#2756)        | done (#337, #351, #366, #379)                                          |          |
| Ask Alia                                                              | `InboxAlia.tsx`, `InboxAliaPanel.tsx`                                                                     | `components/inbox-alia` on GemiesSDK; host `suggestions` (Gemies #413)                                  | done (#340, #404; Gemies #413)                                         |          |
| Push                                                                  | `usePushRegistration.ts`, `lib/notifications/*`                                                           | FCM token with oxy (oxy #2745, #2748), `Notifications.onForeground` (#2259)                             | done (#346, #373, #388)                                                |          |
| Web beta (`beta.inbo.sh`)                                             | `deploy.yml` (Worker `oxy-inbox`)                                                                         | Worker `inbox-web`; `inbox-web-production` prepared, off                                                | done (#336); sign-in admitted (oxy #2744, #2766, seed run 50388426763) |          |
| Android release (1.3.0, build 1003000)                                | `android-release.yml` (Expo 1.2.0)                                                                        | `android-release.yml` via oxy's reusable workflow, runs only from `main`                                | prepared (#341)                                                        |          |

## The cutover plan

Nothing here has run. It needs the coordinator's OK on this exact plan, and the parity matrix complete and checked on the Pixel.
Every step runs in CI or in Cloudflare, Play or GitHub settings, by someone with that access; nothing deploys from a laptop.

### What is live now

| Surface                               | Today                                                                          | Deployed by                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| inbo.sh, inbox.oxy.so (308 → inbo.sh) | the Expo web app, Worker `oxy-inbox`                                           | `main`'s `deploy.yml`                                                                         |
| beta.inbo.sh                          | the Bloom web app, Worker `inbox-web` (noindex)                                | `bloom`'s `deploy-web-beta.yml`, on every push to `bloom`                                     |
| inbo.sh, inbox.oxy.so (Bloom)         | prepared, off: Worker `inbox-web-production`                                   | `deploy-web.yml`, only from `main` and only with `vars.BLOOM_WEB_DEPLOY == 'true'`            |
| Android `sh.inbo.app`                 | Expo 1.2.0 (1002000), OTA channel `production`                                 | `main`'s `android-release.yml` (Expo) and `publish-update.yml`                                |
| Android (Bloom)                       | 1.3.0 (1003000) on Play's internal track, before step 1                        | `main`'s `android-internal-bloom.yml` (#407: the signed build of `bloom`, internal/none only) |
| Android (Bloom), after the merge      | prepared: automatic releases wait for a production `android-native-v*` release | `bloom`'s `android-release.yml`, run only from `main`                                         |

### Before step 1

1. Every row of the parity matrix is **done**, and the owner has used beta.inbo.sh signed in, on the Pixel and a desktop.
2. Android: `android-internal-bloom.yml` (on `main`, #407) has put the signed build of `bloom` on Play's internal track: 1.3.0,
   versionCode 1003000, tag `android-native-v1.3.0`. The owner has installed it from internal testing over Expo 1.2.0 on the Pixel,
   session kept. That build is the one step 4 promotes: nothing is rebuilt after the merge.
3. The beta deploy is green on the commit to merge (`/release.txt` on beta.inbo.sh names it).
4. No pull request targets `bloom` any more (merging `bloom` deletes it: "delete branch on merge" is on and `bloom` is unprotected,
   so any PR still based on it would be closed). `bloom` is tagged `archive/bloom` first.
5. The rollback target is written down: `E = curl https://inbo.sh/release.txt`, the last Expo commit `oxy-inbox` serves.

### Steps (1 and 2 back to back, the same day: once `bloom` is on `main` no Expo hotfix can ship)

1. **Merge `bloom` into `main`**: one PR, every check green, merged with the gh CLI (a bot merge starts no deploy). Conflicts resolve
   to `bloom`'s side: `packages/frontend` is the Bloom app, `deploy.yml` and `publish-update.yml` are gone, `android-release.yml` is the
   Bloom one. Effect: `oxy-inbox` is not touched and keeps serving E on inbo.sh and its 308 on inbox.oxy.so; `deploy-web.yml` is
   skipped (the switch is off); `android-release.yml` builds nothing (its automatic runs wait until an `android-native-v*`
   release is a production one: `AUTOMATIC_AFTER_PRODUCTION`, oxy #2775; the guard holds it); no OTA is published any more, so Expo 1.2.0 keeps its last bundle. In the same PR or right after: `bloom-pin.yml` and the Gemies pin job move
   their pull requests to `main` (`base: main`).
2. **Web**: set the repository variable `BLOOM_WEB_DEPLOY=true`, then dispatch `deploy-web.yml` on `main`. After the checks, tests,
   build and the built Worker's tests, its production job moves both hosts **explicitly**, never through wrangler's implicit move:
   - `deploy/web/move-domains.mjs detach`: Cloudflare's Workers custom domains API (`GET /accounts/{id}/workers/domains?hostname=…`,
     then `DELETE …/workers/domains/{domain_id}`) detaches `inbo.sh` and `inbox.oxy.so` from `oxy-inbox`, and only from it: a host
     held by any other Worker stops the release before anything is detached. The hosts come from `wrangler.production.toml`.
   - `wrangler deploy` of `inbox-web-production`, whose config claims both hosts as custom domains (Cloudflare writes their records).
   - `move-domains.mjs wait`: polls each host once a second until the new Worker answers it (inbo.sh: this release's
     `/release.txt`; inbox.oxy.so: the app's 301 to inbo.sh, `web.hostRedirects`), and writes each host's **downtime** (seconds from
     the detach to the first answer) to the run's summary. Expected: one `wrangler deploy` plus the custom domains' activation, tens of
     seconds. The measured value goes here after the cutover: inbo.sh \_\_ s, inbox.oxy.so \_\_ s.
   - Then `deploy/web/verify.sh inbo.sh` (the page and its entry, the CSP, crawler files, a mailbox route, a 404, `/` indexable and
     the rest `noindex, follow`) and a deep link on inbox.oxy.so answered with a 301 to the same path and query on inbo.sh.
     The detach runs only in that job, only from `main`, only behind `vars.BLOOM_WEB_DEPLOY` and before the deploy
     (`.github/scripts/check-frontend-worker-targets.mjs`, tested). A later release finds both hosts on `inbox-web-production` and
     detaches nothing.
3. **Returning browsers**: the Bloom build serves a `/sw.js` that replaces the Expo service worker, empties its caches, unregisters it
   and reloads from the network; the page registers nothing. The Expo theme choice (`inbox_theme_preference`) is read once and handed to
   Bloom's appearance (Inbox #366). Check on the Pixel's Chrome after one visit: no service worker, Cache Storage empty.
4. **Android**: dispatch `android-release.yml` on `main` with `promote-version-code: 1003000`: the exact build the owner tested on the
   internal track (before step 1) goes to production as it is, no rebuild. The promotion also marks that build's GitHub release a
   production one, which is what turns the automatic releases on (at most one a day, 1.3.1 onwards): nothing is set.
5. **Clean-up, after a few days**: oxy: `https://beta.inbo.sh` out of Inbosh's `webOrigins` and `redirectUris` (the redirect URI to
   `retiredRedirectUris`), then the scoped seed. Retire the beta: `deploy-web-beta.yml`, `deploy/web/wrangler.toml` and its guard entry go,
   and the Worker `inbox-web` is deleted. After the rollback window (two weeks with no rollback), the Worker `oxy-inbox` is deleted in
   Cloudflare: no Expo Worker is kept (inbox.oxy.so is the Bloom Worker's redirect). Remove the
   one-time Expo theme read after a few months. Bind the Firebase credential to `inbosh-api` when the email backend moves there.

### Rollback

- **Web, while `oxy-inbox` still exists** (until the clean-up deletes it): first `BLOOM_WEB_DEPLOY=false`, so no release claims the
  hosts again; then in Cloudflare (Workers → `inbox-web-production` → Domains, or the API: `DELETE …/workers/domains/{id}` and
  `PUT /accounts/{id}/workers/domains` with `service: "oxy-inbox"`) detach `inbo.sh` and `inbox.oxy.so` from the Bloom Worker and
  attach both back to `oxy-inbox`. No build: `oxy-inbox` still serves E and its 308. The Expo page registers its own `/sw.js` again.
  Sign-in is unaffected (same application, same origin). After `oxy-inbox` is deleted, a rollback is a redeploy of main's last Expo
  commit's Worker, which is why the clean-up waits two weeks.
- **Android**: dispatch `android-release.yml` with `halt: true` (Play stops offering the newest release; installs stay). A versionCode
  cannot go back below 1003000: the fix is a new version, which is why step 4 goes through the internal track first.
- **Step 1 alone** changes nothing a person sees; a revert PR on `main` restores the Expo workflows.

### Differences from the Expo app at the cutover (accepted)

- Cards are not tinted: Bloom draws no tinted cards by design; the stale banner and the delivery notice use `Admonition`.
- `theme-color` follows the account's colour (Bloom's theme), not the Expo app's fixed greys.
- Subscriptions shows the shell's menu button and no Back (Bloom's toolbar rule: never both).
- Delete in Trash and Spam asks first (the Expo dialog was declared but never drawn); Mark as read marks the whole folder on the server.
- Bundles are not ported: unreachable in the Expo app (`bundleView` was never switched on).
- No web push, as in the Expo app (oxy sends no Web Push).

## Where it stands (2026-12-14, evening)

- App (`bloom`): F0, F1, F2's list, the home page; F3's first slices: `app/conversation/[id].bloom`
  (`components/mail-conversation/ConversationScreen.bloom`, module `MailConversation`: BloomUI has a `Conversation` module, and Android builds every BloomUI module beside the app's): overview (count, subject, labels), the messages in `MailMessage`, HTML bodies
  in Bloom's `HTMLContent` (sanitised, proxied) with the quote folded (`lib/quotes`: `splitTextQuote`, `splitHtmlQuote`, tested),
  inline `cid:` pictures (their files' URLs, `GET /assets/:id/url`), unreadable entries (Retry, Open original), mark read on open, the toolbar's moves (`lib/mail-actions`: archive, spam, delete, folders,
  labels, star, unread, pin, .eml), leaving to the next conversation. Label glyphs take the label's colour (`.seed`). 26 tests.
- F3 still to do: replies (InlineReply: F4's composer), snooze and reminder sheets, print, the card, highlights,
  the stale-thread banner, the AI summary and smart replies, the draft's Edit button. Side-by-side parity on the Pixel not done yet.
- Bloom (evening): all merged: #2091 (mail glyphs), #2092 (`MailRow`), #2094 (mirror updater), #2095 (ADR 0019, a label's colour
  as the view's `.seed`), #2103 (stdlib `HTML`: `sanitizeHTML`, `SafeHTML`, `HTMLContent`), #2105 (`MailMessage` with its `trimmed`
  toggle) and #2110 (the `.inbosh` glyph).
- The branch was carried from the MacBook as patches and pushed from the PC on its base, `main` at 075d5ba (#315), once those were on Bloom's
  `main` (the app checks against it). The MacBook-only worktrees named before (`inbox-dev`, `Inbox/.worktrees/Bloom`)
  are gone.
- `main` moved on since 075d5ba with the Expo home page's entity JSON-LD, footer, title and product questions (#316) and the share tags'
  page title and site name (#317): port them to `HomeLanding` and the web head before F8.

## Where it stood (2026-12-14, morning)

- App: F0 and F1 done; F2's list, the home page, the reply rules and the conversation's reads are in. Not pushed yet: it needs the Bloom
  changes below on Bloom's `main` (push with `BLOOM_WAIT_FOR=<the last one> git push`).
- Bloom, in order: #2091 (mail glyphs, in the queue); #2092 (`MailRow`, open, auto-merge to turn on); the `.inbosh` mark (branch
  `inbosh-mark`, stacked on #2091: ship after it merges); `MailMessage` (branch `bloomui-mail-thread`, stacked on #2092); the mirror
  updater keeping this repository (branch `mirrors-inbox`); ADR 0019 `Color.data` for a label's colour (branch `data-tint-proposal`).
- Known: the compact bottom bar's empty accessory row is Bloom#2089's fix, not this app's. inbo.sh's live home page text is not the
  code on `main`; the port follows the code.
- `bloom migrate`'s gaps on this app: Bloom#2093.
- Next: the conversation screen (`MailMessage` in a thread, the safe HTML body view in Bloom with XSS tests), the row's swipe and hover
  actions in BloomUI, then the composer (F4), search (F5) and the rest (F6).
