import { v4 as uuidv4 } from "uuid";
import { withTenant, badRequest, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z } from "@/lib/validation";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { shareLinkStatus } from "@/lib/share-link-status";
import { MAX_PACKAGE_ITEMS, PACKAGE_ITEM_TYPES } from "@/lib/share-package";
import { checkPackageItems } from "@/lib/share-package-server";

/**
 * Share packages (migration 096): a saved list of parts, files and BOMs that
 * one share link can carry. A package is the workspace's, like the records in
 * it: anyone who can make share links sees every package and can send it,
 * and each link checks its own creator's folder access when it is opened
 * (lib/share-package.ts).
 *
 *   GET   every package, newest first, with how many items and working links
 *   POST  a new package. Retried safely with an `idempotency-key` header.
 */

const ItemSchema = z.object({
  itemType: z.enum(PACKAGE_ITEM_TYPES),
  itemId: z.string().min(1).max(100),
});

const CreateSchema = z.object({
  name: z.string().trim().min(1, "Name the package").max(200),
  note: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  items: z.array(ItemSchema).min(1, "Add something to share").max(MAX_PACKAGE_ITEMS),
});

interface PackageRow {
  id: string;
  name: string;
  note: string | null;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
}

export const GET = withTenant({ permission: PERMISSIONS.SHARE_CREATE }, async ({ db }) => {
  const packages = await selectAll<PackageRow>((from, to) =>
    db
      .from("share_packages")
      .select("id, name, note, createdById, createdAt, updatedAt")
      .is("deletedAt", null)
      .order("createdAt", { ascending: false })
      .order("id")
      .range(from, to)
  );
  const ids = packages.map((p) => p.id);
  const [items, links, people] = await Promise.all([
    selectAllIn<{ packageId: string }>(ids, (chunk, from, to) =>
      db
        .from("share_package_items")
        .select("id, packageId")
        .in("packageId", chunk)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<{ resourceId: string; revokedAt: string | null; expiresAt: string | null }>(
      ids,
      (chunk, from, to) =>
        db
          .from("share_tokens")
          .select("id, resourceId, revokedAt, expiresAt")
          .eq("resourceType", "package")
          .in("resourceId", chunk)
          .order("id")
          .range(from, to)
    ),
    selectAllIn<{ id: string; fullName: string | null }>(
      [...new Set(packages.map((p) => p.createdById).filter((v): v is string => !!v))],
      (chunk, from, to) =>
        db.from("tenant_users").select("id, fullName").in("id", chunk).order("id").range(from, to)
    ),
  ]);
  const countBy = (keys: string[]) => {
    const counts = new Map<string, number>();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    return counts;
  };
  const itemCount = countBy(items.map((i) => i.packageId));
  const linkCount = countBy(
    links.filter((l) => shareLinkStatus(l) === "active").map((l) => l.resourceId)
  );
  const nameOf = new Map(people.map((p) => [p.id, p.fullName]));
  return packages.map((p) => ({
    ...p,
    createdByName: p.createdById ? (nameOf.get(p.createdById) ?? null) : null,
    itemCount: itemCount.get(p.id) ?? 0,
    activeLinkCount: linkCount.get(p.id) ?? 0,
  }));
});

export const POST = withTenant(
  { permission: PERMISSIONS.SHARE_CREATE, body: CreateSchema },
  async ({ db, tenantUser, body, request }) => {
    const idempotencyKey = request.headers.get("idempotency-key") || null;
    if (idempotencyKey) {
      const { data: existing } = await db
        .from("share_packages")
        .select("id, name, note, createdById, createdAt, updatedAt")
        .eq("clientRequestKey", idempotencyKey)
        .maybeSingle();
      if (existing) return existing;
    }

    const unique = [...new Map(body.items.map((i) => [`${i.itemType}:${i.itemId}`, i])).values()];
    if (unique.length === 0) throw badRequest("Add something to share");
    await checkPackageItems(db, tenantUser, unique);

    const now = new Date().toISOString();
    const id = uuidv4();
    const { data: created, error } = await db
      .from("share_packages")
      .insert({
        id,
        name: body.name,
        note: body.note,
        createdById: tenantUser.id,
        createdAt: now,
        updatedAt: now,
        clientRequestKey: idempotencyKey,
      })
      .select("id, name, note, createdById, createdAt, updatedAt")
      .single();
    if (error) {
      // Race: another request with the same key landed first.
      if (error.code === "23505" && idempotencyKey) {
        const { data: existing } = await db
          .from("share_packages")
          .select("id, name, note, createdById, createdAt, updatedAt")
          .eq("clientRequestKey", idempotencyKey)
          .maybeSingle();
        if (existing) return existing;
      }
      throw error;
    }

    const { error: itemsError } = await db.from("share_package_items").insert(
      unique.map((item, position) => ({
        id: uuidv4(),
        packageId: id,
        itemType: item.itemType,
        itemId: item.itemId,
        position,
        addedById: tenantUser.id,
        addedAt: now,
      }))
    );
    if (itemsError) {
      // A package with none of its items is not what was asked for.
      const { error: undoError } = await db.from("share_packages").delete().eq("id", id);
      if (undoError)
        throw serverError(
          "The package was made without its items. Delete it from Shared.",
          undoError
        );
      throw itemsError;
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "share_package.create",
      entityType: "share_package",
      entityId: id,
      details: {
        name: body.name,
        items: unique.map((i) => ({ type: i.itemType, id: i.itemId })),
      },
    });
    return created;
  }
);
