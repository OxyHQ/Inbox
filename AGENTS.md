# Inbosh

Email client at inbo.sh, web and Android. Branch `bloom`: the app is being ported to Bloom (`packages/frontend`, pure `.bloom`, no React Native or Expo); `main` keeps the Expo app and deploys production until `bloom` fully works and merges ([plan](./docs/bloom-app.md)).

## Commands

```bash
bun install                                      # Biome only; the app has no JS deps
bun run lint                                     # Biome; CI: bunx biome ci .
bun run test                                     # the scripts' own tests
cd packages/frontend && bloom check --platform web,android && bloom test
cd packages/frontend && bloom dev web --port <free port>   # never 4317/4350
```

`bloom.json` reads Bloom, oxy (and Gemies) beside this repo (`../../../Bloom/ui`); in a worktree, link them beside it.

## Map

- `packages/frontend`: `bloom.json`, `app/` (file routes), `components/`, `lib/`, `state/` (a folder is a module, tests `*.test.bloom` beside), `assets/`, `locales/` (i18next JSON).
- The original screens: `main`'s `packages/frontend`. Port from that code, never from screenshots.
- [Plan and phases](./docs/bloom-app.md), [agent rules](./docs/agent-rules.md).

## Conventions

- Client only: mailbox, SMTP and federation live in OxyHQ/oxy (`api.oxy.so/email/*`); origins named there stay.
- UI comes from Bloom/BloomUI (Button, TopToolbar, AppShell, Sidebar, MailRow, skeletons). A missing piece is added to Bloom through its merge queue (`scripts/ship.sh --wait`), never hand-built here.
- Theme set once at the root (`.colorPreset`), no literal colours, no shadows, flow layout only, skeletons not spinners.
- Same routes and words as the original; no new screens without the owner's yes.
- One Oxy session (`lib/session`, `OxyAccount`); sign-in is OxyServices' `OxyAccountSheet`.
- `bun.lock` goes in the same commit as the `package.json` that changes it.
- The app builds (CI, the pre-push check) against one Bloom commit, `packages/frontend/bloom.pin`, never Bloom's moving `main`; `main`'s `bloom-pin.yml` moves it through the `bloom-pin/bloom` pull request. An app change that needs a newer Bloom moves the pin in the same commit (`BLOOM_WAIT_FOR=<Bloom PR> git push` checks it). Why: Bloom #2066 broke mention.org's bottom bar with no app change ([the Bloom pin](https://github.com/OxyHQ/oxy/blob/main/docs/engineering/build-and-deploy.md#the-bloom-pin)).

## Boundaries

- Never "clean up" Inbox origins in OxyHQ/oxy; removal causes an outage.
- First-party never asks people for permissions: this app acts for a person with `actingFor` on what oxy's first-party registry declares (oxy ADR 0066); permissions, scopes and consent are only for third parties.
- Ask first before a contract change between Oxy products, a new deploy target or a DNS change.

## Testing

Done = `bun run lint`, `bloom check --platform web,android` and `bloom test` green, and CI green. A screen is done when it matches the original side by side, phone and desktop.

## PR and commits

- Run `bun run validate:agents-md`; AGENTS.md has a 4 KB budget, so move detail to `docs/`.
- Never `--no-verify`; never deploy or publish from a laptop.

## Secrets

Never print env or token values; deploy secrets live in GitHub Actions and Cloudflare.

Owner: Nate Isern (Oxy). Last reviewed: 2026-12-14.
