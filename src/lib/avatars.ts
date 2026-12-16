/**
 * Profile pictures: where one is stored, what address the browser asks for it
 * at, and what stands in for a person who has none.
 *
 * A person's picture is one object in the "vault" bucket, named on their
 * `tenant_users` row as `avatarKey`:
 *
 *   {tenantId}/avatars/{tenantUserId}-{timestamp}.webp
 *
 * The browser never sees that key and never talks to storage. It asks
 * `GET /api/avatars/{tenantUserId}-{timestamp}`, and the route puts the
 * caller's own tenant in front of that name, so a member of one workspace
 * cannot name a picture in another. The timestamp makes every upload a new
 * address, which is what lets the response be cached for good.
 *
 * The address has no `.webp` on the end, on purpose. `src/proxy.ts` treats a
 * path that ends in an image extension as a static asset and skips the
 * session refresh for it; this is an authenticated API route and should be
 * handled like every other one.
 *
 * Nothing here touches the server, so client components import it too. The
 * image processing is in `avatar-image.ts`, which does.
 *
 * See docs/decisions/user-avatars.md.
 */

/** The bucket pictures live in: the one files and thumbnails already use. */
export const AVATAR_BUCKET = "vault";

/**
 * The largest upload accepted. Generous on purpose: a phone photo is often
 * 5 to 8 MB, and what is stored is a re-encoded square of a few kilobytes
 * whatever came in.
 */
export const AVATAR_MAX_BYTES = 10 * 1024 * 1024;

/** The `accept` list for the file input. The server checks the same types. */
export const AVATAR_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

/** Side of the stored square, in pixels. The largest avatar drawn is 64px, so this is sharp at 4x. */
export const AVATAR_PIXELS = 256;

/** Everyone in the workspace who has a picture, as `{ [tenantUserId]: url }`. */
export const AVATARS_URL = "/api/avatars";

/** Where the signed-in person sets (POST) or clears (DELETE) their own picture. */
export const PROFILE_AVATAR_URL = "/api/profile/avatar";

/**
 * A stored picture's name, as it appears in the address: the file name
 * without its extension. Letters, digits, `-` and `_` only: no slash and no
 * dot can pass, so a name from the URL can be put inside a tenant's folder
 * without it leading anywhere else.
 */
const AVATAR_NAME = /^[A-Za-z0-9_-]+-\d+$/;
const AVATAR_EXTENSION = ".webp";

export function isAvatarName(name: string): boolean {
  return AVATAR_NAME.test(name);
}

/** The key a new upload is stored under. */
export function avatarKeyFor(tenantId: string, tenantUserId: string, now = Date.now()): string {
  return `${tenantId}/avatars/${tenantUserId}-${now}${AVATAR_EXTENSION}`;
}

/** The key behind a name from the URL, inside the caller's own tenant. */
export function avatarKeyInTenant(tenantId: string, name: string): string {
  return `${tenantId}/avatars/${name}${AVATAR_EXTENSION}`;
}

/**
 * The address the browser loads a stored picture from, or null when there is
 * none. A key this module did not build gives null too: better initials than
 * a request for a path nobody meant to serve.
 */
export function avatarUrlFor(key: string | null | undefined): string | null {
  if (!key || !key.endsWith(AVATAR_EXTENSION)) return null;
  const name = key.slice(key.lastIndexOf("/") + 1, -AVATAR_EXTENSION.length);
  return isAvatarName(name) ? `${AVATARS_URL}/${name}` : null;
}

/** "Raul Gomez" → "RG", "Cristian" → "CR", nobody → "?". */
export function initials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
