/**
 * The top-level sections of the signed-in app: the first path segment of every
 * page under `src/app/(dashboard)/`, plus onboarding.
 *
 * The proxy needs this because it runs before routing. A signed-out visitor to
 * `/vault/...` must be sent to sign in, but a signed-out visitor to a path the
 * app does not have should see the 404 page, not a sign-in form that, once
 * filled in, leads to a 404 anyway. The proxy cannot ask Next whether a route
 * exists, so it asks this list. `app-routes.test.ts` fails when a section is
 * added or removed on disk without updating it.
 */
export const APP_SECTIONS: readonly string[] = [
  "admin",
  "approvals",
  "audit-log",
  "boms",
  "ecos",
  "issues",
  "lead-times",
  "notifications",
  "onboarding",
  "parts",
  "projects",
  "releases",
  "search",
  "settings",
  // The share links you have sent. Not `share`, the public link viewer.
  "shared",
  "updates",
  "vault",
  "vendors",
];

const SECTIONS = new Set(APP_SECTIONS);

/** Whether `pathname` is the dashboard home or inside a signed-in section. */
export function isAppPath(pathname: string): boolean {
  if (pathname === "/") return true;
  const first = pathname.split("/")[1] ?? "";
  return SECTIONS.has(first);
}
