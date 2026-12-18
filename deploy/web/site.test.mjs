/**
 * The built Bloom web app's Worker (`packages/frontend/.bloom/dist/web-worker/index.js`, Bloom ADR 0013) answers what the Expo
 * web app's Worker answered on inbo.sh (main's `packages/frontend/worker/index.js` and the smoke of `deploy.yml`): the site's
 * files as files, the app's page for its routes, a real 404 for an address no route has, the Content Security Policy that
 * lets the page reach Oxy and Alia, `noindex` on the beta, and `/sw.js` retiring the Expo app's service worker. Run after
 * `deploy/web/build.sh`:
 *
 *   node --test deploy/web/site.test.mjs
 *
 * The asset binding is the build's directory, read as Cloudflare's asset server would serve it.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'packages', 'frontend', '.bloom', 'dist');
const web = join(dist, 'web');
const workerFile = join(dist, 'web-worker', 'index.js');
assert.ok(existsSync(workerFile), `${workerFile} is missing: run deploy/web/build.sh first`);
const worker = (await import(pathToFileURL(workerFile).href)).default;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.css': 'text/css; charset=utf-8',
};

/** The build's files as the asset server answers them: a file by its path, else a 404 (`not_found_handling = "none"`). */
const ASSETS = {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const file = join(web, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(web) || !existsSync(file) || !statSync(file).isFile()) {
      return new Response('Not found', { status: 404 });
    }
    return new Response(readFileSync(file), {
      headers: {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'public, max-age=0, must-revalidate',
      },
    });
  },
};

const ask = (path, { host = 'inbo.sh', method = 'GET' } = {}) =>
  worker.fetch(
    new Request(`https://${host}${path}`, { method, redirect: 'manual' }),
    { ASSETS },
    { waitUntil() {} },
  );

describe("the site's files (main: deploy.yml's crawler smoke)", () => {
  const files = {
    '/robots.txt': 'text/plain',
    '/sitemap.xml': 'application/xml',
    '/llms.txt': 'text/plain',
    '/manifest.webmanifest': 'application/manifest+json',
    '/og-image.jpg': 'image/jpeg',
    '/apple-touch-icon.png': 'image/png',
    '/favicon.ico': 'image/x-icon',
    '/sw.js': 'text/javascript',
    // The Expo app's manifest and icons, kept for the web apps installed from it and the home page's JSON-LD logo.
    '/manifest.json': 'application/json',
    '/icon-512.png': 'image/png',
  };
  for (const [path, type] of Object.entries(files)) {
    it(`${path} is the file, never the app's page`, async () => {
      const response = await ask(path);
      assert.equal(response.status, 200);
      assert.ok(response.headers.get('content-type').startsWith(type), path);
    });
  }

  it("the manifest's icons are files of the build", async () => {
    const manifest = JSON.parse(readFileSync(join(web, 'manifest.webmanifest'), 'utf8'));
    assert.ok(manifest.icons.length > 0);
    for (const { src } of manifest.icons) {
      const response = await ask(new URL(src, 'https://inbo.sh/').pathname);
      assert.equal(response.status, 200, src);
      assert.ok(response.headers.get('content-type').startsWith('image/'), src);
    }
  });

  it("manifest.json's icons, the Expo app's, are files of the build", async () => {
    const manifest = JSON.parse(readFileSync(join(web, 'manifest.json'), 'utf8'));
    assert.ok(manifest.icons.length > 0);
    for (const { src } of manifest.icons) {
      const response = await ask(src);
      assert.equal(response.status, 200, src);
      assert.ok(response.headers.get('content-type').startsWith('image/'), src);
    }
  });

  it('robots.txt names the sitemap, and the sitemap only pages the app answers', async () => {
    assert.match(
      readFileSync(join(web, 'robots.txt'), 'utf8'),
      /^Sitemap: https:\/\/inbo\.sh\/sitemap\.xml$/m,
    );
    const listed = [
      ...readFileSync(join(web, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g),
    ].map((m) => m[1]);
    assert.ok(listed.length > 0);
    for (const address of listed) {
      const url = new URL(address);
      assert.equal(url.origin, 'https://inbo.sh');
      assert.equal((await ask(url.pathname)).status, 200, address);
    }
  });

  it("llms.txt's pages on inbo.sh are pages the app answers", async () => {
    const pages = [
      ...readFileSync(join(web, 'llms.txt'), 'utf8').matchAll(/\((https:\/\/inbo\.sh[^)]*)\)/g),
    ];
    assert.ok(pages.length > 0);
    for (const [, address] of pages) {
      assert.equal((await ask(new URL(address).pathname)).status, 200, address);
    }
  });

  it('release.txt, when the build wrote one, is the commit it was built from', async () => {
    if (!process.env.RELEASE_SHA) return;
    const response = await ask('/release.txt');
    assert.equal(response.status, 200);
    assert.equal((await response.text()).trim(), process.env.RELEASE_SHA);
  });
});

