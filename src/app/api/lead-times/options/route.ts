import { withTenant, badRequest } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z } from "@/lib/validation";
import {
  LEAD_TIME_OPTIONS_KEY,
  LEAD_TIME_OPTIONS_MAX,
  LEAD_TIME_OPTION_MAX_LENGTH,
  leadTimeOptionsFrom,
  normalizeLeadTimeOptions,
} from "@/lib/lead-times";

/**
 * The workspace's own lead-time options: what the dropdowns on the Lead Times
 * page offer, in order.
 *
 * Set by whoever states lead times (LEAD_TIME_EDIT), not only an admin: the
 * people who quote in "2-3 weeks" or "10 business days" are the ones who know
 * which. `null` puts the default list back.
 *
 * Taking an option off the list leaves the rows that hold it alone. The value
 * is free text, so it still reads correctly and stays selected; it just is not
 * offered for a new choice.
 */

const BodySchema = z.object({
  options: z.array(z.string()).nullable(),
});

export const PUT = withTenant(
  { permission: PERMISSIONS.LEAD_TIME_EDIT, body: BodySchema },
  async ({ db, tenantUser, body }) => {
    const { data: tenant, error: readError } = await db
      .from("tenants")
      .select("settings")
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    const settings = { ...((tenant?.settings as Record<string, unknown> | null) ?? {}) };
    const before = leadTimeOptionsFrom(settings);

    if (body.options === null) {
      delete settings[LEAD_TIME_OPTIONS_KEY];
    } else {
      const options = normalizeLeadTimeOptions(body.options);
      if (options.length === 0) throw badRequest("Keep at least one lead-time option.");
      if (options.length > LEAD_TIME_OPTIONS_MAX) {
        throw badRequest(`Keep the list to ${LEAD_TIME_OPTIONS_MAX} options or fewer.`);
      }
      const tooLong = options.find((o) => o.length > LEAD_TIME_OPTION_MAX_LENGTH);
      if (tooLong) {
        throw badRequest(
          `"${tooLong}" is too long for a lead time — keep each to ${LEAD_TIME_OPTION_MAX_LENGTH} characters.`
        );
      }
      settings[LEAD_TIME_OPTIONS_KEY] = options;
    }

    const { error } = await db
      .from("tenants")
      .update({ settings, updatedAt: new Date().toISOString() });
    if (error) throw new Error(error.message);

    const after = leadTimeOptionsFrom(settings);
    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "leadtime.options.update",
      entityType: "tenant",
      entityId: tenantUser.tenantId,
      details: { from: before, to: after, reset: body.options === null },
    });

    return { options: after };
  }
);
