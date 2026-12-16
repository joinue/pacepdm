import { withTenant } from "@/lib/api-route";
import { servePicture } from "@/lib/attachment-picture";
import { liveAttachment } from "@/lib/change-log-attachments";
import { z, uuid } from "@/lib/validation";

/**
 * An attached picture, at the size the feed shows it (`thumb`) or the size
 * it is opened at (`full`).
 *
 * What is served, and why it comes through a route and not a signed storage
 * URL, is in `lib/attachment-picture.ts`, which the issues route shares. What
 * is this route's own is which attachments can still be opened: one on a post
 * that is still in Updates.
 */

const ParamsSchema = z.object({ attachmentId: uuid });
const QuerySchema = z.object({ size: z.enum(["thumb", "full"]).default("thumb") });

export const GET = withTenant(
  { params: ParamsSchema, query: QuerySchema },
  async ({ db, tenantUser, params, query }) => {
    const file = await liveAttachment(db, params.attachmentId);
    return servePicture(db, file, query.size, {
      tenantId: tenantUser.tenantId,
      route: "GET /api/change-log/attachments/[attachmentId]/preview",
    });
  }
);
