// The Worker target guard passes this repository and fails each way the web app could reach the Expo app's Worker or mix
// the beta's and production's targets: run on a copy of the files it reads, each test changing one.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const guard = join(root, '.github/scripts/check-frontend-worker-targets.mjs');
const copies = [];

/** A git repository holding the files the guard reads, with `change(dir)` applied, and the guard's result there. */
function run(change = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'worker-targets-'));
  copies.push(dir);
  cpSync(join(root, '.github/workflows'), join(dir, '.github/workflows'), { recursive: true });
  mkdirSync(join(dir, 'deploy/web'), { recursive: true });
  for (const file of ['wrangler.toml', 'wrangler.production.toml']) {
    cpSync(join(root, 'deploy/web', file), join(dir, 'deploy/web', file));
  }
  mkdirSync(join(dir, 'packages/frontend'), { recursive: true });
  cpSync(join(root, 'packages/frontend/bloom.json'), join(dir, 'packages/frontend/bloom.json'));
  change(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['add', '-A'], { cwd: dir });
  return spawnSync('node', [guard], { cwd: dir, encoding: 'utf8' });
}

function edit(dir, file, from, to) {
  const path = join(dir, file);
  const text = readFileSync(path, 'utf8');
  assert.ok(text.includes(from), `${file} has no ${from}`);
  writeFileSync(path, text.replace(from, to));
}

function fails(result, pattern) {
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, pattern);
}

afterEach(() => {
  for (const dir of copies.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('check-frontend-worker-targets', () => {
  it('passes the repository as it is', () => {
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      /inbox-web, inbox-web-production → beta\.inbo\.sh, inbo\.sh, inbox\.oxy\.so/,
    );
  });

  it("fails a config that names the Expo app's Worker", () => {
    fails(
      run((dir) =>
        edit(
          dir,
          'deploy/web/wrangler.production.toml',
          'name = "inbox-web-production"',
          'name = "oxy-inbox"',
        ),
      ),
      /oxy-inbox/,
    );
  });

  it("fails a beta that claims production's host", () => {
    fails(
      run((dir) =>
        edit(dir, 'deploy/web/wrangler.toml', 'pattern = "beta.inbo.sh"', 'pattern = "inbo.sh"'),
      ),
      /routes are \["inbo\.sh"\]|a hostname belongs to one Worker/,
    );
  });

  it('fails a config that answers on workers.dev', () => {
    fails(
      run((dir) =>
        edit(dir, 'deploy/web/wrangler.toml', 'workers_dev = false', 'workers_dev = true'),
      ),
      /workers_dev/,
    );
  });

  it("fails the Expo app's wrangler.toml beside the Bloom app", () => {
    fails(
      run((dir) => {
        mkdirSync(join(dir, 'packages/frontend'), { recursive: true });
        writeFileSync(join(dir, 'packages/frontend/wrangler.toml'), 'name = "oxy-inbox"\n');
      }),
      /packages\/frontend\/wrangler\.toml: a wrangler config other than/,
    );
  });

  it('fails a workflow that deploys the Expo Worker', () => {
    fails(
      run((dir) =>
        writeFileSync(
          join(dir, '.github/workflows/deploy.yml'),
          'on: { push: { branches: [main] } }\njobs:\n  d:\n    steps:\n      - run: bunx wrangler@4 deploy --name oxy-inbox\n',
        ),
      ),
      /deploy\.yml: names the Expo app's Worker/,
    );
  });

  it('fails a beta workflow that runs on main', () => {
    fails(
      run((dir) =>
        edit(
          dir,
          '.github/workflows/deploy-web-beta.yml',
          'branches: [bloom]',
          'branches: [bloom, main]',
        ),
      ),
      /deploy-web-beta\.yml: runs on/,
    );
  });

  it('fails a beta workflow that deploys the production config', () => {
    fails(
      run((dir) =>
        edit(
          dir,
          '.github/workflows/deploy-web-beta.yml',
          'deploy/web/wrangler.toml"',
          'deploy/web/wrangler.production.toml"',
        ),
      ),
      /deploy-web-beta\.yml: deploys/,
    );
  });

  it('fails a production config that gives up the old host (the Expo Worker would have to stay)', () => {
    fails(
      run((dir) =>
        edit(
          dir,
          'deploy/web/wrangler.production.toml',
          'pattern = "inbox.oxy.so"',
          'pattern = "x.inbo.sh"',
        ),
      ),
      /routes are/,
    );
  });

  it('fails a beta that claims the old host', () => {
    fails(
      run((dir) =>
        edit(
          dir,
          'deploy/web/wrangler.toml',
          'pattern = "beta.inbo.sh"',
          'pattern = "inbox.oxy.so"',
        ),
      ),
      /routes are|a hostname belongs to one Worker/,
    );
  });

  it('fails the move of the hosts anywhere but the production job', () => {
    fails(
      run((dir) =>
        edit(
          dir,
          '.github/workflows/deploy-web-beta.yml',
          '      - name: Deploy the Worker',
          '      - run: node deploy/web/move-domains.mjs detach\n      - name: Deploy the Worker',
        ),
      ),
      /deploy-web-beta\.yml: moves custom domains/,
    );
  });

  it('fails a detach after the deploy that claims the hosts', () => {
    fails(
      run((dir) => {
        const file = join(dir, '.github/workflows/deploy-web.yml');
        const text = readFileSync(file, 'utf8');
        const step = text.slice(
          text.indexOf('      - name: Detach inbo.sh'),
          text.indexOf('      - name: Deploy the Worker'),
        );
        writeFileSync(
          file,
          text
            .replace(step, '')
            .replace(
              '      - name: The new Worker answers both hosts',
              `${step}      - name: The new Worker answers both hosts`,
            ),
        );
      }),
      /detached before the job's `wrangler deploy`/,
    );
  });

  it('fails a production job that no longer waits for the gate', () => {
    fails(
      run((dir) => edit(dir, '.github/workflows/deploy-web.yml', '    needs: gate\n', '')),
      /not held to main and to the gate job/,
    );
  });

  it("fails bloom.json without the old host's redirect", () => {
    fails(
      run((dir) =>
        edit(
          dir,
          'packages/frontend/bloom.json',
          '"hostRedirects": { "inbox.oxy.so": "inbo.sh" },',
          '',
        ),
      ),
      /web\.hostRedirects/,
    );
  });

  it('fails an Android release that runs automatically before a production release', () => {
    fails(
      run((dir) =>
        edit(
          dir,
          '.github/workflows/android-release.yml',
          '          AUTOMATIC_AFTER_PRODUCTION: "true"\n',
          '',
        ),
      ),
      /AUTOMATIC_AFTER_PRODUCTION/,
    );
  });

  it('fails a repository variable switch on the Android release', () => {
    fails(
      run((dir) =>
        edit(
          dir,
          '.github/workflows/android-release.yml',
          '!inputs.promote-version-code }}',
          "!inputs.promote-version-code && vars.BLOOM_ANDROID_RELEASES == 'true' }}",
        ),
      ),
      /a repository variable switch/,
    );
  });

  it('fails a production workflow without its switch', () => {
    fails(
      run((dir) =>
        edit(dir, '.github/workflows/deploy-web.yml', "vars.BLOOM_WEB_DEPLOY == 'true' &&", ''),
      ),
      /the switch/,
    );
  });
});
