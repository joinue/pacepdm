-- PACE PDM Migration 066: the project board
--
-- Engineering tracks its projects in people's heads and in status emails.
-- This is the schema for a board that replaces those emails: a card per
-- project, a column per product family, a weekly update per card, and
-- reminders the app sends itself. The full design, and the reasoning behind
-- every choice below, is docs/plans/project-board.md.
--
-- A project is a coordination record, not a controlled one. It approves
-- nothing, releases nothing and locks nothing — the ECO and release process
-- still does that — which is what keeps it from becoming a second change
-- record that disagrees with the first. Same stance as migration 060.
--
-- ── One paste, on purpose ───────────────────────────────────────────────
--
-- This creates every table the first phase needs, including three whose
-- features ship after launch (comments, attachments, the reminder pause).
-- Migrations are pasted by hand, so one paste now beats three later, and an
-- unused table with RLS on costs nothing.
--
-- ── The tables ──────────────────────────────────────────────────────────
--
-- `product_lines`        — the board's columns. A real table rather than
--                          names on a board, so a rename is not a delete and
--                          parts or files can point at a line later.
-- `project_stages`       — how far along a card is. A second list, because a
--                          card stays in its product line from start to end
--                          and the column therefore shows no progress.
-- `projects`             — the card. `health` is separate from stage. The
--                          lead is a column here (`leadId`), not a row in
--                          project_members, so "every card has a lead" is
--                          something a query can check.
-- `project_members`      — contributors only.
-- `project_updates`      — the weekly update. `dueFor` is the deadline it
--                          counts toward; a missed week is a deadline with no
--                          update, computed from this table and never from
--                          what was emailed.
-- `project_changes`      — append-only history of target dates, health and
--                          stage. One table for all three, so the card's
--                          history and the weekly digest are one query each.
-- `project_comments`     — replies, shaped like change_log_comments.
-- `project_files`        — loose attachments, shaped like change_log_files
--                          and for the same reason never rows in `files`.
-- `project_settings`     — one row per workspace: the reporting schedule and
--                          who receives what. NO ROW MEANS NO EMAILS, which
--                          is also what keeps a workspace that never asked
--                          for reporting (the E2E workspace shares this
--                          database) from being reminded about anything.
-- `project_notices_sent` — the claim that stops a scheduled notice going out
--                          twice. The cron inserts first and sends only if
--                          the insert won, as approval_reminders does.
--
-- ── Nothing here is destroyed ───────────────────────────────────────────
--
-- Lines and stages archive. Projects archive. Updates have no delete route.
-- Comments and attachments soft-delete. A removed user never takes what they
-- wrote with them: authors, approvers and "changed by" are ON DELETE SET
-- NULL, and so is the lead — a card whose lead is gone shows "No lead" and is
-- chased, rather than vanishing from the reminder run.
--
-- ── No workspace-specific data ──────────────────────────────────────────
--
-- No product lines, no people, no settings row. Seeding one workspace from a
-- migration has failed here three times (059 silently did nothing, 062
-- needed a name edited in by hand, 063 gave up and seeded every workspace).
-- Product lines are typed on the settings page. The one settings row is
-- inserted by hand until its form exists; the template is at the bottom of
-- this file.
--
-- Every workspace does get the five default stages, because a card cannot be
-- created without one. New workspaces get the same five from
-- DEFAULT_PROJECT_STAGES in src/lib/projects.ts (tenants/route.ts).
--
-- ── Permissions ─────────────────────────────────────────────────────────
--
-- `project.view`, `project.edit` and `project.configure` are new. Their
-- constants land in src/lib/permissions.ts with the first routes that enforce
-- them (the conventions linter refuses a permission nothing reads). Until
-- then these are strings the app ignores. DEFAULT_ROLES only runs at tenant
-- creation, so
-- existing roles are backfilled here, by what they already hold and never by
-- name: view and edit go to every role with `file.edit`, configure to every
-- role with `eco.approve`. Viewer and the sales roles hold neither and so do
-- not see the board, which is the owner's decision — unreleased work and
-- early dates stay inside engineering.
--
-- Re-running re-grants a permission an admin has since removed from a role.
-- 057 has the same property; run this once.
--
-- ── RLS ─────────────────────────────────────────────────────────────────
--
-- Deny-all on all ten: reached only through server code with the service
-- role (docs/decisions/rls-new-tables.md). Added to scripts/rls-probe.mjs.
-- No realtime publication — the board refetches on load and on focus.
--
-- ── What was verified ───────────────────────────────────────────────────
--
-- Run twice, on 2026-12-14, against a throwaway local PostgreSQL 15 holding
-- stub `tenants`, `tenant_users`, `roles` and `notifications` tables: both
-- runs succeed, and the second changes nothing. Checked there: five stages
-- per workspace and still five after the re-run; Engineer and Manager gain
-- view and edit, Manager alone gains configure, Viewer and Sales gain
-- nothing; RLS on for all ten tables; each CHECK and unique index refuses
-- what it should; removing a user leaves their card with no lead; deleting a
-- workspace removes its board without a foreign-key error.
--
-- Idempotent. NOT verified against the live database — introspect it after
-- pasting (docs/decisions/hand-applied-migrations.md).

