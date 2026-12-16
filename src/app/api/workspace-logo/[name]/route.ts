import { withTenant, notFound } from "@/lib/api-route";
import {
  WORKSPACE_LOGO_BUCKET,
  isWorkspaceLogoName,
  workspaceLogoKeyInTenant,
} from "@/lib/workspace-logo";
import { z } from "@/lib/validation";

/**
 * The workspace's logo, to a signed-in member of that workspace.
 *
 * The name comes from the URL; the tenant never does. The key is built from
 * the caller's own tenant, so a name copied from another workspace is looked
 * for in this one and not found. A new upload gets a new name, so the
 * response is cached for good. See docs/decisions/user-avatars.md.
 */

const ParamsSchema = z.object({
  name: z.string().refine(isWorkspaceLogoName, "Not a workspace logo"),
});

export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const { data, error } = await db.storage
    .from(WORKSPACE_LOGO_BUCKET)
    .download(workspaceLogoKeyInTenant(tenantUser.tenantId, params.name));
  if (error || !data) throw notFound("Workspace logo not found");

  return new Response(data, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
});
