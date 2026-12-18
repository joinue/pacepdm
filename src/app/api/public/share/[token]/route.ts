import { NextResponse } from "next/server";
import { withPublicRoute } from "@/lib/api-route";
import { resolveToken, logShareAccess, type ShareResourceType } from "@/lib/share-tokens";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { workspaceLogoUrlFor } from "@/lib/workspace-logo";

// Shape returned to the public viewer page. Deliberately minimal — enough
// to render the header, decide between "password gate" and "content",
// and show the resource's display name. No internal IDs, no tenant
// details beyond the display name for the "shared by" line.
interface ResolvedMetadata {
  status: "ok" | "revoked" | "expired" | "not_found";
  resourceType?: ShareResourceType;
  resourceName?: string;
  requiresPassword?: boolean;
  allowDownload?: boolean;
  expiresAt?: string | null;
  sharedByTenantName?: string | null;
  /** Where the header loads the workspace's logo, or null when it has none. */
  sharedByTenantLogoUrl?: string | null;
}

const NO_INDEX = { "X-Robots-Tag": "noindex, nofollow" };

export const GET = withPublicRoute({}, async ({ request, params, db }) => {
  const limited = enforceRateLimit(request, "share-resolve");
  if (limited) return limited;

  const { token } = await params;
  const result = await resolveToken(token);
  if (!result.ok) {
    // Log meaningful failures (revoked / expired) — these have a real
    // tokenId. `not_found` is intentionally NOT logged: we'd have no
    // tokenId to scope to, and a token-guesser could otherwise flood
    // the table. The rate limiter is the right defense for that case.
    if (result.reason !== "not_found") {
      // We don't have the row here, but resolveToken's failure branches
      // for revoked/expired imply the row exists; refetch lightly to
      // capture the tenant + token id for the audit row.
      const { data: row } = await db
        .from("share_tokens")
        .select("id, tenantId, resourceType, resourceId")
        .eq("token", token)
        .single();
      if (row) {
        logShareAccess({
          tenantId: row.tenantId as string,
          tokenId: row.id as string,
          resourceType: row.resourceType as ShareResourceType,
          resourceId: row.resourceId as string,
          action: "resolve",
          success: false,
          failureReason: result.reason,
          ipAddress: getClientIp(request),
          userAgent: request.headers.get("user-agent"),
        });
      }
    }
    const payload: ResolvedMetadata = { status: result.reason };
    // 200 with a status field rather than 404 — we want the viewer
    // page to render a friendly error, not rely on HTTP status code
    // handling in the fetch layer.
    return NextResponse.json(payload, { headers: NO_INDEX });
  }

  const row = result.token;
  logShareAccess({
    tenantId: row.tenantId,
    tokenId: row.id,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    action: "resolve",
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  // Look up a display name for the resource (the only internal data
  // we leak to the public page header). Also fetch the tenant name
  // for the "shared by Acme Inc" footer line.
  let resourceName: string | null = null;
  if (row.resourceType === "file") {
    const { data } = await db
      .from("files")
      .select("name")
      .eq("id", row.resourceId)
      .eq("tenantId", row.tenantId)
      .is("deletedAt", null)
      .single();
    resourceName = (data?.name as string | undefined) ?? null;
  } else if (row.resourceType === "bom") {
    const { data } = await db
      .from("boms")
      .select("name")
      .eq("id", row.resourceId)
      .eq("tenantId", row.tenantId)
      .is("deletedAt", null)
      .single();
    resourceName = (data?.name as string | undefined) ?? null;
  } else if (row.resourceType === "part") {
    // Part number and revision, not the descriptive name — that pair is
    // what the recipient quoted in the email that asked for the link.
    const { data } = await db
      .from("parts")
      .select("partNumber, revision")
      .eq("id", row.resourceId)
      .eq("tenantId", row.tenantId)
      .is("deletedAt", null)
      .single();
    resourceName = data ? `${data.partNumber} rev ${data.revision}` : null;
  } else if (row.resourceType === "package") {
    const { data } = await db
      .from("share_packages")
      .select("name")
      .eq("id", row.resourceId)
      .eq("tenantId", row.tenantId)
      .is("deletedAt", null)
      .single();
    resourceName = (data?.name as string | undefined) ?? null;
  } else {
    // release
    const { data } = await db
      .from("releases")
      .select("name")
      .eq("id", row.resourceId)
      .eq("tenantId", row.tenantId)
      .single();
    resourceName = (data?.name as string | undefined) ?? null;
  }
  if (!resourceName) {
    const payload: ResolvedMetadata = { status: "not_found" };
    return NextResponse.json(payload, { headers: NO_INDEX });
  }

  const { data: tenant } = await db
    .from("tenants")
    .select("name, logoKey")
    .eq("id", row.tenantId)
    .single();
  // The logo is served through the token, not /api/workspace-logo, which
  // needs a member's session. `?v=` is the logo's name, so a new one shows.
  const logoUrl = workspaceLogoUrlFor(tenant?.logoKey);
  const sharedByTenantLogoUrl = logoUrl
    ? `/api/public/share/${encodeURIComponent(token)}/logo?v=${logoUrl.slice(logoUrl.lastIndexOf("/") + 1)}`
    : null;

  const payload: ResolvedMetadata = {
    status: "ok",
    resourceType: row.resourceType,
    resourceName,
    requiresPassword: !!row.passwordHash,
    allowDownload: row.allowDownload,
    expiresAt: row.expiresAt,
    sharedByTenantName: (tenant?.name as string | undefined) ?? null,
    sharedByTenantLogoUrl,
  };
  return NextResponse.json(payload, { headers: NO_INDEX });
});
