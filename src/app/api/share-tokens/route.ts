import { NextResponse } from "next/server";
import { withTenant, notFound, badRequest } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z } from "@/lib/validation";
import {
  createShareToken,
  listShareTokensForResource,
  type ShareResourceType,
} from "@/lib/share-tokens";
import { loadFile } from "@/lib/folder-access-guards";
import { listShareLinks, shareLinkBase } from "@/lib/share-links";

/**
 * Share links. Converted to `withTenant` when part shares landed — the
 * domain was hand-rolling auth, the permission check and the tenant
 * filter, and adding a fourth resource type to that shape would have
 * meant writing the tenant filter by hand a fourth time.
 *
 * `part` is the type sourcing actually uses: it resolves to the part's
 * released files at view time, so a bookmarked link follows revisions
 * rather than going stale. See src/lib/part-package.ts.
 */

const RESOURCE_TYPES = ["file", "bom", "release", "part"] as const;

// The password field is optional and only ever travels over HTTPS; it is
// hashed server-side before the row is written.
const CreateSchema = z.object({
  resourceType: z.enum(RESOURCE_TYPES),
  resourceId: z.string().min(1),
  expiresAt: z
    .string()
    .datetime()
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  allowDownload: z.boolean().optional().default(true),
  password: z
    .string()
    .min(1)
    .max(200)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  label: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  /**
   * Part, file and BOM shares. Include work in progress, stamped PRELIMINARY
   * in the viewer and prefixed in downloads. Defaults false — a caller that
   * does not mention it gets released-only. For a file that means the version
   * the file was last released at (migration 074), not its latest check-in;
   * for a BOM, the released revision in effect (lib/shared-bom.ts).
   */
  includeWip: z.boolean().optional().default(false),
});

const ListSchema = z.object({
  resourceType: z.enum(RESOURCE_TYPES),
  resourceId: z.string().min(1),
});

export const POST = withTenant(
  { permission: PERMISSIONS.SHARE_CREATE, body: CreateSchema },
  async ({ db, tenantUser, body, request }) => {
    // A release is history: it has no unreleased side to opt into.
    // Accepting the flag there would store a value nothing reads, which
    // later reads as "this link was allowed to include WIP" when it never
    // could.
    if (body.includeWip && body.resourceType === "release") {
      throw badRequest("A release link has no work in progress to include");
    }

    // Verify the target exists and is visible to *this* caller. Holding
    // SHARE_CREATE tenant-wide must not let someone mint a link for a
    // file in a folder they personally cannot see.
    // The record's own name or number, for the audit row.
    let resourceName: string | null;
    if (body.resourceType === "file") {
      const file = await loadFile(db, tenantUser, body.resourceId, "view");
      resourceName = (file as { name?: string }).name ?? null;
    } else if (body.resourceType === "bom") {
      const { data: bom } = await db
        .from("boms")
        .select("id, name")
        .eq("id", body.resourceId)
        .is("deletedAt", null)
        .maybeSingle();
      if (!bom) throw notFound("BOM not found");
      resourceName = bom.name as string;
    } else if (body.resourceType === "part") {
      const { data: part } = await db
        .from("parts")
        .select("id, partNumber")
        .eq("id", body.resourceId)
        .is("deletedAt", null)
        .maybeSingle();
      if (!part) throw notFound("Part not found");
      resourceName = part.partNumber as string;
    } else {
      const { data: release } = await db
        .from("releases")
        .select("id, name")
        .eq("id", body.resourceId)
        .maybeSingle();
      if (!release) throw notFound("Release not found");
      resourceName = release.name as string;
    }

    const created = await createShareToken({
      tenantId: tenantUser.tenantId,
      createdById: tenantUser.id,
      resourceType: body.resourceType as ShareResourceType,
      resourceId: body.resourceId,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      allowDownload: body.allowDownload ?? true,
      password: body.password,
      label: body.label,
      includeWip: body.includeWip,
    });

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "share.create",
      entityType: body.resourceType,
      entityId: body.resourceId,
      details: {
        name: resourceName,
        tokenId: created.id,
        hasPassword: !!body.password,
        expiresAt: created.expiresAt,
        allowDownload: created.allowDownload,
        // Recorded so "was this supplier sent preliminary drawings, and who
        // decided that" is answerable from the audit log months later.
        includeWip: created.includeWip,
      },
    });

    // Never return the raw hash. Strip it and surface a boolean flag.
    const safe: Record<string, unknown> = { ...created };
    delete safe.passwordHash;
    return NextResponse.json({
      ...safe,
      hasPassword: !!created.passwordHash,
      // The dialog lists the new link at once, beside those it fetched.
      createdByName: tenantUser.fullName,
      status: "active" as const,
      url: `${shareLinkBase(request)}/share/${created.token}`,
    });
  }
);

export const GET = withTenant(
  // Listing tokens exposes the public URL — same sensitivity as minting
  // one, so it takes the same permission. Without this, any tenant member
  // could enumerate active share URLs by guessing resource ids.
  { permission: PERMISSIONS.SHARE_CREATE, query: ListSchema },
  async ({ db, tenantUser, query, request }) => {
    // Same visibility rule as minting one: a file in a folder the caller
    // cannot see is not found, and neither are its links' public URLs.
    if (query.resourceType === "file") {
      await loadFile(db, tenantUser, query.resourceId, "view");
    }

    const rows = await listShareTokensForResource(
      tenantUser.tenantId,
      query.resourceType as ShareResourceType,
      query.resourceId
    );

    // Who made each link and whether it still works travel with the row: the
    // dialog listed an expired link as active, and named nobody.
    const listed = await listShareLinks(db, rows, { base: shareLinkBase(request) });
    // `token` stays for the callers that already read it.
    return listed.map((link, i) => ({ ...link, token: rows[i].token }));
  }
);
