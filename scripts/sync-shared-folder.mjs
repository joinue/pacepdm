#!/usr/bin/env node
/**
 * `npm run sync:folder`: bring the shared project folder up to `origin/main`,
 * keeping every edit in it.
 *
 * Sessions push from scratch worktrees (docs/decisions/commit-to-main.md), so
 * nothing ever moved the owner's own folder forward: it fell dozens of
 * commits behind, and files that were on GitHub were missing from it. This
 * runs after every push (a project hook in .claude/settings.json) and can be
 * run by hand from any worktree; it always acts on the main folder.
 *
 * What it does, without ever losing work:
 *
 *   1. Backs up the folder's commits and its uncommitted edits under
 *      refs/backup/sync-<time> (`git stash create`, which does not touch the
 *      files). The ten most recent backups are kept.
 *   2. For each file main changed since the folder and main parted, compares
 *      it with what is on disk (the folder's own commits and edits together):
 *      - not changed in the folder: takes main's version;
 *      - changed in the folder: merges that change with main's, three ways.
 *        A file whose change clashes with main is left exactly as it was and
 *        listed, for whoever is editing it to settle.
 *   3. Moves the branch to origin/main. The files on disk are only written
 *      as step 2 says.
 *
 * As a hook it is called with `--hook` after every shell command, and does
 * nothing unless the command ran `git push`.
 *
 * It stops without changing anything when the folder is not on `main`, when
 * a merge or rebase is under way, or when another run holds the lock.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const KEEP_BACKUPS = 10;

function git(args, opts = {}) {
  return execFileSync("git", args, {
    cwd: opts.cwd,
    encoding: opts.encoding ?? "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 256 * 1024 * 1024,
  });
}

function tryGit(args, opts) {
  try {
    return git(args, opts);
  } catch {
    return null;
  }
}

/** The main worktree: the first one `git worktree list` names. */
function mainFolder() {
  const list = git(["worktree", "list", "--porcelain"]);
  const first = list.split("\n").find((line) => line.startsWith("worktree "));
  return first.slice("worktree ".length).trim();
}

const lf = (buf) => Buffer.from(buf.toString("binary").replace(/\r\n/g, "\n"), "binary");

/** A file's content at a revision, or null where it does not exist there.
 * `cat-file`, not `show`: `show` reads a missing path with `[` in it (a
 * route folder like `[fileId]`) as a pattern, matches nothing, and succeeds. */
function blob(cwd, rev, file) {
  const out = tryGit(["cat-file", "blob", `${rev}:${file}`], { cwd, encoding: "buffer" });
  return out === null ? null : lf(out);
}

