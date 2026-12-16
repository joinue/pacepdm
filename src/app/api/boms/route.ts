import { withTenant, conflict, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { v4 as uuidv4 } from "uuid";
import { z, nonEmptyString, optionalUuid } from "@/lib/validation";
import { looseKey } from "@/lib/bom-import";
import { signThumbnailUrls, withThumbnailUrl } from "@/lib/thumbnails";
import { currentRevisionsOf } from "@/lib/bom-revision-links";

const CreateBomSchema = z.object({
  name: nonEmptyString,
  /**
   * The part this BOM builds. Optional, so a structure can be sketched
   * before its item exists, but asked for up front: without it the BOM can
   * never be designated a product, and a parent that uses it names no item.
   */
  partId: optionalUuid,
});

/**
 * GET /api/boms
 *
 * Each BOM carries `usedIn`: the BOMs that reference it as a sub-assembly.
 * Without it the list has no way to tell a product from a component, and
 * renders 26 equal-looking rows when 25 of them are children of one machine
 * — which is what the NANO-1000S import produced.
 *
 * A BOM with an empty `usedIn` is top-level. That is a derived fact, not a
 * flag anyone maintains, so it cannot drift from the actual structure. It
 * also makes a broken link visible: a sub-assembly whose parent references
 * it under a misspelt name has no parents and surfaces as a product.
 */
export const GET = withTenant({}, async ({ db }) => {
  // Every current BOM, paged (src/lib/paged-query.ts). Not capped: `usedIn`
  // below is derived from the whole set, so a list cut at 500 did not just
  // end early, it showed a sub-assembly whose parents were cut off as a
  // top-level product. The read also used to ignore its error and show an
  // empty list; it throws now.
  const boms = (await selectAll((from, to) =>
    db
      .from("boms")
      .select("*, part:parts!boms_partId_fkey(id, partNumber, isEndItem)")
      .is("deletedAt", null)
      // Current revisions only. A superseded revision is still there, still
      // referenced by its baseline and by any released document citing it —
      // it just is not what you are working on. Reach it through the
      // revision history on its successor.
      .is("supersededById", null)
      .order("createdAt", { ascending: false })
      .order("id")
      .range(from, to)
  )) as unknown as Array<{
    id: string;
    name: string;
    revision: string;
    status: string;
    previousRevisionId?: string | null;
    thumbnailKey?: string | null;
    part: { id: string; partNumber: string; isEndItem: boolean } | null;
  }>;
  if (boms.length === 0) return [];

  // `bom_items` has no tenantId, so it is queried by the parent ids we just
  // read through the scoped client rather than filtered directly.
  // lint-conventions-allow: child-table-direct-query — scoped by `bomId` in
  // the id set above, every one of which came from the tenant-scoped read.
  //
  // Chunked and paged: up to 500 BOMs' lines is far past one response, and a
  // line cut off here drops a parent, so its sub-assembly reads as a product.
  const items = (await selectAllIn(
    boms.map((b) => b.id),
    (chunk, from, to) =>
      db
        .from("bom_items")
        .select("bomId, linkedBomId, partNumber")
        .in("bomId", chunk)
        .order("id")
        .range(from, to)
  )) as unknown as Array<{
    bomId: string;
    linkedBomId: string | null;
    partNumber: string | null;
  }>;

  const nameById = new Map(boms.map((b) => [b.id, b.name]));

  // A parent line still linked to a retired revision (a released parent,
  // pinned as-built) belongs to the sub-assembly's current revision for the
  // purposes of the tree. Without this, releasing a sub-assembly's new
  // revision dropped it out of its parent and showed it as unreferenced.
  const listed = new Set(boms.map((b) => b.id));
  const retiredTargets = items
    .map((i) => i.linkedBomId)
    .filter((id): id is string => !!id && !listed.has(id));
  const currentOf = await currentRevisionsOf(db, retiredTargets);
  const treeTarget = (linkedBomId: string) => currentOf.get(linkedBomId)?.id ?? linkedBomId;

  // A draft revision whose predecessor is still in effect is pending: until
  // it is released, the predecessor is what parents use. The list shows it on
  // the predecessor's row rather than as a second BOM of the same name.
  const pendingByPredecessor = new Map<string, { id: string; revision: string; status: string }>();
  for (const b of boms) {
    if (b.previousRevisionId && listed.has(b.previousRevisionId)) {
      pendingByPredecessor.set(b.previousRevisionId, {
        id: b.id,
        revision: b.revision,
        status: b.status,
      });
    }
  }
  const usedIn = new Map<string, { id: string; name: string }[]>();
  // Every part number referenced by a line that did NOT resolve to a BOM,
  // keyed loosely. A top-level BOM whose name collides with one of these is
  // almost certainly a link broken by a typo.
  const unlinkedRefs = new Map<string, string>();

  for (const item of items) {
    if (item.linkedBomId) {
      const target = treeTarget(item.linkedBomId);
      const parents = usedIn.get(target) ?? [];
      // A parent that lists the same child on two lines is still one parent.
      if (!parents.some((p) => p.id === item.bomId)) {
        parents.push({ id: item.bomId, name: nameById.get(item.bomId) ?? item.bomId });
      }
      usedIn.set(target, parents);
    } else if (item.partNumber) {
      unlinkedRefs.set(looseKey(item.partNumber), item.partNumber);
    }
  }

  // One signature per distinct object, not one per row — see lib/thumbnails.ts.
  const thumbUrls = await signThumbnailUrls(
    db.storage,
    boms.map((b) => b.thumbnailKey)
  );

  return boms.map((b) => {
    const parents = usedIn.get(b.id) ?? [];
    const nearMiss = parents.length === 0 ? unlinkedRefs.get(looseKey(b.name)) : undefined;
    // Supabase returns a to-one embed as an object or a single-element array
    // depending on how it infers the FK; normalise before reading it.
    const part = Array.isArray(b.part) ? (b.part[0] ?? null) : b.part;
    return {
      ...withThumbnailUrl(b, thumbUrls),
      part,
      usedIn: parents,
      /**
       * Declared on the part, never inferred from structure. A BOM is an end
       * item because someone said so, and it stays one wherever it sits.
       * See docs/decisions/bom-structure.md.
       */
      isEndItem: part?.isEndItem === true,
      // Set only when this BOM has no parents but something references a
      // name that differs from it only in punctuation or case.
      orphanHint: nearMiss && nearMiss !== b.name ? nearMiss : null,
      /** The next revision, being drafted while this one stays in effect. */
      pendingRevision: pendingByPredecessor.get(b.id) ?? null,
      /** Set on a pending revision: the revision still in effect. */
      pendingOf:
        b.previousRevisionId && pendingByPredecessor.get(b.previousRevisionId)?.id === b.id
          ? b.previousRevisionId
          : null,
    };
  });
});

export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, body: CreateBomSchema },
  async ({ db, tenantUser, body, request }) => {
    const now = new Date().toISOString();
    const idempotencyKey = request.headers.get("idempotency-key") || null;

    // Idempotency: if the client sent a key and a BOM with that key
    // already exists for this tenant, return it instead of creating a
    // duplicate. Prevents double-creation on network retries.
    if (idempotencyKey) {
      const { data: existing } = await db
        .from("boms")
        .select("*")
        .eq("clientRequestKey", idempotencyKey)
        .maybeSingle();
      if (existing) return existing;
    }

    // One BOM per part. A second would leave the structure an ERP reads for
    // that item ambiguous; the way to change it is to revise the first.
    if (body.partId) {
      const { data: part } = await db
        .from("parts")
        .select("id, partNumber")
        .eq("id", body.partId)
        .is("deletedAt", null)
        .maybeSingle();
      if (!part) throw notFound("Part not found");
      const { data: rival } = await db
        .from("boms")
        .select("name, revision")
        .eq("partId", body.partId)
        .is("deletedAt", null)
        .is("supersededById", null)
        .limit(1)
        .maybeSingle();
      if (rival) {
        throw conflict(
          `${part.partNumber} is already built by ${rival.name} (Rev ${rival.revision}). ` +
            `Open that BOM, or revise it.`
        );
      }
    }

    const { data: bom, error } = await db
      .from("boms")
      .insert({
        id: uuidv4(),
        name: body.name,
        partId: body.partId ?? null,
        revision: "A",
        status: "DRAFT",
        createdById: tenantUser.id,
        clientRequestKey: idempotencyKey,
        createdAt: now,
        updatedAt: now,
      })
      .select()
      .single();

    if (error) {
      // Race: another request with the same key landed first
      if (error.code === "23505" && idempotencyKey) {
        const { data: existing } = await db
          .from("boms")
          .select("*")
          .eq("clientRequestKey", idempotencyKey)
          .maybeSingle();
        if (existing) return existing;
      }
      throw new Error(error.message);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "bom.create",
      entityType: "bom",
      entityId: bom.id,
      details: { name: body.name, partId: body.partId ?? null },
    });

    return bom;
  }
);