-- ── 1. Product lines ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "product_lines" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "tone" text NOT NULL DEFAULT 'default',
  "sortOrder" integer NOT NULL DEFAULT 0,
  "archivedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

-- One live line per name. Partial, so an archived "Mounting" does not stop a
-- new one being created.
CREATE UNIQUE INDEX IF NOT EXISTS "product_lines_name_key"
  ON "product_lines" ("tenantId", lower("name"))
  WHERE "archivedAt" IS NULL;

-- ── 2. Stages ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "project_stages" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "exitCriteria" text,
  "tone" text NOT NULL DEFAULT 'default',
  "sortOrder" integer NOT NULL DEFAULT 0,
  "isDone" boolean NOT NULL DEFAULT false,
  "archivedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "project_stages_name_key"
  ON "project_stages" ("tenantId", lower("name"))
  WHERE "archivedAt" IS NULL;

-- ── 3. Projects ─────────────────────────────────────────────────────────
--
-- `productLineId` and `stageId` carry no ON DELETE on purpose. Lines and
-- stages are archived, never deleted, so the default (NO ACTION) only ever
-- fires on a mistake. RESTRICT would look stricter and is wrong here: it is
-- checked at once rather than at the end of the statement, so deleting a
-- tenant — which cascades to its lines and its projects together — could
-- fail on whichever row Postgres reached first.

CREATE TABLE IF NOT EXISTS "projects" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "productLineId" text NOT NULL REFERENCES "product_lines"("id"),
  "stageId" text NOT NULL REFERENCES "project_stages"("id"),
  "leadId" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "health" text NOT NULL DEFAULT 'ON_TRACK',
  "sourcing" text,
  "isAccessory" boolean NOT NULL DEFAULT false,
  "customerName" text,
  "targetDate" date NOT NULL,
  "baselineTargetDate" date NOT NULL,
  "firstDueFor" date,
  "lastUpdateAt" timestamptz,
  "createdById" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "clientRequestKey" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "archivedAt" timestamptz
);

DO $$ BEGIN
  ALTER TABLE "projects" DROP CONSTRAINT IF EXISTS "projects_health_check";
  ALTER TABLE "projects"
    ADD CONSTRAINT "projects_health_check"
    CHECK ("health" IN ('ON_TRACK','AT_RISK','BLOCKED'));

  ALTER TABLE "projects" DROP CONSTRAINT IF EXISTS "projects_sourcing_check";
  ALTER TABLE "projects"
    ADD CONSTRAINT "projects_sourcing_check"
    CHECK ("sourcing" IS NULL OR "sourcing" IN ('BUILT','SOURCED'));
END $$;

-- What the board loads: this workspace's live cards.
CREATE INDEX IF NOT EXISTS "projects_board_idx"
  ON "projects" ("tenantId")
  WHERE "archivedAt" IS NULL;

-- "My projects", and the reminder run's "cards this person leads".
CREATE INDEX IF NOT EXISTS "projects_lead_idx"
  ON "projects" ("tenantId", "leadId")
  WHERE "archivedAt" IS NULL;

-- A retried create collides here instead of making a second card
-- (migration 021 is the pattern; src/app/api/boms/route.ts handles both the
-- pre-check hit and the 23505 race).
CREATE UNIQUE INDEX IF NOT EXISTS "projects_tenantId_clientRequestKey_key"
  ON "projects" ("tenantId", "clientRequestKey")
  WHERE "clientRequestKey" IS NOT NULL;

