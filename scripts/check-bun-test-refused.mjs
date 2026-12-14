#!/usr/bin/env node

/**
 * `bun test` must be REFUSED, not half-run (bunfig.toml `[test].preload`).
 * Asserted rather than assumed: a preload that silently stopped loading would
 * leave the suite reporting a plausible smaller number under the wrong runner,
 * which is the entire hazard the guard exists for.
 *
 * The pattern is the guard's own sentence, NOT "bun test": that substring
 * appears in bun's `bun test v1.x` banner, so grepping for it would pass
 * identically whether or not the guard ever loaded. Exit code alone is no
 * better: a half-run suite also exits non-zero.
 *
 * Usage: node scripts/check-bun-test-refused.mjs
 */

import { spawnSync } from 'node:child_process';

const GUARD = 'does not support `bun test`';
let failed = false;
for (const dir of ['.', 'packages/frontend']) {
  const result = spawnSync('bun', ['test'], { cwd: dir, encoding: 'utf8' });
  if (result.error) {
    console.error(`cannot run bun test in ${dir}: ${result.error.message}`);
    process.exit(1);
  }
  const out = `${result.stdout}${result.stderr}`;
  console.log(`--- ${dir} → exit ${result.status}`);
  if (result.status === 0) {
    console.error(`bun test succeeded in ${dir}; the refuse-bun-test preload is not wired.`);
    failed = true;
  } else if (!out.includes(GUARD)) {
    console.error(`bun test failed in ${dir}, but not via the guard; it half-ran the suite:`);
    console.error(out.split('\n').slice(0, 10).join('\n'));
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
