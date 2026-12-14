# Agent rules: the reasoning behind AGENTS.md

`AGENTS.md` is size-budgeted (`bun run validate:agents-md`), so each rule there
is one line. This file holds the reasons and the traps behind them.

## There is no backend here

Mailboxes, threads, labels, filters, federation, SMTP and webhook ingest are all
`@oxy.so/api` in OxyHQ/oxy (~8 200 lines there). This repo is a client.

Things that stay in OxyHQ/oxy and name this origin; do not "clean them up" from
there: the API's CORS allowlist (`dynamicOriginRegistry.ts`), `@oxy.so/core`'s
official-origin allowlists (`server/cors.ts`, `utils/oauthPkce.ts`) and the
tests asserting them, the seeded Oxy application's `redirectUris`, and SMTP's
ARF `reportingUA`. Deleting the first is a total outage; deleting the fourth
silently degrades outbound deliverability. `packages/inbox` was code that
moved; `inbox.oxy.so` is an origin that did not (it redirects to `inbo.sh`).

## The app is Bloom

On the `bloom` branch `packages/frontend` holds no JavaScript: `bloom check --platform web,android` is its checker and `bloom test`
its suite (docs/bloom-app.md). `bloom.json` reads BloomUI, oxy's core and services packages (and later the Gemies SDK) from the
checkouts beside this one, as CI lays them out; a worktree links them beside itself.

## Oxy conventions

- One Oxy session: `lib/session/Session.bloom`, one `OxyAccount` on Inbosh's client id. Sign-in is OxyServices'
  `OxyAccountSheet`, never a redirect to auth.oxy.so.
- Every mailbox call is `api.oxy.so/email/*` through the session's client (`lib/email-api`), which carries the bearer and refreshes it
  once after a 401.
- Theming is Bloom's: the account's colour (else blue) set once at the root with `.colorPreset`. Never a literal colour.
