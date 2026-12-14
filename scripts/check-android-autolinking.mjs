#!/usr/bin/env node

/**
 * The installed Oxy Services satisfies what the app declares, so the Android
 * device-session sources that `oxy-doctor-expo-android` then requires
 * (`validate:android-autolinking` in package.json) come from the version the
 * app was written against. Moved verbatim from the CI step of the same name.
 *
 * Usage: node scripts/check-android-autolinking.mjs
 */

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const semver = require('semver');
const fromApp = createRequire(resolve('packages/frontend/package.json'));
const declared = fromApp('./package.json').dependencies?.['@oxy.so/services'];
const installed = fromApp('@oxy.so/services/package.json').version;
if (
  typeof declared !== 'string' ||
  !semver.validRange(declared) ||
  !semver.valid(installed) ||
  !semver.satisfies(installed, declared)
) {
  console.error('Installed Oxy Services does not satisfy the app declaration');
  process.exit(1);
}
