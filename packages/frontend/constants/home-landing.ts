/**
 * Shared by the signed-out home page and the document that prerenders it.
 *
 * `/` is exported with the landing in its HTML, so a returning signed-in browser
 * (and the offline service worker, which answers other paths with that same
 * document) would paint it before the app starts. The script below hides it
 * until the app knows the session.
 */

/** Present in `localStorage` while this browser holds a signed-in session. */
export const SIGNED_IN_HINT_KEY = 'inbosh:signed-in';

export const HOME_LANDING_TEST_ID = 'home-landing';

export const HOME_LANDING_PREPAINT_SCRIPT = `try{if(location.pathname!=='/'||localStorage.getItem('${SIGNED_IN_HINT_KEY}'))document.documentElement.setAttribute('data-inbosh-app','')}catch(e){}`;

export const HOME_LANDING_PREPAINT_CSS = `[data-inbosh-app] [data-testid="${HOME_LANDING_TEST_ID}"]{visibility:hidden}`;
