/**
 * Whether a share link still works.
 *
 * The share dialog listed an expired link under "Active share links", because
 * it only left out revoked ones: a sender looking at the list could believe a
 * supplier still had access. One rule, for the dialog and the workspace's
 * list of links.
 *
 * No imports: safe in client components.
 */

export type ShareLinkStatus = "active" | "expired" | "revoked";

export function shareLinkStatus(
  link: { revokedAt: string | null; expiresAt: string | null },
  nowMs: number = Date.now()
): ShareLinkStatus {
  if (link.revokedAt) return "revoked";
  if (link.expiresAt && new Date(link.expiresAt).getTime() <= nowMs) return "expired";
  return "active";
}

export const SHARE_LINK_STATUS_LABELS: Record<ShareLinkStatus, string> = {
  active: "Active",
  expired: "Expired",
  revoked: "Revoked",
};

/** What a link points at, as a person reads it. */
export const SHARE_RESOURCE_LABELS: Record<
  "file" | "bom" | "release" | "part" | "package",
  string
> = {
  file: "File",
  bom: "BOM",
  release: "Release",
  part: "Part",
  package: "Package",
};
