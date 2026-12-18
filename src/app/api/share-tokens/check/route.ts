import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { z } from "@/lib/validation";
import { loadShareFindings } from "@/lib/share-check-server";

/**
 * GET /api/share-tokens/check
 *
 * What the sender should know before a link to this record is made: that it
 * would open on nothing, that a change order is about to change it, that the
 * PDF going out is older than its drawing (lib/share-check.ts).
 *
 * The share dialog shows these before "Create link", and `POST
 * /api/share-tokens` reads the same list and refuses a link whose warnings
 * were not acknowledged. Reads only; takes the permission minting takes,
 * because it answers questions about a record on the way to sharing it.
 */

const QuerySchema = z.object({
  resourceType: z.enum(["file", "bom", "release", "part", "package"]),
  resourceId: z.string().min(1),
  // `z.coerce.boolean()` treats the string "false" as true.
  includeWip: z
    .string()
    .optional()
    .transform((v) => v === "true"),
});

export const GET = withTenant(
  { permission: PERMISSIONS.SHARE_CREATE, query: QuerySchema },
  async ({ db, tenantUser, query }) => ({
    findings: await loadShareFindings(db, tenantUser, {
      resourceType: query.resourceType,
      resourceId: query.resourceId,
      includeWip: query.includeWip,
    }),
  })
);
