// inbo.sh is Inbosh's address. The old host answers every request with a
// permanent redirect to the same path there; a 308 keeps the method. A redirect
// is also why it is never indexed as a second copy, so it needs no robots rule.
const LEGACY_HOST = 'inbox.oxy.so';
const CANONICAL_ORIGIN = 'https://inbo.sh';

// Addresses of screens whose exported page has a parameter in its name. Every
// other screen is a file the assets binding serves by itself. A mailbox view is
// a system folder or a folder id (a UUID, or the older 24-hex form); anything
// else on one segment is not a page.
const DYNAMIC_PAGES = [
  [/^\/conversation\/[^/]+\/?$/, '/conversation/[id]'],
  [/^\/search\/conversation\/[^/]+\/?$/, '/search/conversation/[id]'],
  [/^\/label\/[^/]+\/?$/, '/label/[name]'],
  [
    /^\/(?:inbox|sent|drafts|trash|spam|archive|starred|snoozed|[0-9a-f]{24}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i,
    '/[view]',
  ],
];

// Exported by Expo, but pages of the build rather than of the site.
const BUILD_PAGES = /^\/(?:\+not-found|_sitemap)(?:\.html)?\/?$/;

// What a sign-in returns to `/` with.
const CALLBACK_PARAMS = ['code', 'state', 'error'];

const NOT_FOUND_PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>Page not found · Inbosh by Oxy</title>
<h1>Page not found</h1>
<p><a href="/">Go to Inbosh</a></p>
</html>
`;

function notFound() {
  return new Response(NOT_FOUND_PAGE, {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex' },
  });
}

async function fetchPage(url, request, env) {
  if (BUILD_PAGES.test(url.pathname)) return notFound();

  const asset = await env.ASSETS.fetch(request);
  if (asset.status !== 404) return asset;

  const page = DYNAMIC_PAGES.find(([pattern]) => pattern.test(url.pathname));
  if (!page) return notFound();
  return env.ASSETS.fetch(new Request(new URL(encodeURI(page[1]), url), request));
}

// Only the public home page is for search engines; the rest is the mail app.
function isIndexable(url) {
  return url.pathname === '/' && !CALLBACK_PARAMS.some((name) => url.searchParams.has(name));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === LEGACY_HOST) {
      return Response.redirect(`${CANONICAL_ORIGIN}${url.pathname}${url.search}`, 308);
    }

    const response = await fetchPage(url, request, env);
    const type = response.headers.get('content-type') ?? '';
    if (url.pathname === '/llms.txt' && response.ok) {
      return withHeader(response, 'content-type', 'text/plain; charset=utf-8');
    }
    if (!type.startsWith('text/html') || response.status === 404 || isIndexable(url)) {
      return response;
    }
    return withHeader(response, 'x-robots-tag', 'noindex, follow');
  },
};

function withHeader(response, name, value) {
  const copy = new Response(response.body, response);
  copy.headers.set(name, value);
  return copy;
}