-- ── 4. Contributors ─────────────────────────────────────────────────────
--
-- The one place a removed user takes a row with them: a membership with no
-- member means nothing. The audit log keeps who was on the card.

CREATE TABLE IF NOT EXISTS "project_members" (
  "projectId" text NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "tenantUserId" text NOT NULL REFERENCES "tenant_users"("id") ON DELETE CASCADE,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("projectId", "tenantUserId")
);

CREATE INDEX IF NOT EXISTS "project_members_user_idx"
  ON "project_members" ("tenantUserId");

-- ── 5. Weekly updates ───────────────────────────────────────────────────
--
-- No "deletedAt": an update is never deleted, only edited, and an edit is
-- marked. `health` is the card's health as it stood when this was posted.

CREATE TABLE IF NOT EXISTS "project_updates" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "projectId" text NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "authorId" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "dueFor" date NOT NULL,
  "health" text NOT NULL,
  "changed" text NOT NULL,
  "next" text,
  "blockedOrDecision" text,
  "noChange" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "editedAt" timestamptz
);

-- A card's updates, newest first, as the drawer shows them.
CREATE INDEX IF NOT EXISTS "project_updates_project_idx"
  ON "project_updates" ("projectId", "createdAt" DESC);

-- "Which cards have an update for this deadline?" — the reminder run.
CREATE INDEX IF NOT EXISTS "project_updates_due_idx"
  ON "project_updates" ("tenantId", "dueFor");

-- ── 6. History ──────────────────────────────────────────────────────────
--
-- `fromValue` / `toValue` are text: an ISO date for TARGET_DATE, a health
-- value for HEALTH, a stage id for STAGE. `reason` is the one line a date
-- change must carry. `approvedById` is who a stage move says approved it;
-- the route requires it, and the column is nullable only so that removing
-- that user later does not break the row.

CREATE TABLE IF NOT EXISTS "project_changes" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "projectId" text NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "fromValue" text,
  "toValue" text,
  "reason" text,
  "approvedById" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "changedById" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE "project_changes" DROP CONSTRAINT IF EXISTS "project_changes_kind_check";
  ALTER TABLE "project_changes"
    ADD CONSTRAINT "project_changes_kind_check"
    CHECK ("kind" IN ('TARGET_DATE','HEALTH','STAGE'));

  ALTER TABLE "project_changes" DROP CONSTRAINT IF EXISTS "project_changes_reason_check";
  ALTER TABLE "project_changes"
    ADD CONSTRAINT "project_changes_reason_check"
    CHECK ("kind" <> 'TARGET_DATE' OR length(btrim(coalesce("reason", ''))) > 0);
END $$;

-- A card's history, newest first.
CREATE INDEX IF NOT EXISTS "project_changes_project_idx"
  ON "project_changes" ("projectId", "createdAt" DESC);

-- "What moved this week?" — the weekly digest.
CREATE INDEX IF NOT EXISTS "project_changes_recent_idx"
  ON "project_changes" ("tenantId", "createdAt" DESC);

-- ── 7. Comments ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "project_comments" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "projectId" text NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "authorId" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "body" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "editedAt" timestamptz,
  "deletedAt" timestamptz
);

CREATE INDEX IF NOT EXISTS "project_comments_thread_idx"
  ON "project_comments" ("projectId", "createdAt")
  WHERE "deletedAt" IS NULL;

-- ── 8. Attachments ──────────────────────────────────────────────────────
--
-- In the vault bucket under a `projects/` prefix. Removing one sets
-- `deletedAt`; the row and the stored file both stay.

