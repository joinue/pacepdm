import { NextResponse } from "next/server";
import { withTenant, notFound, badRequest, conflict } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid } from "@/lib/validation";
import {
  createShareToken,
  listShareTokensForResource,
  type ShareResourceType,
} from "@/lib/share-tokens";
import { loadFile } from "@/lib/folder-access-guards";
import { listShareLinks, shareLinkBase } from "@/lib/share-links";
import { folderFilter, getFolderAccessScope } from "@/lib/folder-access";
import { loadSharePackage, packageSnapshot, resolveSharePackageItems } from "@/lib/share-package";
import { unacknowledged } from "@/lib/share-check";
import { loadShareFindings } from "@/lib/share-check-server";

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

const RESOURCE_TYPES = ["file", "bom", "release", "part", "package"] as const;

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
  /**
   * The warnings the sender was shown and chose to send past, by key
   * (lib/share-check.ts). A link with a warning that is not listed here is
   * refused: the dialog cannot be skipped, and a warning that appeared after
   * it loaded is not covered by a tick made before.
   */
  acknowledged: z.array(z.string().max(200)).max(100).optional().default([]),
  /** The supplier it is for, from the Vendors list. Optional. */
  vendorId: uuid.nullable().optional(),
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
    } else if (body.resourceType === "package") {
      const { data: pkg } = await db
        .from("share_packages")
        .select("id, name")
        .eq("id", body.resourceId)
        .is("deletedAt", null)
        .maybeSingle();
      if (!pkg) throw notFound("Package not found");
      resourceName = pkg.name as string;
    } else {
      const { data: release } = await db
        .from("releases")
        .select("id, name")
        .eq("id", body.resourceId)
        .maybeSingle();
      if (!release) throw notFound("Release not found");
      resourceName = release.name as string;
    }

    // What the sender should have been told first, read again here rather
    // than trusted from the dialog.
    const findings = await loadShareFindings(db, tenantUser, {
      resourceType: body.resourceType as ShareResourceType,
      resourceId: body.resourceId,
      includeWip: body.includeWip,
    });
    if (unacknowledged(findings, body.acknowledged).length > 0) {
      throw conflict(
        "This link has warnings that have not been confirmed. Read them, then create the link.",
        { findings }
      );
    }
    const warnings = findings.filter((f) => f.level === "confirm");

    // Through the scoped client: the foreign key alone would take another
    // workspace's vendor id (migration 094).
    let vendorName: string | null = null;
    if (body.vendorId) {
      const { data: vendor } = await db
        .from("vendors")
        .select("id, name")
        .eq("id", body.vendorId)
        .maybeSingle();
      if (!vendor) throw notFound("Vendor not found");
      vendorName = vendor.name as string;
    }

    // What a package link shows as it is made, for the audit row: the answer
    // to "what exactly did this supplier receive that day".
    let packageItems: ReturnType<typeof packageSnapshot> | null = null;
    if (body.resourceType === "package") {
      const raw = db.unscoped("share-package reads take a raw client and filter by tenantId");
      const loaded = await loadSharePackage(raw, tenantUser.tenantId, body.resourceId);
      if (loaded) {
        packageItems = packageSnapshot(
          await resolveSharePackageItems(raw, tenantUser.tenantId, loaded.items, {
            includeWip: body.includeWip,
            canView: folderFilter(await getFolderAccessScope(tenantUser)),
          })
        );
      }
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
      vendorId: body.vendorId ?? null,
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
        ...(vendorName ? { vendorId: body.vendorId, vendorName } : {}),
        ...(packageItems ? { items: packageItems } : {}),
        // What the sender was warned of and sent anyway, in the words they
        // read. Left out when there was nothing to warn of.
        ...(warnings.length > 0
          ? { warnings: warnings.map((f) => ({ code: f.code, message: f.message })) }
          : {}),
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
      vendorName,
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
