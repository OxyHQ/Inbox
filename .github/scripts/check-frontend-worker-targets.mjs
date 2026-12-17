/**
 * The Bloom web app deploys to its own two Workers and hostnames, never to the Expo app's, and no hostname belongs to two
 * Workers.
 *
 * Until the cutover, inbo.sh is the Expo web app's: the Worker `oxy-inbox` (main's `packages/frontend/wrangler.toml`, deployed
 * by main's `deploy.yml`), which also answers `inbox.oxy.so` with a redirect to inbo.sh. `wrangler deploy` replaces whatever
 * Worker has the configured name and claims whatever custom domain is configured, so a config here that named `oxy-inbox`, or
 * claimed `inbo.sh` from a workflow a push to `bloom` starts, would replace production with the beta, with no error from
 * Cloudflare.
 *
 * So, read statically (nothing installed), from the repository root:
 *
 * - the two configs name exactly the Worker and the custom domain listed below (`workers_dev = false`, every route a custom
 *   domain), no hostname is claimed twice, and neither names the Expo app's Worker or its hosts;
 * - no other wrangler config is tracked (main's `packages/frontend/wrangler.toml` is the Expo app's, and absent here);
 * - no workflow names `oxy-inbox` or runs wrangler but the two below, and each deploys only its own config: the beta from
 *   `bloom` only, production from `main` only and only behind the switch `vars.BLOOM_WEB_DEPLOY`.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

const EXPECTED = [
  // The beta of the Bloom web app (`packages/frontend`), deployed by every push to `bloom` (`deploy-web-beta.yml`).
  { file: 'deploy/web/wrangler.toml', name: 'inbox-web', routes: ['beta.inbo.sh'] },
  // The same app on inbo.sh, released from `main` by `deploy-web.yml` behind `vars.BLOOM_WEB_DEPLOY` (the cutover).
  // `inbox.oxy.so` stays `oxy-inbox`'s, whose Worker redirects it to inbo.sh: Bloom's Worker has no host redirect.
  {
    file: 'deploy/web/wrangler.production.toml',
    name: 'inbox-web-production',
    routes: ['inbo.sh'],
  },
];

/** Which workflow may deploy which config, from which branch, behind which switch. */
const WORKFLOWS = {
  '.github/workflows/deploy-web-beta.yml': { config: 'deploy/web/wrangler.toml', branch: 'bloom' },
  '.github/workflows/deploy-web.yml': {
    config: 'deploy/web/wrangler.production.toml',
    branch: 'main',
    gate: "vars.BLOOM_WEB_DEPLOY == 'true'",
  },
};

/** The Expo app's Worker and the host only it answers (a redirect to inbo.sh): neither config may name them. */
const FORBIDDEN = /oxy-inbox|inbox\.oxy\.so/;
/** The Expo app's Worker: no workflow may name it (the production release only reads the old host's redirect). */
const FORBIDDEN_IN_WORKFLOWS = /oxy-inbox/;

/** The TOML lines that carry meaning: comments and blank lines dropped. */
function significantLines(text) {
  return text
    .split('\n')
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter((line) => line !== '');
}

const failures = [];
const claimed = new Map();

for (const { file, name, routes } of EXPECTED) {
  const lines = significantLines(readFileSync(file, 'utf8'));
  const names = lines
    .map((line) => /^name\s*=\s*"([^"]*)"$/.exec(line)?.[1])
    .filter((value) => value !== undefined);
  if (names.length !== 1 || names[0] !== name) {
    failures.push(`${file}: the Worker name is ${JSON.stringify(names)}, expected ["${name}"].`);
  }
  const patterns = lines
    .map((line) => /^pattern\s*=\s*"([^"]*)"$/.exec(line)?.[1])
    .filter((value) => value !== undefined);
  if (JSON.stringify([...patterns].sort()) !== JSON.stringify([...routes].sort())) {
    failures.push(
      `${file}: the routes are ${JSON.stringify(patterns)}, expected ${JSON.stringify(routes)}.`,
    );
  }
  if (lines.some((line) => /^(route|routes)\s*=/.test(line))) {
    failures.push(
      `${file}: a \`route\`/\`routes\` key outside \`[[routes]]\`; declare every host as a custom domain.`,
    );
  }
  const customDomains = lines.filter((line) => /^custom_domain\s*=\s*true$/.test(line)).length;
  if (customDomains !== patterns.length) {
    failures.push(
      `${file}: ${customDomains} of ${patterns.length} routes are custom domains; every route must be.`,
    );
  }
  if (!lines.some((line) => /^workers_dev\s*=\s*false$/.test(line))) {
    failures.push(
      `${file}: \`workers_dev = false\` is missing; the Worker would answer on workers.dev too.`,
    );
  }
  for (const pattern of patterns) {
    const owner = claimed.get(pattern);
    if (owner !== undefined) {
      failures.push(
        `${file}: \`${pattern}\` is also a route of ${owner}; a hostname belongs to one Worker.`,
      );
    }
    claimed.set(pattern, file);
  }
  for (const line of lines) {
    if (FORBIDDEN.test(line)) {
      failures.push(`${file}: \`${line}\` names the Expo app's Worker or its host.`);
    }
  }
}

