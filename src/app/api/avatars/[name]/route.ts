import { withTenant, notFound } from "@/lib/api-route";
import { AVATAR_BUCKET, avatarKeyInTenant, isAvatarName } from "@/lib/avatars";
import { z } from "@/lib/validation";

/**
 * One profile picture, to a signed-in member of the workspace it belongs to.
 *
 * The picture's name comes from the URL; the tenant never does. The key is
 * built from the caller's own tenant, so a name copied from another workspace
 * is looked for in this one and not found. The name's shape is checked first,
 * so nothing with a slash or a dot in it reaches storage.
 *
 * Why a route and not a signed storage URL: a signed URL is a different
 * string every time it is issued, so a list refreshed by realtime would
 * download every face again. This address is stable for as long as the
 * picture is, and a new upload gets a new name, so the browser is told to
 * keep the response for a year and never ask again. See
 * docs/decisions/user-avatars.md.
 */

const ParamsSchema = z.object({
  name: z.string().refine(isAvatarName, "Not a profile picture"),
});

export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const { data, error } = await db.storage
    .from(AVATAR_BUCKET)
    .download(avatarKeyInTenant(tenantUser.tenantId, params.name));
  if (error || !data) throw notFound("Profile picture not found");

  return new Response(data, {
    headers: {
      // Every stored picture is re-encoded to WebP on the way in.
      "Content-Type": "image/webp",
      // `private`: this is one workspace's data, never for a shared cache.
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
});
