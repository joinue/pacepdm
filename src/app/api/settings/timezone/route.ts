import { withTenant, badRequest } from "@/lib/api-route";
import { isTimeZone } from "@/lib/timezone";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { settingsChanges } from "@/lib/settings-changes";
import { z } from "@/lib/validation";

/**
 * The workspace's timezone alone, for pages other than Admin → Settings that
 * show it (project reporting). `PUT /api/settings` replaces the whole
 * settings object, so a page that holds only the zone cannot use it.
 *
 * Same permission and same check as that route: a zone `Intl` knows
 * (docs/plans/timezones.md). A workspace always keeps a zone once it has one,
 * so an empty value is refused rather than clearing it.
 */

const Schema = z.object({ timezone: z.string().trim().max(64) });

export const PUT = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, body: Schema },
  async ({ db, tenantUser, body }) => {
    const zone = body.timezone;
    if (!isTimeZone(zone)) {
      throw badRequest("Check the timezone", {
        timezone:
          zone === ""
            ? "Choose a timezone."
            : `"${zone}" is not a timezone. Use a name like America/Phoenix.`,
      });
    }

    const { data: current, error: readError } = await db
      .from("tenants")
      .select("name, settings")
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    const name = (current?.name as string | undefined) ?? "";
    const stored = (current?.settings as Record<string, unknown> | null) ?? {};
    if (stored.timezone === zone) return { timezone: zone };

    const settings = { ...stored, timezone: zone };
    const { error } = await db
      .from("tenants")
      .update({ settings, updatedAt: new Date().toISOString() });
    if (error) throw new Error(error.message);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "settings.update",
      entityType: "tenant",
      entityId: tenantUser.tenantId,
      details: {
        name,
        changes: settingsChanges({ name, settings: stored }, { name, settings }),
      },
    });

    return { timezone: zone };
  }
);
