# Environment: what is configuration and what is not

Inbox ships to one environment (production). So the rule is: **only a real
secret, or an endpoint that genuinely differs per environment and cannot be
derived, is configuration. Everything else is a constant in the code.**

## What exists

| Name                    | Where                                              | Kind              | Notes                                                                                              |
| ----------------------- | -------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | GitHub org secret, `deploy.yml`                    | secret            | `wrangler deploy`                                                                                  |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub org secret, `deploy.yml`                    | identifier        | shared fleet-wide; not Inbox's to move                                                             |
| `EXPO_PUBLIC_API_URL`   | optional local `.env`                              | endpoint override | read once, in `constants/oxy.ts`; default `https://api.oxy.so`; set by no CI, EAS or Worker config |
| `OXY_BUILD_ID`          | substituted by `@oxy.so/app-preset` at bundle time | build stamp       | not set by anyone                                                                                  |
| `APP_VARIANT`           | local shell                                        | build switch      | `development` gives the dev applicationId                                                          |
| `CI_SELDON_RACE`        | repo variable, `ci.yml`                            | fleet CI toggle   | unset means off; fleet-wide, not Inbox config                                                      |

The `oxy-inbox` Worker has one binding, `ASSETS`, declared in
`packages/frontend/wrangler.toml`. It has no `[vars]` and no secrets, and the
Worker code reads nothing else from `env`.

## Constants, and why they are not settings

- **Oxy client id**: `packages/frontend/oxy-client.json`, read by
  `constants/oxy.ts` (web and native sign-in), `app.config.js` (the binary's OTA
  manifest) and `publish-update.yml` (the OTA publish). It is public, and one
  file means the three can never name different applications. It used to be a
  repo variable (`INBOX_OXY_CLIENT_ID`) beside a _different_ committed fallback,
  so an unset variable silently built a bundle for the wrong application.
- **Sign-in redirect**: `https://inbo.sh`, registered exactly in the Oxy
  application. Not per-environment.
- **API origin**: `https://api.oxy.so` in `constants/oxy.ts`. `oxy-ship`
  already defaults to it, so `publish-update.yml` does not pass it.
- **Gemies origin**: `@gemies/sdk` defaults to `https://api.gemies.ai` and
  derives its CSP from the same default, so no build sets
  `EXPO_PUBLIC_GEMIES_API_URL`.

## Do not reintroduce

`EXPO_PUBLIC_*` in `deploy.yml`, an `env` block in `eas.json`, a `vars.*` in a
deploy workflow, or a second `process.env` read in the app.
`__tests__/config/minimal-env.test.ts` fails on each.

## The email-inbound Worker

It is not in this repository: it is `workers/email-inbound` in OxyHQ/oxy,
configured by a plain `API_URL` and the secret `EMAIL_INBOUND_WEBHOOK_SECRET`
(which must equal the API's). Its `API_URL` is the production API origin and the
code already falls back to it, so the variable is redundant there. Changing it
is a change in OxyHQ/oxy, not here.
