import { withTenant } from "@/lib/api-route";
import { avatarUrlFor } from "@/lib/avatars";
import { selectAll } from "@/lib/paged-query";

/**
 * Everyone in the caller's workspace who has a profile picture, as
 * `{ avatars: { [tenantUserId]: url } }`.
 *
 * One small list for the whole app, rather than a picture column added to
 * every query that happens to name a person: the header, the notification
 * list, the change log and the project board each load people their own way,
 * and all of them already know the person's id. `AvatarProvider` fetches this
 * once and `UserAvatar` looks the id up.
 *
 * People who have left are included. Their name still stands on what they
 * wrote, and so does their face.
 *
 * The storage key stays on the server; what goes out is the address of
 * `GET /api/avatars/[name]`.
 */
export const GET = withTenant({}, async ({ db }) => {
  const rows = await selectAll<{ id: string; avatarKey: string | null }>((from, to) =>
    db
      .from("tenant_users")
      .select("id, avatarKey")
      .not("avatarKey", "is", null)
      .order("id")
      .range(from, to)
  );

  const avatars: Record<string, string> = {};
  for (const row of rows) {
    const url = avatarUrlFor(row.avatarKey);
    if (url) avatars[row.id] = url;
  }
  return { avatars };
});
