# Inbox

**Inbosh by Oxy** — the email client at [inbo.sh](https://inbo.sh).
Expo Router, web (static export → a Cloudflare Worker) and Android.

Extracted from [OxyHQ/oxy](https://github.com/OxyHQ/oxy) (`packages/inbox`)
with its history intact.

## Getting started

```bash
bun install
bun run dev        # Expo dev server on port 8103 (press w for web)
bun run lint       # read-only Biome + Expo ESLint (format / lint:fix write)
bun run typecheck
bun run test       # jest — NOT `bun test`, which ignores jest.config.js
bun run check      # what CI runs: lint, typecheck, test and the repo's validators
bun run build      # writes _headers, then `expo export --platform web`
```

The web build lands in `packages/frontend/dist`.

## There is no backend here

Mailboxes, threads, labels, filters, federation, SMTP and webhook ingest are all
`@oxy.so/api` in [OxyHQ/oxy](https://github.com/OxyHQ/oxy), served from
`api.oxy.so`. This repo is a client. Add an email capability there and consume it
through `@oxy.so/services` / `@oxy.so/core` — never a second copy.

## AI routing

Inbox keeps product inference and agent conversation separate:

- Compose assistance, daily brief, natural-language search, smart replies and
  thread summaries call the authenticated `/email/ai/*` routes on Oxy. Oxy
  bounds the data and prompt and executes it through Kaana at the `instant`
  power level (routing profile `power-instant`, the cheapest), which Oxy owns:
  this client never sends a model or routing profile. The concrete model that
  ran is recorded by Oxy, not returned to the app.
- “Ask Gemies” and voice are Gemies agent capabilities through
  `@gemies/sdk` and `https://api.gemies.ai`; they do not use the removed
  Oxy-to-Alia completion proxy.

No provider credential belongs in this app or its environment. Hosted provider
keys are encrypted in Kaana's PostgreSQL/KMS-backed credential store.

## Configuration

There is almost none. Inbox ships to one environment, so the API origin, the
sign-in redirect, the Gemies origin and the production Oxy client id are
constants in the code (`packages/frontend/constants/oxy.ts`,
`packages/frontend/oxy-client.json`), not settings. The only variable the app
reads is the optional `EXPO_PUBLIC_API_URL`, to point a local build at another
API; copy `packages/frontend/.env.example` to `packages/frontend/.env`. What
every variable, secret and binding is, and why, is in
[docs/environment.md](./docs/environment.md).

## Layout

```
packages/
  frontend/    the app — Expo Router · @oxy.so/bloom (and its language) · @oxy.so/services
```

## Licence

AGPL-3.0-only, unchanged from what it carried in OxyHQ/oxy. See `LICENSE`.
