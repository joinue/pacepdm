#!/usr/bin/env node
/**
 * Wait for CI on a pushed commit and say whether it passed.
 *
 *   npm run ci:wait               the commit at origin/main
 *   npm run ci:wait -- <sha>      a particular commit
 *
 * Why: work goes straight to main and the local gate is sometimes skipped, so
 * CI is the check that a push did not break anything. On 2026-12-17 it had
 * failed on ten pushes in a row, from several sessions, on a formatting error
 * nobody looked at. "Push, then check CI" needs a command that does the
 * checking, so this is it: run it after every push.
 *
 * It reads the public GitHub API (the repository is public), so it needs no
 * token; GITHUB_TOKEN is used when set, for the higher rate limit. Without
 * one GitHub allows 60 calls an hour per IP, shared by every session on this
 * machine, so it polls once a minute and, when the limit is hit, waits for it
 * to reset rather than giving up. It waits up to 30 minutes in all. Exit code: 0 passed, 1 failed,
 * 2 could not tell (no run appeared, timed out, or the API refused).
 *
 * On a failure it prints the failing job and step and GitHub's annotations,
 * which carry the first lines of the error, so the cause is usually visible
 * without opening the logs (which need a signed-in browser).
 */
import { execFileSync } from "node:child_process";

const POLL_MS = 60_000;
const TIMEOUT_MS = 30 * 60_000;
const WORKFLOW = "CI";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function repoSlug() {
  const url = git("remote", "get-url", "origin");
  const m = url.match(/github\.com[:/](.+?)(?:\.git)?$/);
  if (!m) throw new Error(`origin is not a GitHub remote: ${url}`);
  return m[1];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const deadline = Date.now() + TIMEOUT_MS;

async function api(path) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "ci-wait" };
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  for (;;) {
    const res = await fetch(`https://api.github.com/repos/${repoSlug()}${path}`, { headers });
    if (res.ok) return res.json();
    const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
    const limited =
      (res.status === 403 || res.status === 429) &&
      res.headers.get("x-ratelimit-remaining") === "0";
    if (limited && reset && reset + 5_000 < deadline) {
      const at = new Date(reset).toLocaleTimeString();
      console.log(`GitHub's hourly limit for this machine is used up; waiting until ${at}.`);
      await sleep(reset - Date.now() + 5_000);
      continue;
    }
    throw new Error(`GitHub API ${res.status} on ${path}: ${await res.text()}`);
  }
}

async function main() {
  let sha = process.argv[2];
  if (!sha) {
    git("fetch", "-q", "origin");
    sha = git("rev-parse", "origin/main");
  } else {
    sha = git("rev-parse", sha);
  }
  const short = sha.slice(0, 7);
  console.log(`Waiting for ${WORKFLOW} on ${short}…`);

  let run = null;
  while (Date.now() < deadline) {
    const { workflow_runs: runs } = await api(`/actions/runs?head_sha=${sha}&per_page=20`);
    run = runs.find((r) => r.name === WORKFLOW) ?? null;
    if (run?.status === "completed") break;
    await sleep(POLL_MS);
  }

  if (!run) {
    console.log(`No ${WORKFLOW} run appeared for ${short}. Was it pushed to main?`);
    process.exit(2);
  }
  if (run.status !== "completed") {
    console.log(`${WORKFLOW} on ${short} is still ${run.status} after 30 minutes: ${run.html_url}`);
    process.exit(2);
  }
  if (run.conclusion === "success") {
    console.log(`${WORKFLOW} passed on ${short}.`);
    return;
  }

  console.log(`${WORKFLOW} ${run.conclusion} on ${short}: ${run.html_url}`);
  const { jobs } = await api(`/actions/runs/${run.id}/jobs`);
  for (const job of jobs) {
    if (job.conclusion === "success" || job.conclusion === "skipped") continue;
    const step = job.steps?.find((s) => s.conclusion === "failure");
    console.log(`  job "${job.name}" ${job.conclusion}${step ? `, at step "${step.name}"` : ""}`);
    const notes = await api(`/check-runs/${job.id}/annotations`);
    for (const a of notes) {
      if (a.annotation_level !== "failure") continue;
      console.log(
        `    ${a.path}:${a.start_line}  ${a.message.split("\n").slice(0, 6).join("\n      ")}`
      );
    }
  }
  console.log(`Fix it on main now: every later push fails the same way until it is.`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
