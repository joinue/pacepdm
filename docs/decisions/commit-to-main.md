# Work goes straight to main

**Status:** active
**Decided:** 2026-12-14
**Applies to:** every commit, by people and AI sessions alike

## The rule

Commit and push directly to `main`. No feature branches, no pull requests, no
work left waiting on a branch. Keep half-built features unreachable instead: no
code on a live path that touches a table before its hand-applied migration is
confirmed live.

## Why

The owner wants changes live as they land, not queued behind review. Several
sessions work in the same folder at the same time, which shapes how a commit
gets to `main` safely.

## How

1. **Stage by explicit path.** Never `git add -A` or `git add .`. The working
   folder holds other sessions' uncommitted work. Never switch its branch,
   stash, or reset it by hand: the sync script below is the one thing that
   moves it, and it keeps every edit.
2. **Use a scratch worktree when the folder is dirty.**
   `git worktree add --detach <scratch>/work origin/main`, link
   `node_modules` in as a junction, commit there, and push with
   `git push origin HEAD:refs/heads/main`.
3. **The shared folder is always kept at `main`.** The owner works in it and
   expects to see everything that is on GitHub. A project hook
   (`.claude/settings.json`) runs `scripts/sync-shared-folder.mjs` after every
   shell command that pushes, from any session or worktree. It backs the
   folder up under `refs/backup/sync-*`, takes main's version of every file
   nobody changed there, merges main into every file someone did, and leaves a
   file whose change clashes with main exactly as it was, listed in its
   output. Read that output: a clash on a file you are editing is yours to
   settle. Run it by hand with `npm run sync:folder`. On 2026-12-17 the folder
   had fallen 32 commits behind, and files on GitHub were missing from it,
   because nothing ever moved it forward.
   Commits from any worktree run the pre-commit hook too: `core.hooksPath` is
   set to the main folder's `.husky/_` by absolute path (a worktree has no
   `.husky/_` of its own, so until 2026-12-17 no commit from a scratch worktree
   ran a single check). On a new machine, run once:
   `git config core.hooksPath C:/Users/MarcS/Documents/pace-pdm/.husky/_`.
   Do not run `next dev` in the worktree you commit from: it writes
   `.next/dev/types`, and the hook's typecheck then fails.
4. **Run the full gate on the committed state.** A push deploys. Run
   `npm run check`, tests included, even for a commit that is only SQL or docs:
   some tests read migration files and plans. A green gate in the shared folder
   does not prove `HEAD` is green, because others' uncommitted edits are in it.
   Run it once, just before pushing; while working, run only the test files you
   touched. `npm run check` and `npm test` hold a machine-wide lock
   (`scripts/gate-lock.mjs`), so a second run waits for the first instead of
   running beside it and slowing every session down. The lock holder also
   shares tsc's and ESLint's caches between worktrees
   (`scripts/gate-cache.mjs`), so a fresh worktree's gate starts warm instead
   of typechecking and linting everything from nothing.
5. **Fetch right before pushing.** If `origin/main` moved, rebase and re-run
   the gate. Migration numbers and plan metric blocks collide most often:
   check `git ls-tree origin/main supabase/migrations/` before committing a
   migration, and re-run `npm run lint:plans -- --update` after a rebase.
6. **Never force-push `main`.** If your commit was dropped by someone else's
   force-push, cherry-pick it onto the current `main` and push normally.
7. **Push in the same turn you commit.** An unpushed commit in the shared
   folder can vanish when another session resets it. A few minutes after
   pushing, confirm with `git merge-base --is-ancestor <sha> origin/main`.
8. **Wait for CI after every push: `npm run ci:wait`.** It polls the public
   GitHub API until CI on `origin/main` finishes, then prints the failing job,
   step and GitHub's annotations (the first lines of the error), so the cause
   shows without opening the logs. If it fails, fix `main` before anything
   else: every later push fails the same way until it is fixed. On 2026-12-17
   CI had failed on ten pushes in a row, from several sessions, on one
   unformatted file nobody had looked at. Pass a sha to wait for a particular
   commit (`npm run ci:wait -- <sha>`). Exit code 0 passed, 1 failed, 2 could
   not tell. Unsigned, GitHub allows 60 calls an hour per IP, shared by every
   session on the machine; the script polls once a minute and waits out the
   limit when it is used up. Set `GITHUB_TOKEN` to lift it.

## Installing packages

Run `npm install` or `npm ci` in the shared folder only when no other install
is running there. Three at once on 2026-12-16 left it missing packages and
broke the dev server.

## Removing a scratch worktree

Remove the `node_modules` junction first, with `cmd /c rmdir <copy>\node_modules`,
and only then run `git worktree remove --force`. Removing the worktree first
follows the junction and deletes the shared `node_modules/.bin`.
