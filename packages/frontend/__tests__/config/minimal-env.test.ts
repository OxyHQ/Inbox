import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { OXY_API_URL, OXY_AUTH_REDIRECT_URI, OXY_CLIENT_ID } from '@/constants/oxy';

// Inbox ships to one environment. The only configuration it has is real secrets
// (the Cloudflare deploy credentials, held by GitHub) and one optional local API
// override; everything else is a constant in the code. These tests are what
// keeps a repo variable, an EAS `env` block or a second `process.env` read from
// growing back (docs/environment.md).

const frontendRoot = resolve(__dirname, '../..');
const repoRoot = resolve(frontendRoot, '../..');
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8');

describe('minimal environment', () => {
  it('has one production client id for the bundle, the binary and the OTA publish', () => {
    const { clientId } = JSON.parse(read('packages/frontend/oxy-client.json')) as {
      clientId: string;
    };
    expect(OXY_CLIENT_ID).toBe(clientId);
    expect(OXY_CLIENT_ID).toMatch(/^oxy_dk_[0-9a-f]{48}$/);
    const appConfig = require('../../app.config.js') as {
      expo: { plugins: Array<string | [string, { clientId?: string }]> };
    };
    const updates = appConfig.expo.plugins.find(
      (plugin) => Array.isArray(plugin) && plugin[0] === '@oxy.so/app-preset/plugin/withOxyUpdates',
    ) as [string, { clientId: string }];
    expect(updates[1].clientId).toBe(OXY_CLIENT_ID);
    expect(read('.github/workflows/publish-update.yml')).toContain('oxy-client.json');
  });

  it('defaults every endpoint to production', () => {
    expect(OXY_API_URL).toBe('https://api.oxy.so');
    expect(OXY_AUTH_REDIRECT_URI).toBe('https://inbo.sh');
  });

  it('sets no build env in the web deploy, the native profile or the OTA publish', () => {
    const deploy = read('.github/workflows/deploy.yml');
    expect(deploy).not.toMatch(/EXPO_PUBLIC_|\bvars\./);
    // The only secrets the deploy reads are the Cloudflare credentials.
    const secrets = [...deploy.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]).sort();
    expect([...new Set(secrets)]).toEqual(['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN']);
    const eas = JSON.parse(read('packages/frontend/eas.json')) as {
      build: Record<string, { env?: unknown }>;
    };
    expect(eas.build.production.env).toBeUndefined();
    expect(read('.github/workflows/publish-update.yml')).not.toMatch(/OXY_API_URL|vars\./);
  });

  it('reads EXPO_PUBLIC_API_URL in one place and no other app env var', () => {
    const files = execFileSync(
      'git',
      ['grep', '-lE', 'process\\.env\\.', '--', ':(exclude)__tests__', ':(exclude)*.md'],
      { cwd: frontendRoot, encoding: 'utf8' },
    )
      .split('\n')
      .filter(Boolean)
      .sort();
    // OXY_BUILD_ID is substituted by @oxy.so/app-preset's Babel config, APP_VARIANT
    // is a build-time switch for the dev applicationId, and eslint.config.js only
    // names the prefix in a comment; none is configuration anyone sets.
    expect(files).toEqual([
      'app.config.js',
      'constants/oxy.ts',
      'eslint.config.js',
      'hooks/queries/persistedQueryCache.ts',
    ]);
  });
});
