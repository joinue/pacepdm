import type { SupabaseClient } from "@supabase/supabase-js";
import { selectAll } from "@/lib/paged-query";
import { log } from "@/lib/log";
import type { FeedbackKind, FeedbackStatus } from "@/lib/platform-feedback";

/**
 * The platform admin portal's reads. Cross-tenant by design: every caller is
 * behind the portal's layout gate (lib/platform-admin.ts), and is handed the
 * service client for that reason.
 */

export interface PlatformUser {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
  createdAt: string;
  workspace: string | null;
  role: string | null;
  /** From Supabase Auth; null when they never signed in or it could not be read. */
  lastSignInAt: string | null;
}

interface UserRow {
  id: string;
  authUserId: string;
  fullName: string;
  email: string;
  isActive: boolean;
  createdAt: string;
  tenant: { name: string } | null;
  role: { name: string } | null;
}

/** Everyone in every workspace, newest first, with when each last signed in. */
export async function listPlatformUsers(db: SupabaseClient): Promise<PlatformUser[]> {
  const [rows, lastSignIn] = await Promise.all([
    selectAll<UserRow>((from, to) =>
      db
        .from("tenant_users")
        .select(
          `id, authUserId, fullName, email, isActive, createdAt,
           tenant:tenants!tenant_users_tenantId_fkey(name),
           role:roles(name)`
        )
        .order("createdAt", { ascending: false })
        .order("id")
        .range(from, to)
        .overrideTypes<UserRow[], { merge: false }>()
    ),
    lastSignIns(db),
  ]);
  return rows.map((row) => ({
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    isActive: row.isActive,
    createdAt: row.createdAt,
    workspace: row.tenant?.name ?? null,
    role: row.role?.name ?? null,
    lastSignInAt: lastSignIn.get(row.authUserId) ?? null,
  }));
}

/** How many of `users` signed in within the last `days` days. */
export function countSignedInWithin(users: PlatformUser[], days: number): number {
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  return users.filter((u) => u.lastSignInAt && new Date(u.lastSignInAt).getTime() >= since).length;
}

/**
 * Auth user id → last sign-in. A column of the table, not the table: if Auth
 * cannot be read the page still lists everyone, with that column blank.
 */
async function lastSignIns(db: SupabaseClient): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const perPage = 1000;
  try {
    for (let page = 1; ; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage });
      if (error) throw error;
      for (const user of data.users) {
        if (user.last_sign_in_at) out.set(user.id, user.last_sign_in_at);
      }
      if (data.users.length < perPage) break;
    }
  } catch (err) {
    log.error("Platform admin: could not read last sign-ins", err);
  }
  return out;
}

/** A count that must not fail the page: a table not yet migrated reads as 0. */
async function count(
  query: PromiseLike<{ count: number | null; error: unknown }>,
  what: string
): Promise<number> {
  const { count: n, error } = await query;
  if (error) {
    log.error(`Platform admin: could not count ${what}`, error);
    return 0;
  }
  return n ?? 0;
}

export async function platformCounts(db: SupabaseClient) {
  const [workspaces, openBugs, openFeatures] = await Promise.all([
    count(db.from("tenants").select("id", { count: "exact", head: true }), "workspaces"),
    count(
      db
        .from("platform_feedback")
        .select("id", { count: "exact", head: true })
        .eq("kind", "bug")
        .eq("status", "open"),
      "open bugs"
    ),
    count(
      db
        .from("platform_feedback")
        .select("id", { count: "exact", head: true })
        .eq("kind", "feature")
        .eq("status", "open"),
      "open feature requests"
    ),
  ]);
  return { workspaces, openBugs, openFeatures };
}

export interface FeedbackItem {
  id: string;
  kind: FeedbackKind;
  title: string;
  body: string;
  pageUrl: string | null;
  status: FeedbackStatus;
  reporterName: string | null;
  reporterEmail: string | null;
  createdAt: string;
  workspace: string | null;
  /** Signed links to the screenshots, in the order they were sent. */
  screenshots: { id: string; src: string }[];
}

type FeedbackRow = Omit<FeedbackItem, "workspace" | "screenshots"> & {
  tenant: { name: string } | null;
  /** Absent until migration 089 is pasted. */
  screenshotKeys?: string[] | null;
};

/** Where feedback screenshots are stored (the issue attachments' bucket). */
export const FEEDBACK_SCREENSHOT_BUCKET = "vault";
/** Long enough to read a page of reports; a reload signs them again. */
const SCREENSHOT_LINK_SECONDS = 60 * 60;

/** Every report of one kind, newest first. */
export async function listFeedback(
  db: SupabaseClient,
  kind: FeedbackKind
): Promise<FeedbackItem[]> {
  const rows = await selectAll<FeedbackRow>((from, to) =>
    db
      .from("platform_feedback")
      // `*`, not a column list, so the page still reads before migration 089
      // adds `screenshotKeys`.
      .select("*, tenant:tenants(name)")
      .eq("kind", kind)
      .order("createdAt", { ascending: false })
      .order("id")
      .range(from, to)
      .overrideTypes<FeedbackRow[], { merge: false }>()
  );
  const keys = rows.flatMap((row) => row.screenshotKeys ?? []);
  const links = await signScreenshots(db, keys);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    pageUrl: row.pageUrl,
    status: row.status,
    reporterName: row.reporterName,
    reporterEmail: row.reporterEmail,
    createdAt: row.createdAt,
    workspace: row.tenant?.name ?? null,
    screenshots: (row.screenshotKeys ?? [])
      .filter((key) => links.has(key))
      .map((key) => ({ id: key, src: links.get(key)! })),
  }));
}

/**
 * Storage key → signed link. A picture that cannot be signed is left out
 * rather than failing the page: the report's words are the report.
 */
async function signScreenshots(db: SupabaseClient, keys: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < keys.length; i += 100) {
    const batch = keys.slice(i, i + 100);
    const { data, error } = await db.storage
      .from(FEEDBACK_SCREENSHOT_BUCKET)
      .createSignedUrls(batch, SCREENSHOT_LINK_SECONDS);
    if (error) {
      log.error("Platform admin: could not sign feedback screenshots", error);
      continue;
    }
    for (const entry of data ?? []) {
      if (entry.path && entry.signedUrl) out.set(entry.path, entry.signedUrl);
    }
  }
  return out;
}
