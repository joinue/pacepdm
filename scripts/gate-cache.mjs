#!/usr/bin/env node
/**
 * Shares the gate's tool caches between worktrees on this machine.
 *
 * Every session gates from a fresh scratch worktree, so each `npm run check`
 * used to typecheck and lint the whole tree from nothing, even though nearly
 * every file was the same as in the previous run. Measured on 2026-12-18,
 * cold against restored: tsc 14s → 2s, eslint 19s → 1s, about a third of the
 * gate. Vitest (~30s) has no result cache.
 *
 *   node scripts/gate-cache.mjs restore   # copy the shared caches in
 *   node scripts/gate-cache.mjs save      # copy this worktree's caches out
 *
 * gate-lock.mjs restores before a gate and saves after it, so the shared copy
 * is only ever written by the one run holding the lock. The pre-commit hook
 * restores before its typecheck; restoring only reads.
 *
 * Every cache here decides by file CONTENT, never by mtime (a fresh checkout
 * gives every file a new mtime), so a restored cache cannot pass a file that
 * changed. A cache that does not match is simply a miss.
 *
 * - tsc: `tsconfig.tsbuildinfo`. Its paths are relative to the worktree, and
 *   `node_modules` resolves through the link to the main folder, so the copy
 *   is kept per relative location of `node_modules`: scratch worktrees share
 *   one copy, the main folder has its own.
 * - eslint: `.cache/eslint` (see `lint` in package.json). It keys files by
 *   absolute path, so the saving worktree's path is rewritten to the
 *   restoring one's.
 * - prettier is not shared. `format:check` keeps a cache in `.cache/prettier`,
 *   but Prettier hashes each file's options, absolute path included, so a copy
 *   from another folder never matches. It still helps a second gate in the
 *   same worktree.
 *
 * A failure here never fails the gate; it warns and the tools run cold.
 * The shared copy lives in the OS temp folder: delete it to start over.
 */

import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

const SHARED_DIR = join(tmpdir(), "pace-pdm-gate-cache");

/** Caches whose content names files by absolute path. */
const PATH_KEYED = [{ name: "eslint", local: join(".cache", "eslint") }];

function tscSharedFile(cwd) {
  let modules;
  try {
    modules = relative(cwd, realpathSync(join(cwd, "node_modules")));
  } catch {
    modules = "node_modules";
  }
  const key = createHash("sha1").update(modules).digest("hex").slice(0, 12);
  return join(SHARED_DIR, `tsc-${key}.tsbuildinfo`);
}

/** The text a path prefix takes inside a JSON string. */
function jsonPrefix(path) {
  return JSON.stringify(path + sep).slice(1, -1);
}

function rewritePaths(text, from, to) {
  if (from === to) return text;
  const pattern = jsonPrefix(from).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Windows hands out the same folder as c:\… and C:\….
  const flags = process.platform === "win32" ? "gi" : "g";
  return text.replace(new RegExp(pattern, flags), () => jsonPrefix(to));
}

/** Write via a temporary file, so a reader never sees half a cache. */
function writeAtomic(file, contents) {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, contents);
  renameSync(temporary, file);
}

function copyAtomic(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  const temporary = `${to}.${process.pid}.tmp`;
  copyFileSync(from, temporary);
  renameSync(temporary, to);
}

export function restoreCaches(cwd = process.cwd()) {
  const restored = [];
  const tsc = tscSharedFile(cwd);
  if (existsSync(tsc)) {
    copyAtomic(tsc, join(cwd, "tsconfig.tsbuildinfo"));
    restored.push("tsc");
  }
  for (const { name, local } of PATH_KEYED) {
    const shared = join(SHARED_DIR, `${name}.json`);
    if (!existsSync(shared)) continue;
    const { cwd: savedFrom, cache } = JSON.parse(readFileSync(shared, "utf8"));
    writeAtomic(join(cwd, local), rewritePaths(cache, savedFrom, cwd));
    restored.push(name);
  }
  return restored;
}

export function saveCaches(cwd = process.cwd()) {
  const saved = [];
  const buildInfo = join(cwd, "tsconfig.tsbuildinfo");
  if (existsSync(buildInfo)) {
    copyAtomic(buildInfo, tscSharedFile(cwd));
    saved.push("tsc");
  }
  for (const { name, local } of PATH_KEYED) {
    const file = join(cwd, local);
    if (!existsSync(file)) continue;
    const cache = readFileSync(file, "utf8");
    writeAtomic(join(SHARED_DIR, `${name}.json`), JSON.stringify({ cwd, cache }));
    saved.push(name);
  }
  return saved;
}

/** Runs one direction, warning instead of throwing. */
export function syncCaches(direction, cwd = process.cwd()) {
  try {
    return direction === "save" ? saveCaches(cwd) : restoreCaches(cwd);
  } catch (error) {
    console.error(
      `gate-cache: could not ${direction} the shared caches (${error.message}); running cold.`
    );
    return [];
  }
}

if (process.argv[1]?.endsWith("gate-cache.mjs")) {
  const direction = process.argv[2];
  if (direction !== "restore" && direction !== "save") {
    console.error("usage: node scripts/gate-cache.mjs restore|save");
    process.exit(2);
  }
  syncCaches(direction);
}
