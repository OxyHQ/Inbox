import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import worker0 from '../packages/frontend/worker/index.js';

test('frontend Worker returns the asset response, stream and headers untouched', async () => {
  const response = new Response('asset bytes', {
    headers: { 'content-type': 'application/javascript', 'cache-control': 'public, max-age=3600' },
  });
  const request = new Request('https://example.test/assets/app.js');
  const env = { ASSETS: { fetch: async () => response } };
  const ctx = {
    waitUntil() {
      throw new Error('the Worker schedules no background work');
    },
  };
  assert.equal(await worker0.fetch(request, env, ctx), response);
  assert.equal(await response.text(), 'asset bytes');
});

test('frontend Worker propagates an asset binding failure', async () => {
  const request = new Request('https://example.test/assets/app.js');
  const failure = new Error('asset binding failure');
  const env = {
    ASSETS: {
      fetch: async () => {
        throw failure;
      },
    },
  };
  await assert.rejects(
    async () => worker0.fetch(request, env, {}),
    (error) => error === failure,
  );
});

test('frontend Worker sends the old host to inbo.sh with the path and query, and serves inbo.sh itself', async () => {
  let served = 0;
  const env = {
    ASSETS: {
      fetch: async () => {
        served++;
        return new Response('asset');
      },
    },
  };
  const moved = await worker0.fetch(
    new Request('https://inbox.oxy.so/conversation/abc?x=1#frag'),
    env,
    {},
  );
  assert.equal(moved.status, 308);
  assert.equal(moved.headers.get('location'), 'https://inbo.sh/conversation/abc?x=1');
  assert.equal(served, 0);
  const home = await worker0.fetch(new Request('https://inbo.sh/'), env, {});
  assert.equal(await home.text(), 'asset');
  assert.equal(served, 1);
});

// The assets binding as it behaves with `not_found_handling = "none"`: the
// exported files, by their extensionless address, and a 404 for anything else.
function exportedSite(paths) {
  const asked = [];
  return {
    asked,
    env: {
      ASSETS: {
        fetch: async (request) => {
          const path = decodeURIComponent(new URL(request.url).pathname);
          asked.push(path);
          return paths.includes(path)
            ? new Response(path, { headers: { 'content-type': 'text/html' } })
            : new Response(null, { status: 404 });
        },
      },
    },
  };
}

const TEMPLATES = ['/conversation/[id]', '/search/conversation/[id]', '/label/[name]', '/[view]'];
const get = (env, path) => worker0.fetch(new Request(`https://inbo.sh${path}`), env, {});

test('only the public home page is indexable', async () => {
  const { env } = exportedSite(['/', '/compose', '/settings/about', '/search']);
  assert.equal((await get(env, '/')).headers.get('x-robots-tag'), null);
  assert.equal((await get(env, '/?utm_source=x')).headers.get('x-robots-tag'), null);
  for (const path of ['/?code=a&state=b', '/compose', '/settings/about', '/search?q=a']) {
    const response = await get(env, path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, follow', path);
  }
});

test('parameterised screens serve their exported page', async () => {
  const { env } = exportedSite(TEMPLATES);
  const cases = {
    '/conversation/abc': '/conversation/[id]',
    '/search/conversation/abc': '/search/conversation/[id]',
    '/label/work': '/label/[name]',
    '/sent': '/[view]',
    '/inbox': '/[view]',
    '/Starred': '/[view]',
    '/507f1f77bcf86cd799439011': '/[view]',
    '/0199c2f4-7b1a-7c3e-9d2a-1f4b8c6e5a10': '/[view]',
  };
  for (const [path, page] of Object.entries(cases)) {
    const response = await get(env, path);
    assert.equal(response.status, 200, path);
    assert.equal(await response.text(), page, path);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, follow', path);
  }
});

test('anything else is a 404, not the app', async () => {
  const { env } = exportedSite(['/', '/+not-found', '/_sitemap', ...TEMPLATES]);
  for (const path of [
    '/zzz-not-a-page',
    '/sitemap_index.xml',
    '/conversation',
    '/label/a/b',
    '/.well-known/security.txt',
    '/_expo/static/js/web/gone.js',
    '/+not-found',
    '/_sitemap',
  ]) {
    const response = await get(env, path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex', path);
    assert.doesNotMatch(await response.text(), /_expo/, path);
  }
});

// A new route with a parameter needs its own entry in the Worker, or loading its
// address answers 404.
test('every parameterised route in app/ is served', async () => {
  const app = new URL('../packages/frontend/app/', import.meta.url);
  const dynamic = readdirSync(app, { recursive: true })
    .filter((file) => file.endsWith('.tsx') && file.includes('['))
    .map((file) => `/${file.replace(/\([^)]*\)\//g, '').replace(/\.tsx$/, '')}`);
  assert.deepEqual(dynamic.sort(), [...TEMPLATES].sort());
});

test('the crawler files name the home page and nothing private', () => {
  const read = (name) =>
    readFileSync(new URL(`../packages/frontend/public/${name}`, import.meta.url), 'utf8');
  assert.deepEqual(read('sitemap.xml').match(/<loc>[^<]*<\/loc>/g), [
    '<loc>https://inbo.sh/</loc>',
  ]);
  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*\nAllow: \/\n/);
  assert.match(robots, /^Sitemap: https:\/\/inbo\.sh\/sitemap\.xml$/m);
  for (const agent of ['Googlebot', 'Bingbot', 'ChatGPT-User', 'Claude-User', 'Perplexity-User']) {
    assert.ok(!robots.includes(agent), agent);
  }
});
