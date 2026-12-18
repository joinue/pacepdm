#!/usr/bin/env node
/**
 * Runs a command while holding a machine-wide lock, so only one full gate
 * (`npm run check`) or test run (`npm test`) is going at a time.
 *
 * Several sessions work in this repo at once, each from its own worktree.
 * When four of them ran the gate together the machine slowed to a crawl and
 * every run took several times longer. A second run now waits for the first
 * one to finish, then starts.
 *
 *   node scripts/gate-lock.mjs npm run check:steps   # npm run check
 *   node scripts/gate-lock.mjs node scripts/run-vitest.mjs run   # npm test
 *
 * The lock is a directory in the OS temp folder (mkdir is atomic), shared by
 * every worktree on the machine. It records the holder's pid; a lock whose
 * holder is gone, or that is older than STALE_AFTER_MS, is taken over.
 *
 * `npm run check` runs `npm test` inside it, so the holder sets
 * PACE_GATE_LOCK_HELD for its children and a nested call runs straight
 * through instead of waiting on itself.
 *
 * While it holds the lock it also shares the tools' caches between worktrees
 * (gate-cache.mjs): restore before the run, save after. Holding the lock is
 * what makes it the only writer of the shared copy.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { syncCaches } from "./gate-cache.mjs";

const LOCK_DIR = join(tmpdir(), "pace-pdm-gate.lock");
const OWNER_FILE = join(LOCK_DIR, "owner.json");
const POLL_MS = 2000;
const STALE_AFTER_MS = 30 * 60 * 1000;

const command = process.argv.slice(2);
if (command.length === 0) {
  console.error("gate-lock: no command given");
  process.exit(2);
}

function run() {
  const result = spawnSync(command.join(" "), {
    stdio: "inherit",
    shell: true,
    env: { ...process.env, PACE_GATE_LOCK_HELD: "1" },
  });
  if (result.error) {
    console.error(`gate-lock: could not start ${command[0]}: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

if (process.env.PACE_GATE_LOCK_HELD === "1") process.exit(run());

function readOwner() {
  try {
    return JSON.parse(readFileSync(OWNER_FILE, "utf8"));
  } catch {
    // Mid-creation (directory made, file not yet written) or unreadable.
    return null;
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function isStale(owner) {
  if (!owner) {
    // A holder that died between making the directory and writing the file.
    try {
      return Date.now() - statSync(LOCK_DIR).mtimeMs > 10_000;
    } catch {
      return false;
    }
  }
  return !isAlive(owner.pid) || Date.now() - owner.started > STALE_AFTER_MS;
}

function tryAcquire() {
  try {
    mkdirSync(LOCK_DIR);
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
  writeFileSync(
    OWNER_FILE,
    JSON.stringify({
      pid: process.pid,
      cwd: process.cwd(),
      command: command.join(" "),
      started: Date.now(),
    })
  );
  return true;
}

function release() {
  const owner = readOwner();
  if (owner && owner.pid === process.pid) rmSync(LOCK_DIR, { recursive: true, force: true });
}

const sleeper = new Int32Array(new SharedArrayBuffer(4));
const waitStarted = Date.now();
let announced = false;

while (!tryAcquire()) {
  const owner = readOwner();
  if (isStale(owner)) {
    console.error(`gate-lock: taking over a stale lock${owner ? ` from pid ${owner.pid}` : ""}`);
    rmSync(LOCK_DIR, { recursive: true, force: true });
    continue;
  }
  if (!announced && owner) {
    console.error(
      `gate-lock: another run is going (pid ${owner.pid}, ${owner.command}, in ${owner.cwd}). Waiting for it to finish…`
    );
    announced = true;
  }
  Atomics.wait(sleeper, 0, 0, POLL_MS);
}

if (announced) {
  console.error(`gate-lock: waited ${Math.round((Date.now() - waitStarted) / 1000)}s; starting.`);
}

let status = 1;
try {
  syncCaches("restore");
  status = run();
  syncCaches("save");
} finally {
  release();
}
process.exit(status);
