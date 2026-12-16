import { withTenant } from "@/lib/api-route";
import { servePicture } from "@/lib/attachment-picture";
import { liveIssueAttachment } from "@/lib/issue-store";
import { z, uuid } from "@/lib/validation";

/**
 * A picture attached to an issue, at the size the page shows it (`thumb`) or
 * the size it is opened at (`full`).
 *
 * The serving, and why it is a route and not a signed URL, is in
 * `lib/attachment-picture.ts`, shared with Updates. This route's own rule is
 * which attachments can still be opened: one on an issue that has not been
 * withdrawn.
 */

const ParamsSchema = z.object({ attachmentId: uuid });
const QuerySchema = z.object({ size: z.enum(["thumb", "full"]).default("thumb") });

export const GET = withTenant(
  { params: ParamsSchema, query: QuerySchema },
  async ({ db, tenantUser, params, query }) => {
    const { file } = await liveIssueAttachment(db, params.attachmentId);
    return servePicture(db, file, query.size, {
      tenantId: tenantUser.tenantId,
      route: "GET /api/issues/attachments/[attachmentId]/preview",
    });
  }
);
