import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { z, uuid } from "@/lib/validation";
import { listShareLinks, shareLinkBase } from "@/lib/share-links";
import type { ShareTokenRow } from "@/lib/share-tokens";

/**
 * GET /api/share-tokens/all
 *
 * Every share link in the workspace, newest first, a page at a time.
 *
 * A link could only be found from the record it points at: there was no way
 * to answer "what have we got out there", or to find the link a supplier was
 * sent when nobody remembers which drawing it was for.
 *
 * Takes "Manage settings", not "Create share links". Each row carries the
 * public URL, and this list crosses every folder: someone who may share what
 * they can see must not be handed links to what they cannot.
 *
 *   ?state=active   links that still work (the default)
 *   ?state=ended    expired or revoked
 *   ?before=<iso>   the page after the one that ended at this `createdAt`
 *   ?vendorId=<id>  only the links sent to this supplier
 */

const PAGE = 50;

const QuerySchema = z.object({
  state: z.enum(["active", "ended"]).optional().default("active"),
  before: z.string().datetime({ offset: true }).optional(),
  /** Only the links sent to this supplier. */
  vendorId: uuid.optional(),
});

export const GET = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, query: QuerySchema },
  async ({ db, query, request }) => {
    const now = new Date().toISOString();
    let read = db.from("share_tokens").select("*");
    read =
      query.state === "active"
        ? read.is("revokedAt", null).or(`expiresAt.is.null,expiresAt.gt.${now}`)
        : read.or(`revokedAt.not.is.null,expiresAt.lte.${now}`);
    if (query.vendorId) read = read.eq("vendorId", query.vendorId);
    if (query.before) read = read.lt("createdAt", query.before);

    // One more than a page, to know whether there is another.
    const { data, error } = await read
      .order("createdAt", { ascending: false })
      .order("id")
      .limit(PAGE + 1);
    if (error) throw error;

    const rows = (data ?? []) as unknown as ShareTokenRow[];
    const page = rows.slice(0, PAGE);
    return {
      links: await listShareLinks(db, page, {
        base: shareLinkBase(request),
        withResources: true,
        withAttention: query.state === "active",
      }),
      nextBefore: rows.length > PAGE ? page[page.length - 1].createdAt : null,
    };
  }
);
