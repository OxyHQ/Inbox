/**
 * Oxy platform integration constants for the inbox app.
 *
 * Nothing here is a secret or a per-environment value: production is the only
 * environment this app ships to, so these are constants, not configuration. The
 * single optional override is `EXPO_PUBLIC_API_URL`, for pointing a local
 * build at another API; no CI, EAS or Worker setting sets it.
 */
import oxyClient from '../oxy-client.json';

/**
 * Public OAuth client id for this app (the registered `ApplicationCredential`
 * publicKey). Drives the #214 app-identity flow when passed to `OxyProvider`.
 * Public value, and the production one: `oxy-client.json` is also what
 * `app.config.js` (withOxyUpdates) and `publish-update.yml` read, so the web
 * bundle, the binary and the OTA update can never name different applications.
 */
export const OXY_CLIENT_ID: string = oxyClient.clientId;

/** Registered OAuth redirect surface for this web origin (exact match). */
export const OXY_AUTH_REDIRECT_URI = 'https://inbo.sh';

/** The Oxy API every mailbox call, avatar and image proxy goes through. */
export const OXY_API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://api.oxy.so';
