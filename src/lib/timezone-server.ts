import { cache } from "react";
import { cookies, headers } from "next/headers";
import { getApiTenantUser } from "@/lib/auth";
import { createScopedDb } from "@/lib/tenant-db";
import { log } from "@/lib/log";
import { readPreferences } from "@/lib/user-preferences";
import {
  TIMEZONE_COOKIE,
  isTimeZone,
  resolveTimeZone,
  todayIn,
  type TimeZoneSource,
} from "@/lib/timezone";

/**
 * The two clocks, on the server (docs/plans/timezones.md).
 *
 * Both sit on the cached session resolver, which server components and
 * wrapped routes share, and are `cache()`-wrapped themselves: asked for ten
 * times in one request, each is worked out once.
 */

/**
 * The workspace's zone: `tenants.settings.timezone`, else the zone project
 * reporting was given before there was a workspace one, else none.
 *
 * The fallback read keeps reporting on its schedule whether or not the
 * migration that copies the old zone across has been pasted yet.
 */
export const workspaceTimeZone = cache(async (): Promise<string | null> => {
  const tenantUser = await getApiTenantUser();
  if (!tenantUser) return null;
  const settings = (tenantUser.tenant?.settings ?? {}) as Record<string, unknown>;
  if (isTimeZone(settings.timezone)) return settings.timezone;

  const { data, error } = await createScopedDb(tenantUser.tenantId)
    .from("project_settings")
    .select("timezone")
    .maybeSingle();
  // Every dashboard page asks for this, so a failed fallback read must not
  // take the page down: the reader's own zone stands in for the moment.
  if (error) {
    log.error("Could not read project reporting's timezone", error, {
      tenantId: tenantUser.tenantId,
    });
    return null;
  }
  const legacy = (data as { timezone?: unknown } | null)?.timezone;
  return isTimeZone(legacy) ? legacy : null;
});

/** The reader's zone: their own choice, then this browser's, then the workspace's, then UTC. */
export const readerTimeZone = cache(async (): Promise<{ zone: string; source: TimeZoneSource }> => {
  const [tenantUser, jar, workspace] = await Promise.all([
    getApiTenantUser(),
    cookies(),
    workspaceTimeZone(),
  ]);
  return resolveTimeZone({
    preference: tenantUser ? readPreferences(tenantUser.preferences).timezone : null,
    cookie: jar.get(TIMEZONE_COOKIE)?.value,
    workspace,
  });
});

/**
 * "Today" for deciding whether a shared record's date is today, late or soon:
 * the workspace's, so everyone and every email agree (rule 3). A workspace
 * with no zone has no schedule to disagree with, so the reader's stands in.
 */
export async function workspaceToday(now: Date = new Date()): Promise<string> {
  const zone = (await workspaceTimeZone()) ?? (await readerTimeZone()).zone;
  return todayIn(zone, now);
}

/** "Today" on the reader's own clock: file names, their own date filters. */
export async function readerToday(now: Date = new Date()): Promise<string> {
  return todayIn((await readerTimeZone()).zone, now);
}

/**
 * The locale dates are formatted in: the first tag of `Accept-Language` this
 * runtime supports, else en-US. The server and the browser both format with
 * this one string, so they agree on 12/17 or 17/12.
 */
/** "en", "en-US", "zh-Hant-TW": letters, then subtags of letters and digits. */
const LOCALE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/**
 * Whether this runtime formats in a locale. The pattern above lets through
 * tags that are shaped right but still invalid ("en-US-US"), and the header
 * is the client's to write, so a throw here would fail every dashboard page.
 */
function isSupportedLocale(tag: string): boolean {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([tag]).length > 0;
  } catch {
    return false;
  }
}

export const requestLocale = cache(async (): Promise<string> => {
  const header = (await headers()).get("accept-language") ?? "";
  for (const part of header.split(",")) {
    const tag = part.split(";")[0]?.trim() ?? "";
    // A well-formed tag only: `supportedLocalesOf` throws on a malformed one.
    if (!LOCALE_TAG.test(tag)) continue;
    if (isSupportedLocale(tag)) return tag;
  }
  return "en-US";
});
