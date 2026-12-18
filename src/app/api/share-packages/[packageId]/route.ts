import { v4 as uuidv4 } from "uuid";
import { withTenant, badRequest, conflict, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";
import { shareLinkStatus } from "@/lib/share-link-status";
import { unacknowledged } from "@/lib/share-check";
import { packageItemFindings } from "@/lib/share-check-server";
import { MAX_PACKAGE_ITEMS, PACKAGE_ITEM_TYPES } from "@/lib/share-package";
import { checkPackageItems, listPackageItems } from "@/lib/share-package-server";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * One share package.
 *
 *   GET     its name, note and items, by name, as the caller may see them
 *   PATCH   rename it, change its note, add items, remove items
 *   DELETE  delete it, and revoke every link to it
 *
 * Every link to a package shows what is in it now, so adding to a package
 * with working links sends the addition to every supplier holding one. That
 * is checked like a new link (lib/share-check.ts): the warnings for what is
 * being added must be acknowledged, by key, or the edit is refused with them.
 */

const ParamsSchema = z.object({ packageId: uuid });

const ItemSchema = z.object({
  itemType: z.enum(PACKAGE_ITEM_TYPES),
  itemId: z.string().min(1).max(100),
});

const PatchSchema = z.object({
  name: z.string().trim().min(1, "Name the package").max(200).optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  add: z.array(ItemSchema).max(MAX_PACKAGE_ITEMS).optional(),
  /** Item row ids. */
  remove: z.array(z.string().min(1)).max(MAX_PACKAGE_ITEMS).optional(),
  acknowledged: z.array(z.string().max(300)).max(500).optional().default([]),
});

async function loadPackage(db: ScopedDb, id: string) {
  const { data } = await db
    .from("share_packages")
    .select("id, name, note, createdById, createdAt, updatedAt")
    .eq("id", id)
    .is("deletedAt", null)
    .maybeSingle();
  if (!data) throw notFound("Package not found");
  return data as {
    id: string;
    name: string;
    note: string | null;
    createdById: string | null;
    createdAt: string;
    updatedAt: string;
  };
}

/** The links to this package that still work. */
async function activeLinks(db: ScopedDb, packageId: string) {
  const links = await selectAll<{
    id: string;
    includeWip: boolean;
    revokedAt: string | null;
    expiresAt: string | null;
  }>((from, to) =>
    db
      .from("share_tokens")
      .select("id, includeWip, revokedAt, expiresAt")
      .eq("resourceType", "package")
      .eq("resourceId", packageId)
      .is("revokedAt", null)
      .order("id")
      .range(from, to)
  );
  return links.filter((l) => shareLinkStatus(l) === "active");
}

export const GET = withTenant(
  { permission: PERMISSIONS.SHARE_CREATE, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const pkg = await loadPackage(db, params.packageId);
    const { items, hidden } = await listPackageItems(db, tenantUser, pkg.id);
    return { ...pkg, items, hiddenCount: hidden };
  }
);

export const PATCH = withTenant(
  { permission: PERMISSIONS.SHARE_CREATE, params: ParamsSchema, body: PatchSchema },
  async ({ db, tenantUser, params, body }) => {
    const pkg = await loadPackage(db, params.packageId);
    const existing = await selectAll<{
      id: string;
      itemType: string;
      itemId: string;
      position: number;
    }>((from, to) =>
      db
        .from("share_package_items")
        .select("id, itemType, itemId, position")
        .eq("packageId", pkg.id)
        .order("id")
        .range(from, to)
    );
    const have = new Set(existing.map((i) => `${i.itemType}:${i.itemId}`));
    const toAdd = [
      ...new Map((body.add ?? []).map((i) => [`${i.itemType}:${i.itemId}`, i])).values(),
    ].filter((i) => !have.has(`${i.itemType}:${i.itemId}`));
    const toRemove = existing.filter((i) => (body.remove ?? []).includes(i.id));
    if (existing.length - toRemove.length + toAdd.length > MAX_PACKAGE_ITEMS) {
      throw badRequest(`A package holds at most ${MAX_PACKAGE_ITEMS} items`);
    }

    if (toAdd.length > 0) {
      await checkPackageItems(db, tenantUser, toAdd);
      // What is added reaches every supplier holding a working link now.
      const links = await activeLinks(db, pkg.id);
      if (links.length > 0) {
        const modes = [...new Set(links.map((l) => l.includeWip))];
        const findings = [];
        for (const includeWip of modes) {
          findings.push(...(await packageItemFindings(db, tenantUser, toAdd, includeWip)).findings);
        }
        const seen = new Set<string>();
        const unique = findings.filter((f) => !seen.has(f.key) && seen.add(f.key));
        if (unacknowledged(unique, body.acknowledged).length > 0) {
          throw conflict(
            `This package has ${links.length} working link${links.length === 1 ? "" : "s"}, so what you add is sent at once. Read the warnings, then add it.`,
            { findings: unique, activeLinks: links.length }
          );
        }
      }
    }

    const now = new Date().toISOString();
    const changes: Record<string, unknown> = {};
    if (body.name !== undefined && body.name !== pkg.name) changes.name = body.name;
    if (body.note !== undefined && (body.note || null) !== pkg.note)
      changes.note = body.note || null;
    if (Object.keys(changes).length > 0 || toAdd.length > 0 || toRemove.length > 0) {
      const { error } = await db
        .from("share_packages")
        .update({ ...changes, updatedAt: now })
        .eq("id", pkg.id);
      if (error) throw error;
    }
    if (toRemove.length > 0) {
      const { error } = await db
        .from("share_package_items")
        .delete()
        .eq("packageId", pkg.id)
        .in(
          "id",
          toRemove.map((i) => i.id)
        );
      if (error) throw error;
    }
    if (toAdd.length > 0) {
      const next = existing.reduce((max, i) => Math.max(max, i.position), -1) + 1;
      const { error } = await db.from("share_package_items").insert(
        toAdd.map((item, i) => ({
          id: uuidv4(),
          packageId: pkg.id,
          itemType: item.itemType,
          itemId: item.itemId,
          position: next + i,
          addedById: tenantUser.id,
          addedAt: now,
        }))
      );
      if (error) throw error;
    }

    if (Object.keys(changes).length > 0 || toAdd.length > 0 || toRemove.length > 0) {
      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "share_package.update",
        entityType: "share_package",
        entityId: pkg.id,
        details: {
          name: (changes.name as string | undefined) ?? pkg.name,
          ...(changes.name ? { renamedFrom: pkg.name } : {}),
          ...(toAdd.length
            ? { added: toAdd.map((i) => ({ type: i.itemType, id: i.itemId })) }
            : {}),
          ...(toRemove.length
            ? { removed: toRemove.map((i) => ({ type: i.itemType, id: i.itemId })) }
            : {}),
        },
      });
    }
    const { items, hidden } = await listPackageItems(db, tenantUser, pkg.id);
    return { ...pkg, ...changes, items, hiddenCount: hidden };
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.SHARE_CREATE, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const pkg = await loadPackage(db, params.packageId);
    const now = new Date().toISOString();
    // Its links stop working with it; revoked says so in every list of links.
    const links = await activeLinks(db, pkg.id);
    if (links.length > 0) {
      const { error } = await db
        .from("share_tokens")
        .update({ revokedAt: now })
        .in(
          "id",
          links.map((l) => l.id)
        );
      if (error) throw error;
    }
    const { error } = await db
      .from("share_packages")
      .update({ deletedAt: now, updatedAt: now })
      .eq("id", pkg.id);
    if (error) throw error;
    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "share_package.delete",
      entityType: "share_package",
      entityId: pkg.id,
      details: { name: pkg.name, linksRevoked: links.length },
    });
    return { ok: true, linksRevoked: links.length };
  }
);
