#!/usr/bin/env node
/**
 * `npm run help:stamp`: re-date the help articles whose words changed.
 *
 * Runs `src/lib/help/stamps.test.ts` with HELP_STAMP=1, which writes
 * `src/lib/help/updated.json` instead of checking it. Commit the file it
 * writes. Articles whose words did not change keep their dates.
 */

import { spawnSync } from "node:child_process";

const result = spawnSync(
  process.execPath,
  ["scripts/run-vitest.mjs", "run", "src/lib/help/stamps.test.ts"],
  { stdio: "inherit", env: { ...process.env, HELP_STAMP: "1" } }
);
process.exit(result.status ?? 1);