describe("the app's pages (main: worker/index.js)", () => {
  for (const path of [
    '/',
    '/inbox',
    '/sent',
    '/drafts',
    '/conversation/abc',
    '/label/Work',
    '/0123456789abcdef01234567',
  ]) {
    it(`${path} is the app's page, 200`, async () => {
      const response = await ask(path);
      assert.equal(response.status, 200);
      assert.ok(response.headers.get('content-type').startsWith('text/html'));
      const page = await response.text();
      assert.match(page, /<title>[^<]*Inbosh[^<]*<\/title>/);
      assert.match(page, /\/entry\.js/);
    });
  }

  for (const path of ['/nope/nothing', '/conversation/a/b', '/label/a/b']) {
    it(`${path} is a real 404 with noindex`, async () => {
      const response = await ask(path);
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    });
  }

  it("a chunk of another release is a 404 that is not the app's page", async () => {
    const response = await ask('/chunk-notthere.js');
    assert.equal(response.status, 404);
    assert.ok(response.headers.get('content-type').startsWith('text/plain'));
  });

  it('a hashed chunk is kept a year', async () => {
    const chunk = readdirSync(web).find((file) => /^chunk-[a-z0-9]+\.js$/.test(file));
    assert.ok(chunk);
    assert.equal(
      (await ask(`/${chunk}`)).headers.get('cache-control'),
      'public, max-age=31536000, immutable',
    );
  });

  it("the page's Content Security Policy reaches Oxy, its files and Alia (main: deploy.yml's _headers gate)", async () => {
    const response = await ask('/');
    const csp = response.headers.get('content-security-policy') ?? '';
    for (const source of [
      'https://api.oxy.so',
      'wss://api.oxy.so',
      'https://cloud.oxy.so',
      'https://api.gemies.ai',
      'wss://api.gemies.ai',
    ]) {
      assert.ok(csp.includes(source), `the policy does not allow ${source}: ${csp}`);
    }
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  });

  it('the share card names the site Inbosh, the app keeps its full name (main: #317)', async () => {
    const page = await (await ask('/')).text();
    assert.match(page, /<meta property="og:site_name" content="Inbosh">/);
    assert.match(page, /<meta name="apple-mobile-web-app-title" content="Inbosh">/);
    assert.match(page, /<meta name="application-name" content="Inbosh by Oxy">/);
  });

  it('only the home page is for search engines: every other page is noindex, follow (main: worker/index.js)', async () => {
    assert.equal((await ask('/')).headers.get('x-robots-tag'), null);
    for (const path of ['/inbox', '/sent', '/conversation/abc', '/label/Work']) {
      assert.equal((await ask(path)).headers.get('x-robots-tag'), 'noindex, follow', path);
    }
    assert.equal((await ask('/robots.txt')).headers.get('x-robots-tag'), null);
  });

  it('the beta is noindex on every answer', async () => {
    for (const path of ['/', '/robots.txt', '/sent']) {
      assert.equal(
        (await ask(path, { host: 'beta.inbo.sh' })).headers.get('x-robots-tag'),
        'noindex, nofollow',
      );
    }
  });
});

describe("the old host, inbox.oxy.so (main: worker/index.js, now bloom.json's web.hostRedirects)", () => {
  it('answers every address with a permanent redirect to the same path and query on inbo.sh', async () => {
    for (const path of ['/', '/conversation/x?build=1', '/sent', '/robots.txt', '/nope/nothing']) {
      const response = await ask(path, { host: 'inbox.oxy.so' });
      assert.equal(response.status, 301, path);
      assert.equal(response.headers.get('location'), `https://inbo.sh${path}`, path);
    }
  });

  it('keeps the method of anything but a read (308)', async () => {
    const response = await ask('/conversation/x', { host: 'inbox.oxy.so', method: 'POST' });
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), 'https://inbo.sh/conversation/x');
  });

  it('inbo.sh itself is never redirected', async () => {
    assert.equal((await ask('/sent')).status, 200);
  });
});

describe("the Expo app's service worker is retired (main: utils/registerServiceWorker.ts, public/sw.js)", () => {
  const script = readFileSync(join(web, 'sw.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');

  it('takes over at once, deletes every cache, unregisters and reloads the pages', () => {
    assert.match(script, /skipWaiting\(\)/);
    assert.match(script, /caches\.delete\(/);
    assert.match(script, /registration\.unregister\(\)/);
    assert.match(script, /\.navigate\(/);
  });

  it('answers no request and shows nothing', () => {
    assert.doesNotMatch(script, /addEventListener\(\s*'(fetch|push|notificationclick)'/);
  });

  it('the page registers no worker of its own', () => {
    for (const file of readdirSync(web).filter(
      (name) => name.endsWith('.js') && name !== 'sw.js',
    )) {
      assert.doesNotMatch(readFileSync(join(web, file), 'utf8'), /serviceWorker\.register\(/, file);
    }
  });
});
