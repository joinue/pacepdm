import { v4 as newId } from "uuid";
import { withTenant, badRequest, conflict, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { nextRevision, revisionTargetProblem } from "@/lib/revision";
import { isReleasedState } from "@/lib/lifecycle-states";
import { ecoCapabilities, type EcoCapabilities } from "@/lib/eco-capabilities";
import { partChangesFrom, readPartChanges, type PartChanges } from "@/lib/eco-part-changes";
import type { ScopedDb } from "@/lib/tenant-db";
import { z, nonEmptyString, optionalString, uuid } from "@/lib/validation";
import { selectAll, selectAllIn } from "@/lib/paged-query";

// An ECO item targets a part (preferred — the part is the PDM's central
// object, and changing a part cascades to its linked files on implement), a
// single file (for loose documents not attached to any part), or a BOM.
// Exactly one — the database CHECK from migration 049 enforces it too; this
// surfaces a clearer error at the API boundary.
const AddEcoItemSchema = z
  .object({
    partId: z.string().trim().min(1).optional(),
    fileId: z.string().trim().min(1).optional(),
    /**
     * A change order governs an item AND its structure — that is what makes
     * it a change order. Before migration 046 an ECO could carry the part
     * revision but not the BOM revision that went with it.
     */
    bomId: z.string().trim().min(1).optional(),
    changeType: z.enum(["ADD", "MODIFY", "REMOVE"]),
    reason: optionalString,
    fromRevision: optionalString,
    /**
     * For a part, the revision it becomes. Optional: left blank, submitting
     * the ECO works it out by the rules in lib/revision.ts and writes it here.
     */
    toRevision: optionalString,
    /**
     * For a part item that is not a Remove: the design fields this ECO
     * changes, with their new values (lib/eco-part-changes.ts). Applied when
     * the ECO is released. Anything that is not one of those fields is dropped.
     */
    changes: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((v) => (v.partId ? 1 : 0) + (v.fileId ? 1 : 0) + (v.bomId ? 1 : 0) === 1, {
    message: "Provide exactly one of partId, fileId or bomId",
    path: ["partId"],
  });

const RemoveEcoItemSchema = z.object({ itemId: nonEmptyString });

const ChangeEcoItemSchema = z.object({
  itemId: nonEmptyString,
  /** The whole set of changes for the item; an empty object clears them. */
  changes: z.record(z.string(), z.unknown()),
});

const ParamsSchema = z.object({ ecoId: uuid });

const BASE_ITEM_COLUMNS =
  "id, ecoId, partId, fileId, bomId, changeType, reason, fromRevision, toRevision";

/**
 * `proposedChanges` exists only once migration 083 is applied. Asking for it
 * before then fails the whole read, so it is asked for only when the
 * database says it is there.
 */
function itemColumns(capabilities: EcoCapabilities): string {
  return capabilities.itemCarriesChanges
    ? `${BASE_ITEM_COLUMNS}, proposedChanges`
    : BASE_ITEM_COLUMNS;
}

const NOT_YET =
  "needs a database update that has not been applied yet (migration 083). Ask an admin to apply it.";

// We deliberately do NOT use PostgREST embed hints like
// `part:parts!eco_items_partId_fkey(...)` here. Those were silently
// coming back null — the joined rows never materialized — which
// manifested as "Affected Items is empty even though eco_items has
// rows in the DB". Rather than chase the schema-cache / constraint
// name the resolver was unhappy about, just fetch the raw item rows
// and hydrate the part/file sides with batched selects.
//
// Note: `eco_items` has no `createdAt` column (see migration-001 /
// migration-017 — the schema was never backfilled with one). Ordering
// by `id` is good enough for a stable, deterministic display order;
// the previous `.order("createdAt")` was silently erroring and is what
// actually caused the empty-list bug.

type RawItem = {
  id: string;
  ecoId: string;
  partId: string | null;
  fileId: string | null;
  bomId: string | null;
  changeType: string;
  reason: string | null;
  fromRevision: string | null;
  toRevision: string | null;
  proposedChanges?: unknown;
};

type HydratedItem = Omit<RawItem, "proposedChanges"> & {
  /** The design fields this item changes on its part. Empty for most items. */
  changes: PartChanges;
  /**
   * Whether this item can be given field changes: a part item that is not a
   * Remove, on a database that applies them (migration 083). The page offers
   * the editor only then.
   */
  changesSupported: boolean;
  part: {
    id: string;
    partNumber: string;
    name: string;
    revision: string;
    lifecycleState: string;
    category: string;
    /** As the part is now: what a change is shown against. */
    description: string | null;
    material: string | null;
    weight: number | null;
    weightUnit: string | null;
    unit: string | null;
  } | null;
  file: {
    id: string;
    name: string;
    partNumber: string | null;
    lifecycleState: string;
    currentVersion: number;
  } | null;
  bom: {
    id: string;
    name: string;
    revision: string;
    status: string;
  } | null;
};

/** Parts, files and BOMs are tenant tables, so the scoped client filters each read. */
async function hydrateItems(
  db: ScopedDb,
  rows: RawItem[],
  capabilities: EcoCapabilities
): Promise<HydratedItem[]> {
  const ids = (key: "partId" | "fileId" | "bomId") =>
    Array.from(new Set(rows.map((r) => r[key]).filter((v): v is string => !!v)));
  const partIds = ids("partId");
  const fileIds = ids("fileId");
  const bomIds = ids("bomId");
  // Chunked and paged (src/lib/paged-query.ts): an ECO that sweeps a product
  // line names more ids than one URL carries, and an item whose record was
  // cut off would render as if its part, file or BOM had been deleted.
  const load = async <T>(what: string, read: Promise<T>): Promise<T> => {
    try {
      return await read;
    } catch (err) {
      throw new Error(
        `Could not load the ECO's ${what}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const [parts, files, boms] = await Promise.all([
    load(
      "parts",
      selectAllIn<NonNullable<HydratedItem["part"]>>(partIds, (chunk, from, to) =>
        db
          .from("parts")
          .select(
            "id, partNumber, name, revision, lifecycleState, category, description, material, weight, weightUnit, unit"
          )
          .in("id", chunk)
          .order("id")
          .range(from, to)
      )
    ),
    load(
      "files",
      selectAllIn<NonNullable<HydratedItem["file"]>>(fileIds, (chunk, from, to) =>
        db
          .from("files")
          .select("id, name, partNumber, lifecycleState, currentVersion")
          .in("id", chunk)
          .order("id")
          .range(from, to)
      )
    ),
    load(
      "BOMs",
      selectAllIn<NonNullable<HydratedItem["bom"]>>(bomIds, (chunk, from, to) =>
        db
          .from("boms")
          .select("id, name, revision, status")
          .in("id", chunk)
          .order("id")
          .range(from, to)
      )
    ),
  ]);

  const byId = <T extends { id: string }>(list: T[]) =>
    new Map(list.map((row) => [row.id, row] as const));
  const partById = byId(parts);
  const fileById = byId(files);
  const bomById = byId(boms);

  return rows.map(({ proposedChanges, ...r }) => ({
    ...r,
    changes: r.partId ? readPartChanges(proposedChanges) : {},
    changesSupported: capabilities.itemCarriesChanges && !!r.partId && r.changeType !== "REMOVE",
    part: r.partId ? (partById.get(r.partId) ?? null) : null,
    file: r.fileId ? (fileById.get(r.fileId) ?? null) : null,
    bom: r.bomId ? (bomById.get(r.bomId) ?? null) : null,
  }));
}

/** The ECO, through the scoped client, so every item query below is keyed by an ECO in this tenant. */
async function loadEco(db: ScopedDb, ecoId: string) {
  const { data: eco, error } = await db
    .from("ecos")
    .select("id, status, ecoNumber")
    .eq("id", ecoId)
    .is("deletedAt", null)
    .maybeSingle();
  if (error) throw new Error(`Could not load the ECO: ${error.message}`);
  if (!eco) throw notFound("ECO not found");
  return eco as { id: string; status: string; ecoNumber: string };
}

/**
 * Why a part item cannot name this revision, or null.
 *
 * An explicit "To revision" was never checked, so a part at C could be put on
 * an ECO to become C, or B; and a blank one was left for `implement_eco` to
 * bump with `chr(ascii + 1)`, which raised on revisions like R3-1 or Z and
 * stranded the approved ECO (AUD-003 CHG-3). Saying so while the item is
 * being added is the cheapest place to fix it.
 */
function partRevisionRefusal(
  part: { partNumber: string; revision: string | null; lifecycleState?: string | null },
  toRevision: string | null | undefined,
  /** The database lets a never-released part keep its revision (migration 081). */
  keepsRevision: boolean
): string | null {
  const current = (part.revision ?? "").trim();
  // A part that has never been released may be released at the revision it
  // was created with, and is by default (docs/decisions/revisions.md).
  const firstRelease = keepsRevision && !!current && !isReleasedState(part.lifecycleState ?? "");
  if (toRevision) {
    const problem = revisionTargetProblem(current, toRevision);
    if (problem === "same" && firstRelease) return null;
    if (problem === "same") {
      return `${part.partNumber} is already at revision ${current}. Enter the revision it will become.`;
    }
    if (problem === "earlier") {
      return `${part.partNumber} is at revision ${current}, and ${toRevision} comes before it. Enter a later revision.`;
    }
    return null;
  }
  if (firstRelease) return null;
  if (nextRevision(current)) return null;
  return current
    ? `${part.partNumber} is at revision ${current}, which cannot be followed on from automatically. Enter the revision it will become.`
    : `${part.partNumber} has no revision yet. Enter the revision it will become.`;
}

export const GET = withTenant({ params: ParamsSchema }, async ({ db, params }) => {
  const eco = await loadEco(db, params.ecoId);

  // lint-conventions-allow: child-table-direct-query — keyed by an ECO just
  // loaded through the scoped client.
  // Paged (src/lib/paged-query.ts): PostgREST stops at 1,000 rows with no error.
  const capabilities = await ecoCapabilities(db);
  const columns = itemColumns(capabilities);
  const rawItems = await selectAll((from, to) =>
    db
      .from("eco_items")
      .select(columns)
      .eq("ecoId", eco.id)
      .order("id", { ascending: true })
      .range(from, to)
  );

  return hydrateItems(db, rawItems as unknown as RawItem[], capabilities);
});

export const POST = withTenant(
  { permission: PERMISSIONS.ECO_EDIT, body: AddEcoItemSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    const { partId, fileId, bomId, changeType, reason, fromRevision } = body;
    const removing = changeType === "REMOVE";
    // A removed item is made Obsolete at the revision it is at: it becomes
    // no revision.
    const toRevision = removing ? undefined : body.toRevision;

    const eco = await loadEco(db, params.ecoId);
    if (eco.status !== "DRAFT") throw badRequest("Can only add items to DRAFT ECOs");

    const capabilities = await ecoCapabilities(db);
    // Until the database acts on Remove, the item would be released: the
    // opposite of what was asked. Refused here, not after approval.
    if (removing && !capabilities.removeMakesObsolete) {
      throw badRequest(`Removing an item by ECO ${NOT_YET}`);
    }
    let proposedChanges: PartChanges = {};

    /** An item already on this ECO for the same target. */
    async function alreadyOnEco(column: "partId" | "fileId" | "bomId", id: string) {
      // lint-conventions-allow: child-table-direct-query — keyed by the ECO
      // loaded above.
      const { data, error } = await db
        .from("eco_items")
        .select("id")
        .eq("ecoId", eco.id)
        .eq(column, id)
        .limit(1);
      if (error) throw new Error(`Could not check the ECO's items: ${error.message}`);
      return (data ?? []).length > 0;
    }

    // The target must be in the caller's tenant, which the scoped client
    // guarantees, and not in the trash. Parts and BOMs seed fromRevision when
    // the caller did not, so the history explains itself.
    let seededFromRevision: string | null = fromRevision ?? null;
    if (partId) {
      const { data: part } = await db
        .from("parts")
        .select(
          "id, partNumber, revision, lifecycleState, deletedAt, name, description, category, material, weight, weightUnit, unit"
        )
        .eq("id", partId)
        .maybeSingle();
      if (!part || part.deletedAt) throw notFound("Part not found");

      if (!removing) {
        const refusal = partRevisionRefusal(
          part,
          toRevision,
          capabilities.firstReleaseKeepsRevision
        );
        if (refusal) throw badRequest(refusal);
        if (body.changes && Object.keys(body.changes).length > 0) {
          if (!capabilities.itemCarriesChanges) {
            throw badRequest(`Changing a part's details by ECO ${NOT_YET}`);
          }
          proposedChanges = partChangesFrom(part, body.changes);
        }
      }

      if (!seededFromRevision) seededFromRevision = part.revision;
      if (await alreadyOnEco("partId", partId)) {
        throw conflict("This part is already in this ECO");
      }
    } else if (fileId) {
      const { data: file } = await db
        .from("files")
        .select("id, deletedAt")
        .eq("id", fileId)
        .maybeSingle();
      if (!file || file.deletedAt) throw notFound("File not found");
      if (await alreadyOnEco("fileId", fileId)) {
        throw conflict("This file is already in this ECO");
      }
    } else if (bomId) {
      const { data: bom } = await db
        .from("boms")
        .select("id, revision, deletedAt")
        .eq("id", bomId)
        .maybeSingle();
      if (!bom || bom.deletedAt) throw notFound("BOM not found");
      if (!seededFromRevision) seededFromRevision = bom.revision;
      if (await alreadyOnEco("bomId", bomId)) {
        throw conflict("This BOM is already in this ECO");
      }
    }

    // lint-conventions-allow: child-table-direct-query — the row's ecoId is the
    // ECO loaded above, and every target was checked against the tenant.
    const { data: rawItem, error } = await db
      .from("eco_items")
      .insert({
        id: newId(),
        ecoId: eco.id,
        partId: partId ?? null,
        fileId: fileId ?? null,
        bomId: bomId ?? null,
        changeType,
        reason: reason ?? null,
        fromRevision: seededFromRevision,
        toRevision: toRevision ?? null,
        // The column is only named once it exists (migration 083).
        ...(Object.keys(proposedChanges).length > 0 ? { proposedChanges } : {}),
      })
      .select(itemColumns(capabilities))
      .single();
    if (error) throw new Error(`Could not add the item: ${error.message}`);

    const [item] = await hydrateItems(db, [rawItem as unknown as RawItem], capabilities);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "eco.item.added",
      entityType: "eco",
      entityId: eco.id,
      details: {
        ecoNumber: eco.ecoNumber,
        target: partId ? "part" : fileId ? "file" : "bom",
        partId: partId ?? null,
        fileId: fileId ?? null,
        bomId: bomId ?? null,
        changeType,
        toRevision: toRevision ?? null,
        ...(Object.keys(proposedChanges).length > 0 ? { changes: proposedChanges } : {}),
      },
    });

    return item;
  }
);

/**
 * PUT: set the design fields a part item changes.
 *
 * The body carries the whole set; what is stored is only what differs from
 * the part as it is, so an item that changes nothing stores nothing. Draft
 * ECOs only: after submission the changes are what is being approved.
 */
export const PUT = withTenant(
  { permission: PERMISSIONS.ECO_EDIT, body: ChangeEcoItemSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    const eco = await loadEco(db, params.ecoId);
    if (eco.status !== "DRAFT") {
      throw badRequest("An item's changes can only be edited while the ECO is a draft");
    }
    const capabilities = await ecoCapabilities(db);
    if (!capabilities.itemCarriesChanges) {
      throw badRequest(`Changing a part's details by ECO ${NOT_YET}`);
    }

    // lint-conventions-allow: child-table-direct-query — keyed by the ECO
    // loaded above as well as the item, so an item id from another ECO
    // matches nothing.
    const { data: found, error: findError } = await db
      .from("eco_items")
      .select("id, partId, changeType")
      .eq("id", body.itemId)
      .eq("ecoId", eco.id)
      .maybeSingle();
    if (findError) throw new Error(`Could not load the item: ${findError.message}`);
    const existing = found as { id: string; partId: string | null; changeType: string } | null;
    if (!existing) throw notFound("Item not found on this ECO");
    if (!existing.partId) throw badRequest("Only a part item carries field changes");
    if (existing.changeType === "REMOVE") {
      throw badRequest("This item makes the part obsolete, so it has no details to change");
    }

    const { data: part } = await db
      .from("parts")
      .select("id, partNumber, name, description, category, material, weight, weightUnit, unit")
      .eq("id", existing.partId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!part) throw notFound("Part not found");

    const changes = partChangesFrom(part, body.changes);
    const stored = Object.keys(changes).length > 0 ? changes : null;

    // lint-conventions-allow: child-table-direct-query — as the read above.
    const { data: rawItem, error } = await db
      .from("eco_items")
      .update({ proposedChanges: stored })
      .eq("id", existing.id)
      .eq("ecoId", eco.id)
      .select(itemColumns(capabilities))
      .single();
    if (error) throw new Error(`Could not save the item's changes: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "eco.item.changed",
      entityType: "eco",
      entityId: eco.id,
      details: {
        ecoNumber: eco.ecoNumber,
        itemId: existing.id,
        partId: existing.partId,
        partNumber: part.partNumber as string,
        changes: stored,
      },
    });

    const [item] = await hydrateItems(db, [rawItem as unknown as RawItem], capabilities);
    return item;
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.ECO_EDIT, body: RemoveEcoItemSchema, params: ParamsSchema },
  async ({ db, tenantUser, params, body }) => {
    const eco = await loadEco(db, params.ecoId);
    if (eco.status !== "DRAFT") throw badRequest("Can only remove items from DRAFT ECOs");

    // lint-conventions-allow: child-table-direct-query — keyed by the ECO
    // loaded above as well as the item, so an item id from another ECO
    // matches nothing.
    const { error } = await db.from("eco_items").delete().eq("id", body.itemId).eq("ecoId", eco.id);
    if (error) throw conflict(`Could not remove item: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "eco.item.removed",
      entityType: "eco",
      entityId: eco.id,
      details: { ecoNumber: eco.ecoNumber, itemId: body.itemId },
    });

    return { success: true };
  }
);