const configs = EXPECTED.map((entry) => entry.file);
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0');
for (const file of tracked) {
  if (
    /(^|\/)wrangler\.(toml|json|jsonc)$|(^|\/)wrangler\.[^/]*\.toml$/.test(file) &&
    !configs.includes(file)
  ) {
    failures.push(
      `${file}: a wrangler config other than ${configs.join(' and ')}; the web app has those two Workers only.`,
    );
  }
}

for (const workflow of readdirSync('.github/workflows')) {
  const file = `.github/workflows/${workflow}`;
  // What the workflow runs: its YAML comments dropped (they may name what it never deploys).
  const text = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .map((line) => line.replace(/\s#\s.*$/, ''))
    .join('\n');
  if (FORBIDDEN_IN_WORKFLOWS.test(text)) {
    failures.push(
      `${file}: names the Expo app's Worker \`oxy-inbox\`; no workflow here may deploy it.`,
    );
  }
  const named = configs.filter((config) => text.includes(config));
  const own = WORKFLOWS[file];
  if (!own) {
    for (const config of named) {
      failures.push(`${file}: names ${config}, which only its own workflow deploys.`);
    }
    if (/\bwrangler\b/.test(text)) {
      failures.push(
        `${file}: runs wrangler; only ${Object.keys(WORKFLOWS).join(' and ')} deploy a Worker.`,
      );
    }
    continue;
  }
  const commands = [...text.matchAll(/wrangler\s+(?!@)([a-z][a-z-]*)/g)].map((m) => m[1]);
  if (commands.some((command) => command !== 'deploy')) {
    failures.push(
      `${file}: runs wrangler ${JSON.stringify(commands)}; it may only \`wrangler deploy\` its own config.`,
    );
  }
  const deploys = [...text.matchAll(/wrangler deploy[\s\S]*?--config\s+"?([^"\s]+)"?/g)].map(
    (m) => m[1],
  );
  if (deploys.length !== 1 || !deploys[0].endsWith(`/${own.config}`)) {
    failures.push(
      `${file}: deploys ${JSON.stringify(deploys)}, expected exactly one \`--config\` ending in ${own.config}.`,
    );
  }
  for (const config of named) {
    if (config !== own.config)
      failures.push(`${file}: names ${config}, another workflow's Worker.`);
  }
  const branches = [...text.matchAll(/^\s*branches:\s*\[([^\]]*)\]/gm)].flatMap((m) =>
    m[1].split(',').map((branch) => branch.trim()),
  );
  if (branches.length === 0 || branches.some((branch) => branch !== own.branch)) {
    failures.push(`${file}: runs on ${JSON.stringify(branches)}, expected only ${own.branch}.`);
  }
  if (!text.includes(`github.ref == 'refs/heads/${own.branch}'`)) {
    failures.push(`${file}: does not hold its jobs to refs/heads/${own.branch}.`);
  }
  if (own.gate && !text.includes(own.gate)) {
    failures.push(
      `${file}: the switch \`${own.gate}\` is missing; merging it would release by itself.`,
    );
  }
}

if (failures.length > 0) {
  console.error('check-frontend-worker-targets: the web app would deploy somewhere else:\n');
  for (const failure of failures) console.error(`  - ${failure}`);
  console.error(
    "\nmain's deploy.yml deploys oxy-inbox (inbo.sh, inbox.oxy.so) until the cutover; never name it here.",
  );
  process.exit(1);
}

console.log(
  `check-frontend-worker-targets: ${EXPECTED.map((entry) => entry.name).join(', ')} → ${[...claimed.keys()].join(', ')}.`,
);