function main() {
  const cwd = mainFolder();
  const gitDir = path.resolve(cwd, git(["rev-parse", "--git-dir"], { cwd }).trim());

  const branch = git(["branch", "--show-current"], { cwd }).trim();
  if (branch !== "main")
    return console.log(`sync: ${cwd} is on "${branch}", not main; left alone.`);
  for (const busy of ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD"]) {
    if (fs.existsSync(path.join(gitDir, busy)))
      return console.log("sync: a merge or rebase is under way in the folder; left alone.");
  }

  const lock = path.join(gitDir, "sync-shared-folder.lock");
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch {
    const age = Date.now() - fs.statSync(lock).mtimeMs;
    if (age < 5 * 60_000) return console.log("sync: another sync is running; left alone.");
    fs.writeFileSync(lock, String(process.pid));
  }

  try {
    git(["fetch", "-q", "origin", "main"], { cwd });
    const OLD = git(["rev-parse", "HEAD"], { cwd }).trim();
    const NEW = git(["rev-parse", "origin/main"], { cwd }).trim();
    if (OLD === NEW) return console.log("sync: the folder is already at origin/main.");

    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
    git(["update-ref", `refs/backup/sync-${stamp}-head`, OLD], { cwd });
    const wip = git(["stash", "create"], { cwd }).trim();
    if (wip) git(["update-ref", `refs/backup/sync-${stamp}-wip`, wip], { cwd });
    pruneBackups(cwd);

    const unpushed = git(["cherry", "origin/main", OLD], { cwd })
      .split("\n")
      .filter((line) => line.startsWith("+ "));
    // Our side is what is on disk: the folder's own commits and its
    // uncommitted edits together. The base is where it and main parted.
    const BASE = git(["merge-base", OLD, NEW], { cwd }).trim();
    // --no-renames: a moved file is its old path removed and its new path
    // added. With rename detection, git names only the new path, and the old
    // copy was left behind on disk.
    const changed = git(["diff", "--name-only", "--no-renames", BASE, NEW], { cwd })
      .split("\n")
      .filter(Boolean);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sync-"));
    const left = [];
    const writes = [];
    const removes = [];
    let merged = 0;
    let updated = 0;
    for (const file of changed) {
      const full = path.join(cwd, file);
      const ours = fs.existsSync(full) ? lf(fs.readFileSync(full)) : null;
      const base = blob(cwd, BASE, file);
      const theirs = blob(cwd, NEW, file);
      const same = (x, y) => (x === null ? y === null : y !== null && x.equals(y));
      if (same(ours, theirs)) continue;
      if (same(ours, base)) {
        // Not changed here: take main's version.
        if (theirs === null) removes.push(full);
        else writes.push([full, theirs]);
        updated++;
        continue;
      }
      if (ours === null || base === null || theirs === null) {
        left.push(`${file} (added or removed on one side, changed on the other)`);
        continue;
      }
      const [o, b, t] = ["ours", "base", "theirs"].map((n) => path.join(tmp, n));
      fs.writeFileSync(o, ours);
      fs.writeFileSync(b, base);
      fs.writeFileSync(t, theirs);
      try {
        execFileSync("git", ["merge-file", "-q", o, b, t], { stdio: "ignore" });
        writes.push([full, fs.readFileSync(o)]);
        merged++;
      } catch {
        left.push(`${file} (its edit clashes with main)`);
      }
    }
    fs.rmSync(tmp, { recursive: true, force: true });

    // Move the branch; the index follows, the files on disk do not. Then
    // write only what the loop above decided.
    git(["reset", "-q", NEW], { cwd });
    for (const [full, content] of writes) {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    }
    for (const full of removes) {
      fs.rmSync(full, { force: true });
      // Folders the removal left empty go too, up to the folder's root.
      for (let dir = path.dirname(full); dir.length > cwd.length; dir = path.dirname(dir)) {
        try {
          fs.rmdirSync(dir);
        } catch {
          break;
        }
      }
    }

    console.log(
      `sync: ${cwd} is at origin/main (${NEW.slice(0, 7)}). ${updated} file(s) updated, ${merged} edit(s) merged.`
    );
    if (unpushed.length) {
      console.log(
        `sync: ${unpushed.length} local commit(s) were not on main. Their changes are kept as edits in the folder, and the commits in refs/backup/sync-${stamp}-head:`
      );
      for (const line of unpushed) {
        const sha = line.slice(2).trim();
        console.log(`  ${git(["log", "-1", "--format=%h %s", sha], { cwd }).trim()}`);
      }
    }
    if (left.length) {
      console.log("sync: left as they were, for whoever is editing them to settle:");
      for (const line of left) console.log(`  ${line}`);
    }
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

function pruneBackups(cwd) {
  const refs = git(
    ["for-each-ref", "--sort=-refname", "--format=%(refname)", "refs/backup/sync-*"],
    {
      cwd,
    }
  )
    .split("\n")
    .filter(Boolean);
  const stamps = [...new Set(refs.map((r) => r.replace(/-(head|wip)$/, "")))];
  for (const old of stamps.slice(KEEP_BACKUPS)) {
    for (const ref of refs.filter((r) => r.startsWith(old)))
      git(["update-ref", "-d", ref], { cwd });
  }
}

/** Run as a hook (`--hook`): the tool call arrives on stdin; act only after a
 * command that pushed. */
function pushedInThisCall() {
  try {
    const input = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
    return /\bgit\b[^\n]*\bpush\b/.test(String(input?.tool_input?.command ?? ""));
  } catch {
    return false;
  }
}

try {
  if (!process.argv.includes("--hook") || pushedInThisCall()) main();
} catch (error) {
  console.error(`sync: stopped, nothing more changed. ${error.message}`);
  process.exit(0);
}
