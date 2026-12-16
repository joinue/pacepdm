-- PACE PDM Migration 082: issues
--
-- Updates (migration 060) carries what engineering changed out to the rest
-- of the company. Nothing carried a problem in: a customer complaint or a
-- "this drawing is wrong" reached engineering by email, and whoever raised
-- it never heard what happened. An issue is that report, with an owner, a
-- status, and the ECO or project that answers it. docs/plans/issues.md has
-- the whole design.
--
-- ── The four tables ─────────────────────────────────────────────────────
--
-- `issues`          — the report. `number` is per workspace and shown as
--                     ISS-0042. `status` is one of four stored states; "in
--                     progress" is not among them, because it is worked out
--                     from the links and a stored copy could disagree with
--                     them. `resolution` is the sentence the reporter is
--                     told when it closes. `partId` / `fileId` / `releaseId`
--                     / `projectId` say what the issue is ABOUT.
-- `issue_links`     — the work that ANSWERS an issue: an ECO or a project,
--                     exactly one a row, any number of rows an issue. One
--                     project often answers several complaints.
-- `issue_comments`  — the thread, the same shape as `change_log_comments`.
-- `issue_files`     — attachments, the same shape as `change_log_files`:
--                     in the vault bucket under an `issues/` prefix, and
--                     deliberately not rows in `files`.
--
-- ── Who may do what ─────────────────────────────────────────────────────
--
-- Nothing here decides that; the routes do. Reporting, reading and
-- commenting need a session and nothing more. `issue.manage` (acknowledge,
-- assign, link, close) is new and is granted below to every role that
-- already holds `file.edit`, the way 066 granted `project.edit`: by what a
-- role can do, never by its name. Admin's `*` already covers it.
--
-- ── Notifications ───────────────────────────────────────────────────────
--
-- An 'issue' type, added to the CHECK on `notifications.type`. The list is
-- 066's plus 'issue'.
--
-- ── RLS ─────────────────────────────────────────────────────────────────
--
-- Deny-all on all four: reached only through server code with the service
-- role (docs/decisions/rls-new-tables.md). They are in scripts/rls-probe.mjs.
--
-- ── The app runs with or without this ───────────────────────────────────
--
-- Until it is pasted nothing links to /issues, so nothing reads these
-- tables. The sidebar entry is added once the tables are confirmed live.
--
-- ── What was verified ───────────────────────────────────────────────────
--
-- Run twice, on 2026-12-16, against a throwaway local PostgreSQL 15 holding
-- stub `tenants`, `tenant_users`, `roles`, `parts`, `files`, `releases`,
-- `projects`, `ecos` and `notifications` tables: both runs clean. Checked by
-- insert: a second issue with the same number in one workspace is refused,
-- the same number in another is accepted; a status outside the four is
-- refused; a link naming both an ECO and a project, or neither, is refused;
-- the same ECO linked twice to one issue is refused. A role holding
-- `file.edit` gained `issue.manage` once, not twice; a role holding `*` and
-- a role holding only `file.view` were left alone.
--
-- Idempotent. Not verified against the live database.

-- ── 1. Issues ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "issues" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "number" integer NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "status" text NOT NULL DEFAULT 'OPEN',
  "resolution" text,
  "reporterId" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "ownerId" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "severity" text,
  "customer" text,
  "partId" text REFERENCES "parts"("id") ON DELETE SET NULL,
  "fileId" text REFERENCES "files"("id") ON DELETE SET NULL,
  "releaseId" text REFERENCES "releases"("id") ON DELETE SET NULL,
  "projectId" text REFERENCES "projects"("id") ON DELETE SET NULL,
  "clientRequestKey" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "editedAt" timestamptz,
  "closedAt" timestamptz,
  "deletedAt" timestamptz
);

-- ISS-0042 means one issue in a workspace, withdrawn ones included: a number
-- that has been quoted to a customer is never handed out again.
CREATE UNIQUE INDEX IF NOT EXISTS "issues_tenant_number_key"
  ON "issues" ("tenantId", "number");

-- A retried create returns the issue the first attempt made.
CREATE UNIQUE INDEX IF NOT EXISTS "issues_tenant_request_key"
  ON "issues" ("tenantId", "clientRequestKey")
  WHERE "clientRequestKey" IS NOT NULL;

-- What the list does on every load: one tab of this workspace's issues.
CREATE INDEX IF NOT EXISTS "issues_list_idx"
  ON "issues" ("tenantId", "status", "createdAt" DESC)
  WHERE "deletedAt" IS NULL;

