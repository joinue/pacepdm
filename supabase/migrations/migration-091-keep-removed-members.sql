-- PACE PDM Migration 091: removing a member no longer erases them from the record
--
-- Closes AUD-1 of the AUD-003 rollout audit (docs/plans/functional-audit.md,
-- Stage 3). "Remove from workspace" hard-deleted the `tenant_users` row, and
-- migration 035 had made every foreign key to it ON DELETE SET NULL so that
-- the delete would go through. The person then vanished from every audit row
-- they wrote (which read as "System"), every approval decision and history
-- entry they signed, every ECO they wrote or implemented, every release they
-- made and every version they uploaded. Two removals had already done this in
-- production by 2026-12-17: 14 audit rows, 7 approval history rows and 2
-- approval requests lost their actor. Those ids are gone; nothing here can
-- bring them back.
--
-- From this deploy on, removal keeps the row: the app marks it removed
-- (`removedAt`, `removedById`) and inactive, hides it from the Users page, and
-- revives it if the person is invited again. Only a pending invitation, which
-- has no history, is still deleted outright.
--
-- What this migration does:
--
-- 1. Adds `tenant_users."removedAt"` and `"removedById"`.
-- 2. Adds `audit_logs."actorName"` and `"actorEmail"`, filled on insert by a
--    trigger from the actor's member row, and backfilled for existing rows.
--    A trigger rather than the app so that rows written inside database
--    functions (`implement_eco`) carry the name too. The name is as it was
--    when the row was written, which is what an audit trail should show.
-- 3. Recreates the eight foreign keys that say who did something as
--    NO ACTION instead of SET NULL, so a delete of a member with history is
--    refused rather than quietly erasing them. The constraint names are kept:
--    the app's PostgREST embeds name them. Every foreign key on each column
--    that points at tenant_users is dropped first, whatever it is called, so
--    a constraint that is live under another name cannot survive alongside
--    the new one and keep nulling. NO ACTION, not RESTRICT: it is checked at
--    the end of the statement, so deleting a whole tenant (which cascades to
--    both sides) still works.
--
-- The other SET NULL keys (BOM, part and file creators, project and issue
-- authors, and so on) are left alone. They no longer fire, because accepted
-- members are not deleted, and changing them is not needed to close this.
--
-- Must be applied BEFORE the deploy that ships the matching code: the code
-- writes `removedAt`, and refuses to remove anyone without it.
--
-- Idempotent: columns and the trigger are created if missing, the backfill
-- only touches rows without a name, and the foreign keys are dropped and
-- recreated each run.
--
-- Verify after pasting (each should return the row shown):
--   select confdeltype from pg_constraint where conname = 'audit_logs_userId_fkey';  -- 'a'
--   select count(*) from audit_logs where "userId" is not null and "actorName" is null;  -- 0
--
-- Test-run on PGlite (Postgres 17) against the relevant tables: removal of a
-- member with history refused, tenant delete still cascading, the trigger
-- naming new rows, the backfill, and a second run changing nothing.

-- 1. Removed members ---------------------------------------------------------

alter table "tenant_users" add column if not exists "removedAt" timestamptz;
alter table "tenant_users" add column if not exists "removedById" text;

-- 2. The actor's name on each audit row --------------------------------------

alter table "audit_logs" add column if not exists "actorName" text;
alter table "audit_logs" add column if not exists "actorEmail" text;

create or replace function audit_logs_stamp_actor() returns trigger
language plpgsql as $$
begin
  if new."userId" is not null and new."actorName" is null then
    select tu."fullName", tu.email into new."actorName", new."actorEmail"
    from tenant_users tu
    where tu.id = new."userId";
  end if;
  return new;
end;
$$;

drop trigger if exists audit_logs_stamp_actor on "audit_logs";
create trigger audit_logs_stamp_actor
  before insert on "audit_logs"
  for each row execute function audit_logs_stamp_actor();

update "audit_logs" a
set "actorName" = tu."fullName", "actorEmail" = tu.email
from tenant_users tu
where tu.id = a."userId"
  and a."actorName" is null;

-- 3. Who-did-it foreign keys refuse a delete instead of erasing -------------

do $$
declare
  target record;
  existing record;
begin
  for target in
    select * from (values
      ('audit_logs',         'userId',          'audit_logs_userId_fkey'),
      ('approval_decisions', 'deciderId',       'approval_decisions_deciderId_fkey'),
      ('approval_history',   'userId',          'approval_history_userId_fkey'),
      ('approval_requests',  'requestedById',   'approval_requests_requestedById_fkey'),
      ('ecos',               'createdById',     'ecos_createdById_fkey'),
      ('ecos',               'implementedById', 'ecos_implementedById_fkey'),
      ('releases',           'releasedById',    'releases_releasedById_fkey'),
      ('file_versions',      'uploadedById',    'file_versions_uploadedById_fkey')
    ) as t(tbl, col, name)
  loop
    for existing in
      select c.conname
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f'
        and c.conrelid = format('public.%I', target.tbl)::regclass
        and c.confrelid = 'public.tenant_users'::regclass
        and a.attname = target.col
    loop
      execute format('alter table public.%I drop constraint %I', target.tbl, existing.conname);
    end loop;

    execute format(
      'alter table public.%I add constraint %I foreign key (%I) references public.tenant_users(id) on delete no action',
      target.tbl, target.name, target.col
    );
  end loop;
end $$;
