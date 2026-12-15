#!/usr/bin/env node
/**
 * Runs Vitest from a working directory whose drive letter is uppercase.
 *
 * On Windows, a process can be started in `c:\Users\…` or `C:\Users\…`. They
 * are the same directory, but Vitest resolves some of its own modules through
 * the path as given and others through the real path, so from the lowercase
 * form it loads itself twice. The second copy has no runner, and every test
 * file fails before a single test runs:
 *
 *   Error: Vitest failed to find the runner.
 *
 * PowerShell normalises the letter, so `npm test` from there has always
 * worked. Git Bash (`cd /c/…`) and the shells that editors and AI agents
 * spawn do not, and that is how most automated runs in this repo start.
 * Passing `--root` with an uppercase path does not help; the working
 * directory itself has to be right before Vitest starts.
 *
 * Everything after the script name is passed through, so:
 *
 *   node scripts/run-vitest.mjs run             # npm test
 *   node scripts/run-vitest.mjs                 # npm run test:watch
 *   node scripts/run-vitest.mjs run --coverage  # npm run test:coverage
 *
 * On other platforms the path has no drive letter and this is a plain
 * pass-through.
 */

import { spawnSync } from "node:child_process";
import { join } from "node:path";

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const vitest = join(cwd, "node_modules", "vitest", "vitest.mjs");

const result = spawnSync(process.execPath, [vitest, ...process.argv.slice(2)], {
  cwd,
  stdio: "inherit",
});

if (result.error) {
  console.error(`run-vitest: could not start Vitest: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
