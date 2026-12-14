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
   (`.github/workflows/ci.yml`: Biome, and `bloom check`, `bloom test` and the web build against Bloom's and oxy's `main`).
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

## Where it stands (2026-12-14, afternoon)

- App (`bloom`, not pushed): F0, F1, F2's list, the home page; F3's first slices: `app/conversation/[id].bloom`
  (`components/conversation/ConversationScreen.bloom`): overview (count, subject, labels), the messages in `MailMessage`, HTML bodies
  in Bloom's `HTMLContent` (sanitised, proxied) with the quote folded (`lib/quotes`: `splitTextQuote`, `splitHtmlQuote`, tested),
  unreadable entries (Retry, Open original), mark read on open, the toolbar's moves (`lib/mail-actions`: archive, spam, delete, folders,
  labels, star, unread, pin, .eml), leaving to the next conversation. Label glyphs take the label's colour (`.seed`). 26 tests.
- F3 still to do: inline `cid:` pictures (port `useCidResolver`: signed File Manager URLs into `HTMLPolicy.inlineImages`), attachment
  tiles that open (`useOpenAttachment`), replies (InlineReply: F4's composer), snooze and reminder sheets, print, the card, highlights,
  the stale-thread banner, the AI summary and smart replies, the draft's Edit button. Side-by-side parity on the Pixel not done yet.
- Bloom, in order: #2091 (mail glyphs, queue); #2092 (`MailRow`, auto-merge on); #2094 (mirrors updater, auto-merge on); #2095 (ADR 0019,
  decided as `.seed`, with its contrast test; auto-merge on); the HTML PR (`html-content` branch, shipping); then ship `inbosh-mark`
  (after #2091) and `bloomui-mail-thread` (after #2092; it now carries `MailMessage`'s `trimmed`).
- Local only: Bloom worktree `inbox-dev` (detached: `html-content` + `inbosh-mark` merged) builds the `bloom` the app checks with
  (`CARGO_TARGET_DIR=…/inbox-glyphs/target`, binary `…/inbox-glyphs/target/debug/bloom`); delete it when both merged. `Inbox/.worktrees/Bloom`
  points at `bloomui-mail-thread`. Android `bloom check` reports duplicate BloomUI modules while it points at a worktree (oxy's packages
  resolve the Bloom mirror's `ui`): a layout artefact; it passes against the mirror.
- Push: `BLOOM_WAIT_FOR=<the last Bloom PR> git push` once the PRs above are merged, then point `Inbox/.worktrees/Bloom` back at the mirror.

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
