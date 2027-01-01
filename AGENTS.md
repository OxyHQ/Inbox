# Inbosh

Email client at inbo.sh: Expo Router app, web (Cloudflare Worker `oxy-inbox`) + Android.

## Commands

| Command             | Does                                                                    |
| ------------------- | ----------------------------------------------------------------------- |
| `bun run lint`      | Read-only style and lint checks.                                        |
| `bun run format`    | Writes formatting.                                                      |
| `bun run typecheck` | Type checks.                                                            |
| `bun run test`      | Tests.                                                                  |
| `bun run check`     | What CI runs: lint, typecheck and test together, never modifying files. |

Also `bun run dev` (web: `web`, Android: `android`), `bun run build` (web export), `bun run lint:fix`.

## Map

- `packages/frontend/`: the app; `packages/frontend/wrangler.toml`: the Worker
- `docs/`: design notes; reasons for the rules below: `docs/agent-rules.md`

## Conventions

- Client only: mailbox, SMTP and federation logic live in OxyHQ/oxy; origins named there stay.
- `linker = "hoisted"` stays in `bunfig.toml` until an isolated install is proven.
- `bun run test`, never `bun test` (refused by `bunfig.toml`).
- No `catalog:` or `workspace:*` specifiers; commit `bun.lock` with any `package.json` change.
- Import `@oxy.so/services/ui/client`, not the root barrel (first-paint cost).
- One `OxyProvider`; sign-in is `OxyAccountDialog`, never a redirect.
- Config from `@oxy.so/app-preset`; fix the preset upstream.
- No new env vars, repo variables or `eas.json` env: only real secrets; the rest are constants (`docs/environment.md`).
- Use Bloom React components and tokens with React Native styles. Keep brand colours in tokens.
- Realtime via `useOxyEvent`; never a second `io()`.

## Boundaries

- Never prune a dependency from a zero-import census; 48 have no imports by design.
- Never "clean up" Inbox origins in OxyHQ/oxy; removal causes an outage.
- First-party never asks people for permissions: this app acts for a person with `actingFor` on what oxy's first-party registry declares (oxy ADR 0066); permissions, scopes and consent are only for third parties.
- Ask first before changing legacy mutation handling: `docs/legacy-mutation-quarantine.md`.

## Testing

`expo export` ignores type errors, so typecheck is the gate. Done = `bun run check` green.

## PR and commits

- Run `bun run validate:agents-md`; AGENTS.md has a 4 KB budget, so move detail to `docs/`.
- Run `bun run doctor:oxy` after dependency changes.

## Secrets

Never print env or token values; deploy secrets live in GitHub Actions and Cloudflare.

## Links

- [Environment](./docs/environment.md), [agent rules](./docs/agent-rules.md), [dependencies](./docs/dependencies.md), [realtime](./docs/realtime-and-outbound.md), [legacy mutation quarantine](./docs/legacy-mutation-quarantine.md)
- [Oxy standards](https://github.com/OxyHQ/oxy/blob/main/docs/engineering/standards.md), [lint and format](https://github.com/OxyHQ/oxy/blob/main/docs/engineering/lint-and-format.md), [build traps](https://github.com/OxyHQ/oxy/blob/main/docs/engineering/build-and-runtime-traps.md), [npm releases](https://github.com/OxyHQ/oxy/blob/main/docs/npm-releases.md)

Owner: Nate Isern (Oxy). Last reviewed: 2026-11-11.
