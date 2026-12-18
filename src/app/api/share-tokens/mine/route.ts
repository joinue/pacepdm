import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { z, uuid } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";
import { listShareLinks, shareLinkBase } from "@/lib/share-links";
import type { ShareTokenRow } from "@/lib/share-tokens";

/**
 * GET /api/share-tokens/mine
 *
 * The share links the caller made, for the Shared page. Takes "Create share
 * links", not "Manage settings": each was made from something the caller
 * could see, so listing them hands over nothing new. The whole workspace's
 * links stay behind "Manage settings" (`/api/share-tokens/all`).
 *
 *   ?state=active   links that still work (the default), all of them, each
 *                   with why it needs a look (lib/share-link-attention.ts)
 *   ?state=ended    expired or revoked, a page at a time
 *   ?before=<iso>   the page after the one that ended at this `createdAt`
 *   ?vendorId=<id>  only the links sent to this supplier
 *
 * Active links come whole rather than in pages so that "needs attention" can
 * be counted and filtered: a person's working links are tens, not thousands.
 */

const PAGE = 50;

const QuerySchema = z.object({
  state: z.enum(["active", "ended"]).optional().default("active"),
  before: z.string().datetime({ offset: true }).optional(),
  /** Only the links sent to this supplier. */
  vendorId: uuid.optional(),
});

export const GET = withTenant(
  { permission: PERMISSIONS.SHARE_CREATE, query: QuerySchema },
  async ({ db, tenantUser, query, request }) => {
    const now = new Date().toISOString();
    const base = shareLinkBase(request);

    if (query.state === "active") {
      const rows = (await selectAll((from, to) => {
        let read = db
          .from("share_tokens")
          .select("*")
          .eq("createdById", tenantUser.id)
          .is("revokedAt", null)
          .or(`expiresAt.is.null,expiresAt.gt.${now}`);
        if (query.vendorId) read = read.eq("vendorId", query.vendorId);
        return read.order("createdAt", { ascending: false }).order("id").range(from, to);
      })) as unknown as ShareTokenRow[];
      const links = await listShareLinks(db, rows, {
        base,
        withResources: true,
        withAttention: true,
      });
      return {
        links,
        nextBefore: null,
        attentionCount: links.filter((l) => (l.attention?.length ?? 0) > 0).length,
      };
    }

    let read = db
      .from("share_tokens")
      .select("*")
      .eq("createdById", tenantUser.id)
      .or(`revokedAt.not.is.null,expiresAt.lte.${now}`);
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
      links: await listShareLinks(db, page, { base, withResources: true }),
      nextBefore: rows.length > PAGE ? page[page.length - 1].createdAt : null,
    };
  }
);
