#!/usr/bin/env node
/**
 * Moves the production hosts to the Bloom web app's Worker EXPLICITLY, never through wrangler's implicit move of a custom domain
 * another Worker holds (the cutover plan, docs/bloom-app.md). `deploy-web.yml` runs it in its production job only:
 *
 *   node deploy/web/move-domains.mjs detach   before `wrangler deploy`: each host of wrangler.production.toml that the Expo
 *                                             Worker `oxy-inbox` holds is detached from it (Cloudflare's Workers custom
 *                                             domains API), and the time is written to $MOVE_STATE
 *   node deploy/web/move-domains.mjs wait     after it: polls each host once a second until the new Worker answers it
 *                                             (`inbo.sh`: /release.txt is $RELEASE_SHA; a host the app redirects: the
 *                                             redirect to its target), and writes each host's downtime in seconds (detach to
 *                                             first answer) to the job summary
 *
 * A host that `inbox-web-production` already holds is left as it is (a later release: no downtime). A host held by any other
 * Worker stops the release: nothing else is ever detached. A host no Worker holds is claimed by the deploy.
 *
 * Environment: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID (never printed), RELEASE_SHA, MOVE_STATE (a file),
 * GITHUB_STEP_SUMMARY. The hosts and the target Worker are read from wrangler.production.toml, so they cannot drift from it.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The Worker the hosts are moved off: the Expo web app's, the only one this script may ever detach from. */
export const FROM_SERVICE = 'oxy-inbox';

const CONFIG = join(dirname(fileURLToPath(import.meta.url)), 'wrangler.production.toml');

/** The production config's Worker name and its custom-domain hosts. */
export function productionTargets(toml) {
  const lines = toml
    .split('\n')
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter(Boolean);
  const name = lines.map((line) => /^name\s*=\s*"([^"]+)"$/.exec(line)?.[1]).find(Boolean);
  const hosts = lines.map((line) => /^pattern\s*=\s*"([^"]+)"$/.exec(line)?.[1]).filter(Boolean);
  if (!name || hosts.length === 0)
    throw new Error('wrangler.production.toml names no Worker or no host');
  return { name, hosts };
}

/** Cloudflare's Workers custom domains API for the account, through `fetch`. */
export function cloudflare({ token, account, fetch = globalThis.fetch }) {
  const base = `https://api.cloudflare.com/client/v4/accounts/${account}/workers/domains`;
  async function call(url, init = {}) {
    const response = await fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.success === false) {
      const why = (body.errors ?? []).map((e) => `${e.code}: ${e.message}`).join('; ');
      throw new Error(`Cloudflare answered ${response.status} ${why}`.trim());
    }
    return body;
  }
  return {
    /** The custom domains attached to `hostname` (at most one). */
    async domains(hostname) {
      return (await call(`${base}?hostname=${encodeURIComponent(hostname)}`)).result ?? [];
    },
    async detach(id) {
      await call(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
  };
}

/**
 * Detaches each host from `from`. Returns what was done per host: `detached`, `kept` (already `to`'s) or `free`. Refuses, before
 * detaching anything, a host held by a third Worker.
 */
export async function detach({ api, hosts, from = FROM_SERVICE, to }) {
  const plan = [];
  for (const host of hosts) {
    const held = (await api.domains(host)).filter((d) => d.hostname === host);
    const other = held.find((d) => d.service !== from && d.service !== to);
    if (other)
      throw new Error(
        `${host} is held by the Worker ${other.service}, neither ${from} nor ${to}: nothing is moved`,
      );
    plan.push({ host, domains: held });
  }
  const done = {};
  for (const { host, domains } of plan) {
    const ours = domains.filter((d) => d.service === from);
    for (const domain of ours) await api.detach(domain.id);
    done[host] =
      ours.length > 0 ? 'detached' : domains.some((d) => d.service === to) ? 'kept' : 'free';
  }
  return done;
}

/** Whether the new Worker answers `host`: inbo.sh serves this release; a redirected host answers the redirect to its target. */
export async function answered(host, { release, redirects, fetch = globalThis.fetch }) {
  const target = redirects[host];
  try {
    if (target) {
      const response = await fetch(`https://${host}/release.txt?move=${release}`, {
        redirect: 'manual',
      });
      return (
        response.status === 301 &&
        (response.headers.get('location') ?? '').startsWith(`https://${target}/release.txt`)
      );
    }
    const response = await fetch(`https://${host}/release.txt?move=${release}`);
    return response.ok && (await response.text()).trim() === release;
  } catch {
    return false;
  }
}

/** bloom.json's `web.hostRedirects`, read the way the build reads it (JSONC). */
export function hostRedirects(bloomJson) {
  const code = bloomJson.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(code).web?.hostRedirects ?? {};
}

async function main(command) {
  const state = process.env.MOVE_STATE;
  if (!state) throw new Error('MOVE_STATE names no file');
  const { name, hosts } = productionTargets(readFileSync(CONFIG, 'utf8'));
  if (command === 'detach') {
    const api = cloudflare({
      token: process.env.CLOUDFLARE_API_TOKEN,
      account: process.env.CLOUDFLARE_ACCOUNT_ID,
    });
    const done = await detach({ api, hosts, to: name });
    const at = Date.now();
    writeFileSync(state, JSON.stringify({ at, done }));
    for (const host of hosts) console.log(`${host}: ${done[host]}`);
    return;
  }
  if (command === 'wait') {
    const { at, done } = JSON.parse(readFileSync(state, 'utf8'));
    const release = process.env.RELEASE_SHA;
    const redirects = hostRedirects(
      readFileSync(join(dirname(CONFIG), '..', '..', 'packages', 'frontend', 'bloom.json'), 'utf8'),
    );
    const rows = [];
    let failed = false;
    for (const host of hosts) {
      let seconds = null;
      for (let i = 0; i < 600; i++) {
        if (await answered(host, { release, redirects })) {
          seconds = Math.round((Date.now() - at) / 100) / 10;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      if (seconds === null) failed = true;
      const downtime =
        done[host] === 'detached'
          ? seconds === null
            ? 'more than 600 s'
            : `${seconds} s`
          : 'none (not moved)';
      rows.push(
        `| ${host} | ${done[host]} | ${seconds === null ? 'NOT answering' : 'answering'} | ${downtime} |`,
      );
      console.log(rows.at(-1));
    }
    const summary = [
      '### The hosts moved to the Bloom Worker',
      '',
      '| host | from oxy-inbox | the new Worker | downtime (detach → first answer) |',
      '| --- | --- | --- | --- |',
      ...rows,
      '',
    ].join('\n');
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    if (failed) throw new Error('a host is not answered by the new Worker');
    return;
  }
  throw new Error('usage: move-domains.mjs detach|wait');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv[2]).catch((error) => {
    console.error(`::error::move-domains: ${error.message}`);
    process.exit(1);
  });
}
