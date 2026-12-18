// The explicit move of the production hosts (deploy/web/move-domains.mjs), against a fake Cloudflare API: only the Expo Worker's
// hosts are detached, a host held by any other Worker stops everything, and the hosts and the target come from the configs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  answered,
  cloudflare,
  detach,
  FROM_SERVICE,
  hostRedirects,
  productionTargets,
} from './move-domains.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** A fake account: `held` maps a host to the Worker that holds it; every call is recorded. */
function account(held) {
  const calls = [];
  const domains = Object.entries(held).map(([hostname, service], i) => ({
    id: `d${i}`,
    hostname,
    service,
  }));
  const fetch = async (url, init = {}) => {
    calls.push({
      method: init.method ?? 'GET',
      url: String(url),
      auth: init.headers?.authorization,
    });
    const u = new URL(url);
    if ((init.method ?? 'GET') === 'GET') {
      const hostname = u.searchParams.get('hostname');
      return Response.json({
        success: true,
        result: domains.filter((d) => d.hostname === hostname),
      });
    }
    const id = u.pathname.split('/').pop();
    const at = domains.findIndex((d) => d.id === id);
    if (at < 0)
      return Response.json(
        { success: false, errors: [{ code: 1, message: 'no such domain' }] },
        { status: 404 },
      );
    domains.splice(at, 1);
    return Response.json({ success: true, result: null });
  };
  return { calls, domains, api: cloudflare({ token: 'test-token', account: 'acct', fetch }) };
}

describe('the production config', () => {
  it('names inbox-web-production on inbo.sh and inbox.oxy.so', () => {
    const { name, hosts } = productionTargets(
      readFileSync(join(here, 'wrangler.production.toml'), 'utf8'),
    );
    assert.equal(name, 'inbox-web-production');
    assert.deepEqual(hosts, ['inbo.sh', 'inbox.oxy.so']);
  });

  it("the app redirects inbox.oxy.so to inbo.sh (bloom.json's web.hostRedirects)", () => {
    const bloom = readFileSync(
      join(here, '..', '..', 'packages', 'frontend', 'bloom.json'),
      'utf8',
    );
    assert.deepEqual(hostRedirects(bloom), { 'inbox.oxy.so': 'inbo.sh' });
  });
});

describe('detach', () => {
  const hosts = ['inbo.sh', 'inbox.oxy.so'];

  it('detaches both hosts from the Expo Worker, and nothing else', async () => {
    const { api, calls, domains } = account({
      'inbo.sh': FROM_SERVICE,
      'inbox.oxy.so': FROM_SERVICE,
      'beta.inbo.sh': 'inbox-web',
    });
    const done = await detach({ api, hosts, to: 'inbox-web-production' });
    assert.deepEqual(done, { 'inbo.sh': 'detached', 'inbox.oxy.so': 'detached' });
    assert.deepEqual(
      domains.map((d) => d.hostname),
      ['beta.inbo.sh'],
    );
    assert.equal(calls.filter((c) => c.method === 'DELETE').length, 2);
    assert.ok(
      calls.every((c) =>
        c.url.startsWith('https://api.cloudflare.com/client/v4/accounts/acct/workers/domains'),
      ),
    );
    assert.ok(calls.every((c) => c.auth === 'Bearer test-token'));
  });

  it('keeps a host the new Worker already holds (a later release: nothing moves)', async () => {
    const { api, calls } = account({
      'inbo.sh': 'inbox-web-production',
      'inbox.oxy.so': 'inbox-web-production',
    });
    assert.deepEqual(await detach({ api, hosts, to: 'inbox-web-production' }), {
      'inbo.sh': 'kept',
      'inbox.oxy.so': 'kept',
    });
    assert.equal(calls.filter((c) => c.method === 'DELETE').length, 0);
  });

  it('a host no Worker holds is left for the deploy to claim', async () => {
    const { api } = account({ 'inbo.sh': FROM_SERVICE });
    assert.deepEqual(await detach({ api, hosts, to: 'inbox-web-production' }), {
      'inbo.sh': 'detached',
      'inbox.oxy.so': 'free',
    });
  });

  it('a host held by any other Worker stops everything before anything is detached', async () => {
    const { api, calls } = account({ 'inbo.sh': FROM_SERVICE, 'inbox.oxy.so': 'someone-else' });
    await assert.rejects(detach({ api, hosts, to: 'inbox-web-production' }), /someone-else/);
    assert.equal(calls.filter((c) => c.method === 'DELETE').length, 0);
  });

  it('a Cloudflare error stops the release with its message, never the token', async () => {
    const fetch = async () =>
      Response.json(
        { success: false, errors: [{ code: 10000, message: 'Authentication error' }] },
        { status: 403 },
      );
    const api = cloudflare({ token: 'secret-value', account: 'acct', fetch });
    await assert.rejects(detach({ api, hosts, to: 'x' }), (error) => {
      assert.match(error.message, /403 10000: Authentication error/);
      assert.doesNotMatch(error.message, /secret-value/);
      return true;
    });
  });
});

describe('answered', () => {
  const redirects = { 'inbox.oxy.so': 'inbo.sh' };

  it('inbo.sh is answered once it serves this release', async () => {
    const old = async () => new Response('0000\n');
    const now = async () => new Response('abc\n');
    assert.equal(await answered('inbo.sh', { release: 'abc', redirects, fetch: old }), false);
    assert.equal(await answered('inbo.sh', { release: 'abc', redirects, fetch: now }), true);
  });

  it("inbox.oxy.so is answered once the Bloom Worker's 301 to inbo.sh comes back (the Expo Worker's was a 308)", async () => {
    const expo = async () =>
      new Response(null, { status: 308, headers: { location: 'https://inbo.sh/release.txt' } });
    const bloom = async () =>
      new Response(null, {
        status: 301,
        headers: { location: 'https://inbo.sh/release.txt?move=abc' },
      });
    const down = async () => {
      throw new Error('no route');
    };
    assert.equal(await answered('inbox.oxy.so', { release: 'abc', redirects, fetch: expo }), false);
    assert.equal(await answered('inbox.oxy.so', { release: 'abc', redirects, fetch: down }), false);
    assert.equal(await answered('inbox.oxy.so', { release: 'abc', redirects, fetch: bloom }), true);
  });
});
