-- migration-073-notification-counts.sql
--
-- What this closes
-- ----------------
-- The unread badges count in the database, not in the route.
--
-- GET /api/notifications/counts and /api/notifications/counts-by-ref fetched
-- every unread notification row for the caller and counted them in
-- JavaScript. PostgREST returns at most 1,000 rows per response and says
-- nothing when it stops (max_rows, measured on the live project 2026-12-16),
-- so a user with more than 1,000 unread notifications saw badges that stopped
-- at 1,000 and a category split computed from whichever 1,000 came back. It
-- also shipped every row's `type` and `link` to count them. AGENTS.md: "If
-- the UI renders a count, the endpoint returns a count."
--
-- PostgREST's own aggregates (`select=type,count()`) are disabled on this
-- project (PGRST123), and should stay disabled: the anon key is public, and
-- they would let anyone run GROUP BY over the API. These two functions are the
-- narrow version, callable only by the service role.
--
--   notification_unread_counts(tenant, user)
--     One row per (type, section): `section` is the link's first path segment
--     ("/boms/abc" and "/boms?x=1" are both "/boms"), or NULL for a link that
--     is missing or does not start with "/". The route maps a section to its
--     sidebar category with the same `categoryOfLink` it always used, so the
--     prefix table stays in one place (src/lib/notification-types.ts).
--
--   notification_unread_counts_by_ref(tenant, user, link_prefix)
--     One row per refId with unread notifications, optionally only those
--     whose link starts with `link_prefix`. starts_with, not LIKE: the old
--     route's LIKE read `_` and `%` in a prefix as wildcards.
--
-- Both filter on tenant as well as user. A tenant_users id is already unique
-- across tenants; the tenant filter is the same defence in depth the scoped
-- client applies everywhere else.
--
-- No new indexes: "notifications_userId_isRead_idx" (migration 003) serves
-- the first, and "notifications_tenant_user_ref_idx" (migration 013) the
-- second.
--
-- Grants
-- ------
-- Revoked from PUBLIC, anon and authenticated; granted to service_role only.
-- The routes call them through the server's service-role client.
--
-- Verified
-- --------
-- Column names and types checked against migrations 003, 013 and 061 (all
-- TEXT; "isRead" BOOLEAN). Executed twice against PGlite (Postgres 17) on a
-- table shaped like live, checking the grouping, the section rule, the prefix
-- filter, tenant and user isolation, read rows excluded, and that a re-paste
-- succeeds. Re-runnable: CREATE OR REPLACE and idempotent REVOKE/GRANT.
-- Until it is pasted, both routes fall back to reading the rows (paged) and
-- log a warning naming this migration.
--
-- Live (2026-12-16): both functions are exposed with these signatures
-- (`npm run probe:schema`). For each of the 12 users with unread
-- notifications, both totals equal a direct count of their unread rows, and
-- the anon key is refused with 42501.

CREATE OR REPLACE FUNCTION notification_unread_counts(p_tenant_id TEXT, p_user_id TEXT)
RETURNS TABLE ("type" TEXT, "section" TEXT, "count" BIGINT)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT
    n."type",
    CASE
      WHEN n."link" LIKE '/%'
        THEN '/' || split_part(split_part(n."link", '?', 1), '/', 2)
    END AS "section",
    count(*) AS "count"
  FROM notifications n
  WHERE n."tenantId" = p_tenant_id
    AND n."userId" = p_user_id
    AND n."isRead" = false
  GROUP BY 1, 2
$$;

CREATE OR REPLACE FUNCTION notification_unread_counts_by_ref(
  p_tenant_id TEXT,
  p_user_id TEXT,
  p_link_prefix TEXT DEFAULT NULL
)
RETURNS TABLE ("refId" TEXT, "count" BIGINT)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT n."refId", count(*) AS "count"
  FROM notifications n
  WHERE n."tenantId" = p_tenant_id
    AND n."userId" = p_user_id
    AND n."isRead" = false
    AND n."refId" IS NOT NULL
    AND (p_link_prefix IS NULL OR starts_with(n."link", p_link_prefix))
  GROUP BY n."refId"
$$;

REVOKE ALL ON FUNCTION notification_unread_counts(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION notification_unread_counts(TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION notification_unread_counts_by_ref(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION notification_unread_counts_by_ref(TEXT, TEXT, TEXT) TO service_role;
