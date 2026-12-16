/**
 * A workspace's logo: where it is stored and what address the browser asks
 * for it at. It works the way a profile picture does (`avatars.ts`), for the
 * same reasons: one private object, re-encoded on the way in, served by the
 * app at an address that changes only when the logo does.
 *
 * The logo is one object in the "vault" bucket, named on the `tenants` row as
 * `logoKey`:
 *
 *   {tenantId}/logo/logo-{timestamp}.webp
 *
 * The browser asks `GET /api/workspace-logo/logo-{timestamp}`, and the route
 * puts the caller's own tenant in front of that name. No `.webp` on the
 * address, for the reason given in `avatars.ts`.
 *
 * Nothing here touches the server, so client components import it too.
 *
 * See docs/decisions/user-avatars.md.
 */

/** The bucket the logo lives in: the one pictures, files and thumbnails use. */
export const WORKSPACE_LOGO_BUCKET = "vault";

/** The largest upload accepted. What is stored is a small re-encoded square. */
export const WORKSPACE_LOGO_MAX_BYTES = 10 * 1024 * 1024;

/** The `accept` list for the file input. The server checks the same types. */
export const WORKSPACE_LOGO_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

/** Side of the stored square, in pixels. */
export const WORKSPACE_LOGO_PIXELS = 256;

/** Where an admin sets (POST) or clears (DELETE) the workspace's logo. */
export const WORKSPACE_LOGO_SETTINGS_URL = "/api/settings/logo";

const SERVE_URL = "/api/workspace-logo";
const NAME = /^logo-\d+$/;
const EXTENSION = ".webp";

export function isWorkspaceLogoName(name: string): boolean {
  return NAME.test(name);
}

/** The key a new upload is stored under. */
export function workspaceLogoKeyFor(tenantId: string, now = Date.now()): string {
  return `${tenantId}/logo/logo-${now}${EXTENSION}`;
}

/** The key behind a name from the URL, inside the caller's own tenant. */
export function workspaceLogoKeyInTenant(tenantId: string, name: string): string {
  return `${tenantId}/logo/${name}${EXTENSION}`;
}

/**
 * The address the browser loads the logo from, or null when there is none.
 * A key this module did not build gives null too.
 */
export function workspaceLogoUrlFor(key: unknown): string | null {
  if (typeof key !== "string" || !key.endsWith(EXTENSION)) return null;
  const name = key.slice(key.lastIndexOf("/") + 1, -EXTENSION.length);
  return isWorkspaceLogoName(name) ? `${SERVE_URL}/${name}` : null;
}