CREATE TABLE IF NOT EXISTS "project_files" (
  "id" text PRIMARY KEY,
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "projectId" text NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "storageKey" text NOT NULL,
  "fileName" text NOT NULL,
  "contentType" text,
  "sizeBytes" bigint,
  "uploadedById" text REFERENCES "tenant_users"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "deletedAt" timestamptz,
  "deletedById" text REFERENCES "tenant_users"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "project_files_project_idx"
  ON "project_files" ("projectId")
  WHERE "deletedAt" IS NULL;

-- ── 9. Reporting settings ───────────────────────────────────────────────
--
-- One row per workspace, keyed by the workspace. Days of the week are
-- 0 (Sunday) to 6 (Saturday), as JavaScript's getDay() counts them. Times
-- are wall-clock times in `timezone`, an IANA name; `tenants` has no
-- timezone of its own, so reporting cannot be switched on without one.
--
-- The four lists hold tenant_users ids. Arrays cannot carry a foreign key,
-- so the app drops anyone inactive or removed when it reads them.

CREATE TABLE IF NOT EXISTS "project_settings" (
  "tenantId" text PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
  "reportingEnabled" boolean NOT NULL DEFAULT false,
  "timezone" text,
  "updateDueDow" smallint NOT NULL DEFAULT 5,
  "updateDueTime" time NOT NULL DEFAULT '12:00',
  "workdayStart" time NOT NULL DEFAULT '08:00',
  "workdayEnd" time NOT NULL DEFAULT '17:00',
  "leadReminderDow" smallint NOT NULL DEFAULT 1,
  "leadReminderTime" time NOT NULL DEFAULT '09:00',
  "chaseDow" smallint NOT NULL DEFAULT 2,
  "chaseTime" time NOT NULL DEFAULT '09:00',
  "digestDow" smallint NOT NULL DEFAULT 1,
  "digestTime" time NOT NULL DEFAULT '09:00',
  "newCardGraceDays" integer NOT NULL DEFAULT 2,
  "missedWeeksToEscalate" integer NOT NULL DEFAULT 2,
  "chaseUserIds" text[] NOT NULL DEFAULT '{}',
  "escalateUserIds" text[] NOT NULL DEFAULT '{}',
  "alertUserIds" text[] NOT NULL DEFAULT '{}',
  "digestUserIds" text[] NOT NULL DEFAULT '{}',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE "project_settings" DROP CONSTRAINT IF EXISTS "project_settings_dow_check";
  ALTER TABLE "project_settings"
    ADD CONSTRAINT "project_settings_dow_check"
    CHECK (
      "updateDueDow" BETWEEN 0 AND 6
      AND "leadReminderDow" BETWEEN 0 AND 6
      AND "chaseDow" BETWEEN 0 AND 6
      AND "digestDow" BETWEEN 0 AND 6
    );

  -- Switched on with no timezone, every time above is ambiguous.
  ALTER TABLE "project_settings" DROP CONSTRAINT IF EXISTS "project_settings_timezone_check";
  ALTER TABLE "project_settings"
    ADD CONSTRAINT "project_settings_timezone_check"
    CHECK (NOT "reportingEnabled" OR length(btrim(coalesce("timezone", ''))) > 0);
END $$;

-- ── 10. Notices already sent ────────────────────────────────────────────
--
-- The primary key is the claim. `forDate` is the deadline a reminder, chase
-- or escalation belongs to, or the day a weekly digest is for. One row per
-- recipient, because each scheduled notice is one message per person.

CREATE TABLE IF NOT EXISTS "project_notices_sent" (
  "tenantId" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "forDate" date NOT NULL,
  "recipientId" text NOT NULL REFERENCES "tenant_users"("id") ON DELETE CASCADE,
  "sentAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("tenantId", "kind", "forDate", "recipientId")
);

DO $$ BEGIN
  ALTER TABLE "project_notices_sent" DROP CONSTRAINT IF EXISTS "project_notices_sent_kind_check";
  ALTER TABLE "project_notices_sent"
    ADD CONSTRAINT "project_notices_sent_kind_check"
    CHECK ("kind" IN ('REMINDER','CHASE','ESCALATION','DIGEST'));
END $$;

-- ── 11. The reminder pause ──────────────────────────────────────────────
--
-- Each person pauses their own lead reminders until a date, and may name
-- who gets them meanwhile. A removed cover simply stops being one.

ALTER TABLE "tenant_users"
  ADD COLUMN IF NOT EXISTS "remindersPausedUntil" date;

ALTER TABLE "tenant_users"
  ADD COLUMN IF NOT EXISTS "remindersCoverId" text
  REFERENCES "tenant_users"("id") ON DELETE SET NULL;

-- ── 12. RLS ─────────────────────────────────────────────────────────────

ALTER TABLE "product_lines"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_stages"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "projects"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_members"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_updates"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_changes"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_comments"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_files"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_settings"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_notices_sent" ENABLE ROW LEVEL SECURITY;

-- ── 13. The notification type ───────────────────────────────────────────
--
-- Its own type, so a person can keep board email while muting something
-- else. The list is 061's plus 'project'.

ALTER TABLE "notifications"
  DROP CONSTRAINT IF EXISTS "notifications_type_check";

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_type_check"
  CHECK ("type" IN ('approval','transition','checkout','eco','system','leadtime','changelog','mention','project'));

-- ── 14. Default stages, for every workspace that has none ───────────────
--
-- Guarded on the workspace having no stages at all, archived or not — not on
-- each name. A workspace that has renamed "Launched" must not get a second
-- one back on a re-run. Mirrors DEFAULT_PROJECT_STAGES in src/lib/projects.ts.

INSERT INTO "project_stages" ("id", "tenantId", "name", "tone", "sortOrder", "isDone")
SELECT gen_random_uuid()::text, t."id", s."name", s."tone", s."sortOrder", s."isDone"
  FROM "tenants" t
 CROSS JOIN (
   VALUES
     ('Concept',   'muted',   0, false),
     ('Design',    'info',    1, false),
     ('Prototype', 'purple',  2, false),
     ('Testing',   'orange',  3, false),
     ('Launched',  'success', 4, true)
 ) AS s("name", "tone", "sortOrder", "isDone")
 WHERE NOT EXISTS (
   SELECT 1 FROM "project_stages" ps WHERE ps."tenantId" = t."id"
 );

-- ── 15. Backfill the new permissions ────────────────────────────────────

UPDATE "roles"
   SET "permissions" = "permissions" || '["project.view"]'::jsonb,
       "updatedAt" = now()
 WHERE NOT ("permissions" @> '["project.view"]'::jsonb)
   AND NOT ("permissions" @> '["*"]'::jsonb)
   AND "permissions" @> '["file.edit"]'::jsonb;

UPDATE "roles"
   SET "permissions" = "permissions" || '["project.edit"]'::jsonb,
       "updatedAt" = now()
 WHERE NOT ("permissions" @> '["project.edit"]'::jsonb)
   AND NOT ("permissions" @> '["*"]'::jsonb)
   AND "permissions" @> '["file.edit"]'::jsonb;

UPDATE "roles"
   SET "permissions" = "permissions" || '["project.configure"]'::jsonb,
       "updatedAt" = now()
 WHERE NOT ("permissions" @> '["project.configure"]'::jsonb)
   AND NOT ("permissions" @> '["*"]'::jsonb)
   AND "permissions" @> '["eco.approve"]'::jsonb;

-- ── Verification ────────────────────────────────────────────────────────
--
--   -- ten tables, all with RLS on:
--   select relname, relrowsecurity from pg_class
--    where relname in ('product_lines','project_stages','projects','project_members',
--                      'project_updates','project_changes','project_comments',
--                      'project_files','project_settings','project_notices_sent')
--    order by 1;
--
--   -- five stages per workspace:
--   select t.name, count(s.id) from tenants t
--     left join project_stages s on s."tenantId" = t.id group by t.name;
--
--   -- who can see, edit and configure the board:
--   select name,
--          permissions @> '["project.view"]'::jsonb      as can_view,
--          permissions @> '["project.edit"]'::jsonb      as can_edit,
--          permissions @> '["project.configure"]'::jsonb as can_configure
--     from roles order by 1;
--
--   select pg_get_constraintdef(oid) from pg_constraint
--    where conname = 'notifications_type_check';
--
-- ── Switching reporting on, until the settings form exists ──────────────
--
-- NOT part of this migration — it names one workspace and its people, so it
-- is run by hand, once, after the accounts exist. Look the ids up first:
--
--   select id, name from tenants;
--   select id, "fullName" from tenant_users where "tenantId" = '<tenant id>' and "isActive";
--
-- Then, leaving "reportingEnabled" false until a dry run of the reminder job
-- (GET /api/cron/project-reminders?dryRun=1) shows the right people:
--
--   insert into project_settings
--     ("tenantId", "timezone", "chaseUserIds", "escalateUserIds", "alertUserIds", "digestUserIds")
--   values
--     ('<tenant id>', 'America/Phoenix',
--      array['<chaser id>'], array['<escalation id>'],
--      array['<chaser id>','<escalation id>'],
--      array['<chaser id>','<escalation id>','<digest-only id>'])
--   on conflict ("tenantId") do nothing;
--
-- To switch reporting on, use the statement at the bottom of migration 067,
-- not a bare update of "reportingEnabled": it also records when reporting
-- started, which is what stops the reminder job chasing deadlines that passed
-- while the board was still being set up.
