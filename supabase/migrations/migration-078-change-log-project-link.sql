-- PACE PDM Migration 078: an update can say which project it is about
--
-- Updates (the change log, migration 060) is where engineering tells the
-- rest of the company what changed. The project board (migration 066) is
-- where engineering says what it is working on. Until now nothing joined the
-- two: a post about the bracket redesign and the bracket redesign's card did
-- not know about each other, so "what has been said about this project" had
-- no answer short of scrolling.
--
-- This adds the one column that joins them. A post may name one project; it
-- never has to. The feed shows the project on the post and can be narrowed to
-- one project's posts, and a project's card links to them.
--
-- ── Why a column and not a join table ───────────────────────────────────
--
-- The post already points at the record it is about with a column each
-- (`partId`, `fileId`, `ecoId`, `releaseId`, all from 060). A post about two
-- projects is two posts, as it would be for two parts.
--
-- ── What happens to the link ────────────────────────────────────────────
--
-- ON DELETE SET NULL, like the four beside it. Projects are archived, never
-- deleted, so this only fires when a workspace is removed, where the post
-- goes too.
--
-- ── Who sees it ─────────────────────────────────────────────────────────
--
-- Nothing here decides that. The route does: a project's name is only sent
-- to someone who holds `project.view`, the same boundary the board keeps.
--
-- ── The app runs with or without this ───────────────────────────────────
--
-- Until it is pasted, the feed reads and posts exactly as before and simply
-- does not offer a project. Nothing needs redeploying afterwards: the feed
-- notices the column on its next load.
--
-- ── What was verified ───────────────────────────────────────────────────
--
-- Run twice, on 2026-12-16, against a throwaway local PostgreSQL 15 holding
-- stub `tenants`, `projects` and `change_log_posts` tables: both runs
-- succeed and the second changes nothing. Checked there: the column, its
-- foreign key and the index exist once; a post can name a project, and
-- cannot name one that does not exist; deleting the project leaves the post
-- with no project; deleting the workspace removes both without an error.
--
-- Idempotent. NOT verified against the live database: introspect it after
-- pasting (docs/decisions/hand-applied-migrations.md).

ALTER TABLE "change_log_posts"
  ADD COLUMN IF NOT EXISTS "projectId" text REFERENCES "projects"("id") ON DELETE SET NULL;

-- "Everything said about this project", newest first. Partial, because most
-- posts name no project and a withdrawn post is never listed.
CREATE INDEX IF NOT EXISTS "change_log_posts_project_idx"
  ON "change_log_posts" ("tenantId", "projectId", "createdAt" DESC)
  WHERE "deletedAt" IS NULL AND "projectId" IS NOT NULL;

-- So the API sees the new column without waiting for its next reload.
NOTIFY pgrst, 'reload schema';

-- ── Verification ────────────────────────────────────────────────────────
--
--   select column_name, data_type, is_nullable from information_schema.columns
--    where table_name = 'change_log_posts' and column_name = 'projectId';
--
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid = '"change_log_posts"'::regclass and contype = 'f'
--    order by 1;
--
--   select indexdef from pg_indexes where indexname = 'change_log_posts_project_idx';
