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
| `(inbox)/conversation/[id].tsx`                    | to port (F3)                               |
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

| Need                                                                           | Where                                                                                                                     |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Glyphs: inbox, mail open/check, the editor's                                   | Bloom `runtime/icons` (`inbox`, `mailOpen`, `mailCheck`, `formatClear`, `listOrdered`, `strikethrough`, `underline`)      |
| The inbox row                                                                  | BloomUI `Mail` module, `MailRow` (from the kit's `ListMail`)                                                              |
| Swipe actions, hover actions, a row's checkbox                                 | to add to BloomUI (from the kit's `swipe-row`, `row-actions`)                                                             |
| The mail thread and message cards, the quote toggle                            | to add to BloomUI `Mail` (from the kit's `mail-thread`)                                                                   |
| A safe, inline HTML view for a message body                                    | to add to Bloom (allowlist sanitizing, no scripts, images through Oxy's proxy, links outside, themed, tested against XSS) |
| The rich text editor and its toolbar, the compose surface, the recipient field | to add to BloomUI (from the kit's `note-editor`, `mail-compose`)                                                          |
| The app's mark as a themed glyph                                               | to add to Bloom's icon set (an `oxy:` drawing)                                                                            |
| A label's own colour on a glyph                                                | to decide in Bloom (a person's chosen colour is data, not a theme role)                                                   |
| Push tokens Oxy's registry accepts                                             | the registry takes Expo tokens; Bloom's `Notifications` gives FCM ones (a contract question for oxy)                      |
