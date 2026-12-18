import { withPublicRoute, notFound } from "@/lib/api-route";
import { resolveToken } from "@/lib/share-tokens";
import { enforceRateLimit } from "@/lib/rate-limit";
import { WORKSPACE_LOGO_BUCKET, workspaceLogoUrlFor } from "@/lib/workspace-logo";

/**
 * GET /api/public/share/[token]/logo
 *
 * The logo of the workspace that sent a share link, for the viewer's header.
 *
 * `/api/workspace-logo` serves only the signed-in member's own workspace, so
 * the recipient of a link, who has no session, gets it here instead: the
 * token must resolve, and the logo is the token's own tenant's. It is shown
 * before a password is entered, as the workspace's name already is.
 *
 * The metadata route adds `?v=` with the logo's name, so a new logo gets a
 * new address; the cache is short anyway, so a revoked link stops serving it.
 */

const NO_INDEX = { "X-Robots-Tag": "noindex, nofollow" };

export const GET = withPublicRoute({}, async ({ request, params, db }) => {
  const limited = enforceRateLimit(request, "share-resolve");
  if (limited) return limited;

  const { token } = await params;
  const result = await resolveToken(token);
  if (!result.ok) throw notFound("Workspace logo not found");

  const { data: tenant } = await db
    .from("tenants")
    .select("logoKey")
    .eq("id", result.token.tenantId)
    .single();
  const key = tenant?.logoKey;
  // Only a key the logo module built, and only inside the token's tenant.
  if (
    typeof key !== "string" ||
    !workspaceLogoUrlFor(key) ||
    !key.startsWith(`${result.token.tenantId}/logo/`)
  ) {
    throw notFound("Workspace logo not found");
  }

  const { data, error } = await db.storage.from(WORKSPACE_LOGO_BUCKET).download(key);
  if (error || !data) throw notFound("Workspace logo not found");

  return new Response(data, {
    headers: {
      ...NO_INDEX,
      "Content-Type": "image/webp",
      "Cache-Control": "private, max-age=3600",
    },
  });
});