-- A CHECK and not free text: the tabs and the flow in status-flows.ts are
-- written against these four.
DO $$ BEGIN
  ALTER TABLE "issues" DROP CONSTRAINT IF EXISTS "issues_status_check";
  ALTER TABLE "issues"
    ADD CONSTRAINT "issues_status_check"
    CHECK ("status" IN ('OPEN','ACKNOWLEDGED','RESOLVED','WONT_FIX'));
END $$;

-- ── 2. Linked work ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "issue_links" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "issueId" text NOT NULL REFERENCES "issues"("id") ON DELETE CASCADE,
  "ecoId" text REFERENCES "ecos"("id") ON DELETE CASCADE,
  "projectId" text REFERENCES "projects"("id") ON DELETE CASCADE,
  "linkedById" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

-- A link is to an ECO or to a project, never both and never neither.
DO $$ BEGIN
  ALTER TABLE "issue_links" DROP CONSTRAINT IF EXISTS "issue_links_one_target_check";
  ALTER TABLE "issue_links"
    ADD CONSTRAINT "issue_links_one_target_check"
    CHECK ((("ecoId" IS NOT NULL)::int + ("projectId" IS NOT NULL)::int) = 1);
END $$;

-- The same work is linked to an issue once.
CREATE UNIQUE INDEX IF NOT EXISTS "issue_links_issue_eco_key"
  ON "issue_links" ("issueId", "ecoId")
  WHERE "ecoId" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "issue_links_issue_project_key"
  ON "issue_links" ("issueId", "projectId")
  WHERE "projectId" IS NOT NULL;

-- The reverse view: the issues an ECO or a project answers.
CREATE INDEX IF NOT EXISTS "issue_links_eco_idx"
  ON "issue_links" ("tenantId", "ecoId")
  WHERE "ecoId" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "issue_links_project_idx"
  ON "issue_links" ("tenantId", "projectId")
  WHERE "projectId" IS NOT NULL;

-- ── 3. The thread ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "issue_comments" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "issueId" text NOT NULL REFERENCES "issues"("id") ON DELETE CASCADE,
  "authorId" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "body" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "editedAt" timestamptz,
  "deletedAt" timestamptz
);

CREATE INDEX IF NOT EXISTS "issue_comments_thread_idx"
  ON "issue_comments" ("issueId", "createdAt")
  WHERE "deletedAt" IS NULL;

-- ── 4. Attachments ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "issue_files" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "issueId" text NOT NULL REFERENCES "issues"("id") ON DELETE CASCADE,
  "storageKey" text NOT NULL,
  "fileName" text NOT NULL,
  "contentType" text,
  "sizeBytes" bigint,
  "uploadedById" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "issue_files_issue_idx"
  ON "issue_files" ("issueId");

-- ── 5. RLS ──────────────────────────────────────────────────────────────

ALTER TABLE "issues" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "issue_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "issue_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "issue_files" ENABLE ROW LEVEL SECURITY;

-- ── 6. The notification type ────────────────────────────────────────────

ALTER TABLE "notifications"
  DROP CONSTRAINT IF EXISTS "notifications_type_check";

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_type_check"
  CHECK ("type" IN ('approval','transition','checkout','eco','system','leadtime','changelog','mention','project','issue'));

-- ── 7. Backfill the new permission ──────────────────────────────────────
--
-- DEFAULT_ROLES only runs when a workspace is created, so the roles that
-- exist already are given `issue.manage` here: every role that can edit
-- engineering data, system or custom. A role holding `*` has it already.

UPDATE "roles"
   SET "permissions" = "permissions" || '["issue.manage"]'::jsonb,
       "updatedAt" = now()
 WHERE NOT ("permissions" @> '["issue.manage"]'::jsonb)
   AND NOT ("permissions" @> '["*"]'::jsonb)
   AND "permissions" @> '["file.edit"]'::jsonb;

-- ── Verification ────────────────────────────────────────────────────────
--
--   select count(*) from "issues";
--   select relname, relrowsecurity from pg_class
--    where relname in ('issues','issue_links','issue_comments','issue_files');
--   select pg_get_constraintdef(oid) from pg_constraint
--    where conname = 'notifications_type_check';
--   select name, permissions @> '["issue.manage"]'::jsonb as can_manage
--     from roles order by 1;
