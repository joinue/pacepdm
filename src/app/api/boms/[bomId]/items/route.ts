import { v4 as uuid } from "uuid";
import { withTenant, badRequest, notFound, conflict, ApiFailure } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import {
  z,
  formatZodError,
  nonEmptyString,
  optionalString,
  optionalUuid,
  uuid as uuidSchema,
} from "@/lib/validation";
import { wouldCreateCycle, type RollupBom } from "@/lib/bom-rollup";
import { signThumbnailUrls, withThumbnailUrl } from "@/lib/thumbnails";
import { getBomContentLock } from "@/lib/bom-lock";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { loadPartCostFacts, resolveLineCost, resolveLineVendor } from "@/lib/bom-line-cost";
import { assemblyBomsForParts, currentRevisionsOf } from "@/lib/bom-revision-links";
import type { ScopedDb } from "@/lib/tenant-db";
import { loadReleaseBaseline, showsAsReleased } from "@/lib/bom-as-released";

/**
 * /api/boms/[bomId]/items: the lines of one BOM.
 *
 * Every way a line is written comes through here: the Add Item dialog, the
 * CSV append on a BOM, and the inline edit in the items table. The rules the
 * three share live in this file once:
 *
 *   - A locked BOM (released, or carried by an in-flight ECO) takes no edits.
 *   - A line may only point at a part, file or BOM in the caller's tenant.
 *   - A sub-assembly link never closes a cycle.
 *   - A line that names an assembly part links to that part's BOM, so the
 *     structure stays whole however the line was entered.
 *   - Item numbers are unique within a BOM.
 *   - Cost and vendor are live (lib/bom-line-cost.ts). A line stores them only
 *     when someone typed an override; nothing copies a price onto a line.
 */

const ParamsSchema = z.object({ bomId: uuidSchema });

// ─── Mutation guard ───────────────────────────────────────────────────────
//
// A BOM item is mutable iff:
//   1. The BOM exists in the caller's tenant
//   2. The BOM's content is not locked — it is not RELEASED or OBSOLETE, and
//      no submitted, in-review or approved ECO carries it (lib/bom-lock.ts)
//   3. The parent file (if any) is not frozen
//
// Rule 2's ECO half closes a gap where a BOM on an approved ECO could still
// be edited, and implementing the ECO then released the unreviewed lines.
//
// Rule 3 closes a gap where a BOM in WIP could be edited even though
// its parent file had been independently released — the audit trail of
// the released file would then drift from the BOM rows. BOMs without a
// parent file (`fileId IS NULL`) bypass rule 3.
async function requireBomMutable(
  db: ScopedDb,
  tenantId: string,
  bomId: string
): Promise<{
  id: string;
  name: string;
  status: string;
  fileId: string | null;
  partId: string | null;
}> {
  const { data: bom } = await db
    .from("boms")
    .select("id, name, status, fileId, partId, file:files!boms_fileId_fkey(isFrozen)")
    .eq("id", bomId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!bom) throw notFound("BOM not found");

  const lock = await getBomContentLock(db, tenantId, bom as { id: string; status: string });
  // 400 for an issued BOM is what this route has always returned; a lock
  // held by a change order is a conflict with another record's state.
  if (lock) throw new ApiFailure(lock.message, lock.reason === "status" ? 400 : 409);

  // Supabase returns the joined relation as either a single row or an
  // array depending on the join cardinality — handle both shapes.
  const file = (bom as { file?: unknown }).file;
  const parentFile = (Array.isArray(file) ? file[0] : file) as { isFrozen?: boolean } | null;
  if (parentFile?.isFrozen) {
    throw conflict(
      "Cannot modify items on a BOM whose parent file is frozen/released. Revise the file first."
    );
  }
  const row = bom as {
    id: string;
    name: string;
    status: string;
    fileId: string | null;
    partId: string | null;
  };
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    fileId: row.fileId,
    partId: row.partId ?? null,
  };
}

// ─── Cycle check ──────────────────────────────────────────────────────────
//
// When a line sets `linkedBomId`, refuse the write if the link would close a
// cycle (A → B → A). Fetches every BOM reachable from the target, a level at
// a time, then runs the pure DFS in `wouldCreateCycle`. The scoped client
// means another tenant's BOM is simply "not found".
async function checkLinkedBomSafe(
  db: ScopedDb,
  parentBomId: string,
  targetBomId: string
): Promise<void> {
  if (targetBomId === parentBomId) throw badRequest("A BOM cannot contain itself.");

  const { data: target } = await db
    .from("boms")
    .select("id")
    .eq("id", targetBomId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!target) throw badRequest("Linked BOM not found");

  const MAX_BOMS = 500;
  const bomsById = new Map<string, RollupBom>();
  const toFetch = new Set<string>([parentBomId, targetBomId]);
  let safety = 0;

  while (toFetch.size > 0) {
    if (++safety > MAX_BOMS) throw badRequest("BOM tree exceeds maximum size for cycle check");
    const ids = Array.from(toFetch);
    toFetch.clear();

    const [bomRows, itemRows] = await Promise.all([
      selectAllIn(ids, (chunk, from, to) =>
        db
          .from("boms")
          .select("id, name, revision")
          .is("deletedAt", null)
          .in("id", chunk)
          .order("id")
          .range(from, to)
      ),
      // lint-conventions-allow: child-table-direct-query — `bom_items` has no
      // tenantId; every id here came from the tenant-scoped read above or is
      // the parent BOM the guard already resolved.
      selectAllIn(ids, (chunk, from, to) =>
        db
          .from("bom_items")
          .select("id, bomId, linkedBomId, itemNumber, partNumber, name, quantity, unit")
          .in("bomId", chunk)
          .order("id")
          .range(from, to)
      ),
    ]);

    const itemsByBom = new Map<string, RollupBom["items"]>();
    for (const item of itemRows as Array<Record<string, unknown>>) {
      const bomId = item.bomId as string;
      const linked = (item.linkedBomId as string | null) ?? null;
      const list = itemsByBom.get(bomId) || [];
      list.push({
        id: item.id as string,
        bomId,
        linkedBomId: linked,
        itemNumber: (item.itemNumber as string) || "",
        partNumber: (item.partNumber as string | null) ?? null,
        name: (item.name as string) || "",
        quantity: (item.quantity as number) ?? 0,
        unit: (item.unit as string) || "EA",
        unitCost: null,
      });
      itemsByBom.set(bomId, list);
      if (linked && !bomsById.has(linked)) toFetch.add(linked);
    }
    for (const b of bomRows as Array<{ id: string; name: string; revision: string }>) {
      bomsById.set(b.id, { ...b, items: itemsByBom.get(b.id) || [] });
    }
  }

  const cyclePath = wouldCreateCycle(parentBomId, targetBomId, bomsById);
  if (cyclePath) throw badRequest(`Cycle detected: ${cyclePath.join(" → ")}`);
}

// ─── Validation schemas ───────────────────────────────────────────────────
//
// Shared by single-item POST, bulk-item POST, and PUT. Each field is
// optional at this layer because the database has its own defaults and we
// want to allow partial updates from PUT — but the keys we accept are
// constrained, and types like quantity/unitCost are validated as numbers
// instead of accepting arbitrary JSON.

const BomItemInputSchema = z.object({
  fileId: optionalUuid,
  partId: optionalUuid,
  linkedBomId: optionalUuid,
  itemNumber: z.string().optional(),
  partNumber: optionalString,
  name: z.string().optional(),
  description: optionalString,
  // Zero is a real quantity: a reference line, or a part listed for
  // documentation that ships as none.
  quantity: z.number().nonnegative().optional(),
  unit: z.string().optional(),
  level: z.number().int().nonnegative().optional(),
  material: optionalString,
  // An override. Null clears it, and the line goes back to the part's vendor.
  vendor: optionalString,
  // An override. Null clears it, and the line goes back to the part's cost.
  unitCost: z.number().nonnegative().nullable().optional(),
  sortOrder: z.number().int().nonnegative().optional(),
});
type BomItemInput = z.infer<typeof BomItemInputSchema>;

// Bulk insert (the CSV import path). Told apart from a single item by the
// `items` key before either schema runs (see `parsePostBody`): every field of
// a single item is optional, so a union would read a batch as one blank line.
const BulkPostBodySchema = z.object({
  items: z
    .array(BomItemInputSchema)
    .max(1000, "Cannot insert more than 1000 items in a single batch"),
});

type PostBody =
  | { kind: "bulk"; data: z.infer<typeof BulkPostBodySchema> }
  | { kind: "single"; data: BomItemInput };

function parsePostBody(raw: Record<string, unknown>): PostBody {
  const invalid = (error: z.ZodError) =>
    badRequest("Validation failed", formatZodError(error)) as never;
  if ("items" in raw) {
    const result = BulkPostBodySchema.safeParse(raw);
    if (!result.success) throw invalid(result.error);
    return { kind: "bulk", data: result.data };
  }
  const result = BomItemInputSchema.safeParse(raw);
  if (!result.success) throw invalid(result.error);
  return { kind: "single", data: result.data };
}

const PutBodySchema = BomItemInputSchema.extend({ itemId: nonEmptyString });
const DeleteBodySchema = z.object({ itemId: nonEmptyString });

// ─── Identity snapshots ───────────────────────────────────────────────────
//
// A line linked to a part keeps a copy of the part's identity (number, name,
// description, material, unit) as a fallback for when the part is later
// deleted, and for exports read by people without PACE. The table shows the
// live part, so the copy never goes stale on screen. Cost and vendor are not
// copied: they resolve live, and a copy would read as an override.
const IDENTITY_FIELDS = ["partNumber", "name", "description", "material", "unit"] as const;
type PartIdentity = Record<(typeof IDENTITY_FIELDS)[number], string | null>;

async function fetchPartIdentities(
  db: ScopedDb,
  inputs: BomItemInput[]
): Promise<Map<string, PartIdentity>> {
  const ids = inputs.map((i) => i.partId).filter((v): v is string => !!v);
  const rows = await selectAllIn(ids, (chunk, from, to) =>
    db
      .from("parts")
      .select("id, partNumber, name, description, material, unit")
      .is("deletedAt", null)
      .in("id", chunk)
      .order("id")
      .range(from, to)
  );
  return new Map(
    (rows as Array<PartIdentity & { id: string }>).map(({ id, ...identity }) => [id, identity])
  );
}

/** Fill the fields the client left empty from the part. Anything typed wins. */
function applyIdentity(input: BomItemInput, part: PartIdentity | undefined): BomItemInput {
  if (!part) return input;
  const out: BomItemInput = { ...input };
  for (const field of IDENTITY_FIELDS) {
    const current = out[field];
    if (current === undefined || current === null || current === "") {
      out[field] = part[field] ?? undefined;
    }
  }
  return out;
}

// Every partId, fileId and linkedBomId on a line must name a live row in the
// caller's tenant. The scoped client filters the reads; this makes sure an id
// the reads did not find is refused rather than saved anyway, which is how a
// line once pointed at another tenant's part and served its cost.
async function checkLineReferences(
  db: ScopedDb,
  inputs: BomItemInput[],
  parts: Map<string, PartIdentity>
): Promise<void> {
  const missingPart = inputs.find((i) => i.partId && !parts.has(i.partId));
  if (missingPart) throw notFound(`Part not found: ${missingPart.partId}`);

  const fileIds = [...new Set(inputs.map((i) => i.fileId).filter((v): v is string => !!v))];
  if (fileIds.length === 0) return;
  const files = await selectAllIn(fileIds, (chunk, from, to) =>
    db.from("files").select("id").is("deletedAt", null).in("id", chunk).order("id").range(from, to)
  );
  const found = new Set((files as Array<{ id: string }>).map((f) => f.id));
  const missingFile = fileIds.find((id) => !found.has(id));
  if (missingFile) throw notFound(`File not found: ${missingFile}`);
}

// Link lines to the tenant's parts by part number.
//
// A line that names neither a part nor a sub-assembly but carries a part
// number is matched exactly (case-sensitive, like the unique index) against
// the part library, ignoring the trash. An explicit id always wins. Without
// this, a typed or imported line could never leave DRAFT: the release check
// refuses lines that resolve to nothing.
async function resolvePartNumbers(
  db: ScopedDb,
  inputs: BomItemInput[]
): Promise<{ inputs: BomItemInput[]; unmatchedPartNumbers: string[] }> {
  const wanted = (i: BomItemInput) => !i.partId && !i.linkedBomId && !!i.partNumber;
  const numbers = [...new Set(inputs.filter(wanted).map((i) => i.partNumber as string))];
  if (numbers.length === 0) return { inputs, unmatchedPartNumbers: [] };

  const rows = await selectAllIn(numbers, (chunk, from, to) =>
    db
      .from("parts")
      .select("id, partNumber")
      .is("deletedAt", null)
      .in("partNumber", chunk)
      .order("id")
      .range(from, to)
  );
  const idByNumber = new Map(
    (rows as Array<{ id: string; partNumber: string }>).map((r) => [r.partNumber, r.id])
  );
  return {
    inputs: inputs.map((i) =>
      wanted(i) && idByNumber.has(i.partNumber as string)
        ? { ...i, partId: idByNumber.get(i.partNumber as string) }
        : i
    ),
    unmatchedPartNumbers: numbers.filter((n) => !idByNumber.has(n)),
  };
}

// A line whose part is an assembly links to the BOM that builds it. Picked
// from the library, matched by part number from a CSV, or linked on edit:
// the structure follows, rather than the assembly sitting in its parent as
// a leaf with no children and no rolled-up cost.
async function linkAssemblies(
  db: ScopedDb,
  bom: { id: string; partId: string | null },
  inputs: BomItemInput[]
): Promise<BomItemInput[]> {
  const ownPart = inputs.find((i) => bom.partId && i.partId === bom.partId);
  if (ownPart) {
    throw badRequest(
      `${ownPart.partNumber || "That part"} is the part this BOM builds, so it cannot also be one of its lines.`
    );
  }
  const candidates = inputs.filter((i) => i.partId && !i.linkedBomId).map((i) => i.partId);
  const assemblyByPart = await assemblyBomsForParts(db, candidates, bom.id);
  if (assemblyByPart.size === 0) return inputs;
  return inputs.map((i) =>
    i.partId && !i.linkedBomId && assemblyByPart.has(i.partId)
      ? { ...i, linkedBomId: assemblyByPart.get(i.partId) }
      : i
  );
}

// A sub-assembly line also names the part its BOM builds, when the BOM has
// one: an ERP reads a structure by item, and where-used finds the assembly
// part through this line.
async function fillAssemblyParts(db: ScopedDb, inputs: BomItemInput[]): Promise<BomItemInput[]> {
  const linked = inputs.filter((i) => i.linkedBomId && !i.partId).map((i) => i.linkedBomId!);
  if (linked.length === 0) return inputs;
  const rows = await selectAllIn(linked, (chunk, from, to) =>
    db.from("boms").select("id, partId").in("id", chunk).order("id").range(from, to)
  );
  const partByBom = new Map(
    (rows as Array<{ id: string; partId: string | null }>)
      .filter((r) => r.partId)
      .map((r) => [r.id, r.partId!])
  );
  return inputs.map((i) =>
    i.linkedBomId && !i.partId && partByBom.has(i.linkedBomId)
      ? { ...i, partId: partByBom.get(i.linkedBomId) }
      : i
  );
}

// ─── Item numbers ─────────────────────────────────────────────────────────

/** The item numbers already used on this BOM, excluding one line being edited. */
async function usedItemNumbers(db: ScopedDb, bomId: string, exceptItemId?: string) {
  // lint-conventions-allow: child-table-direct-query — read by the bomId the
  // guard resolved through the scoped client.
  //
  // Paged: a line past PostgREST's 1,000-row cap would let its number be
  // used twice, and the next number would collide with it.
  const rows = await selectAll<{ id: string; itemNumber: string | null; sortOrder: number }>(
    (from, to) =>
      db
        .from("bom_items")
        .select("id, itemNumber, sortOrder")
        .eq("bomId", bomId)
        .order("id")
        .range(from, to)
  );
  return {
    numbers: new Set(
      rows.filter((r) => r.id !== exceptItemId && r.itemNumber).map((r) => r.itemNumber as string)
    ),
    nextSortOrder: rows.reduce((max, r) => Math.max(max, (r.sortOrder ?? 0) + 1), 0),
    nextItemNumber: nextItemNumber(rows.map((r) => r.itemNumber)),
  };
}

/** One past the highest numeric item number, padded to three digits. */
function nextItemNumber(existing: readonly (string | null)[]): string {
  const nums = existing.map((n) => parseInt(n ?? "", 10)).filter((n) => !Number.isNaN(n));
  const next = nums.length > 0 ? Math.max(...nums) + 1 : 1;
  return String(next).padStart(3, "0");
}

function refuseDuplicateNumbers(used: Set<string>, incoming: string[]): void {
  const seen = new Set<string>();
  const clashes = new Set<string>();
  for (const n of incoming) {
    if (!n) continue;
    if (used.has(n) || seen.has(n)) clashes.add(n);
    seen.add(n);
  }
  if (clashes.size > 0) {
    const list = [...clashes].slice(0, 5).join(", ");
    throw conflict(
      clashes.size === 1
        ? `Item ${list} is already used on this BOM. Pick another number.`
        : `Item numbers ${list}${clashes.size > 5 ? "…" : ""} are already used on this BOM.`
    );
  }
}

function buildItemRow(bomId: string, body: BomItemInput, now: string) {
  return {
    id: uuid(),
    bomId,
    fileId: body.fileId || null,
    partId: body.partId || null,
    linkedBomId: body.linkedBomId || null,
    itemNumber: body.itemNumber || "",
    partNumber: body.partNumber || null,
    name: body.name || body.partNumber || "",
    description: body.description || null,
    quantity: body.quantity ?? 1,
    unit: body.unit || "EA",
    level: body.level ?? 1,
    material: body.material || null,
    vendor: body.vendor || null,
    unitCost: body.unitCost ?? null,
    sortOrder: body.sortOrder ?? 0,
    createdAt: now,
    updatedAt: now,
  };
}

/** Resolve, link and check a set of incoming lines, ready to write. */
async function prepareLines(
  db: ScopedDb,
  tenantId: string,
  bom: { id: string; partId: string | null },
  raw: BomItemInput[]
): Promise<{ inputs: BomItemInput[]; unmatchedPartNumbers: string[] }> {
  const resolved = await resolvePartNumbers(db, raw);
  let inputs = await linkAssemblies(db, bom, resolved.inputs);
  inputs = await fillAssemblyParts(db, inputs);

  // Cycle check for every sub-assembly link, up front, so one bad row aborts
  // the whole batch instead of landing the rest first.
  const targets = [...new Set(inputs.map((i) => i.linkedBomId).filter((v): v is string => !!v))];
  for (const target of targets) await checkLinkedBomSafe(db, bom.id, target);

  const parts = await fetchPartIdentities(db, inputs);
  await checkLineReferences(db, inputs, parts);

  // A vendor that is the part's primary vendor is not an override: it is the
  // value the line would show anyway, arriving from a re-imported export or a
  // form that echoed it. Stored, it would freeze the vendor on the line.
  const withVendor = inputs.filter((i) => i.partId && i.vendor);
  const facts =
    withVendor.length > 0
      ? await loadPartCostFacts(
          db,
          tenantId,
          withVendor.map((i) => i.partId)
        )
      : new Map();
  return {
    inputs: inputs.map((i) => {
      const filled = applyIdentity(i, i.partId ? parts.get(i.partId) : undefined);
      const primary = i.partId ? facts.get(i.partId)?.primaryVendor : undefined;
      return primary && filled.vendor === primary ? { ...filled, vendor: null } : filled;
    }),
    unmatchedPartNumbers: resolved.unmatchedPartNumbers,
  };
}

// ─── GET ──────────────────────────────────────────────────────────────────

export const GET = withTenant(
  { permission: PERMISSIONS.FILE_VIEW, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const { data: bom } = await db
      .from("boms")
      .select("id, status")
      .eq("id", params.bomId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!bom) throw notFound("BOM not found");

    // A released or obsolete BOM also says what it was released with: the
    // revision each part was at, from the baseline captured at release.
    const baseline = showsAsReleased(bom.status as string)
      ? await loadReleaseBaseline(db, params.bomId)
      : null;

    // The `part:` join fetches *live* identity so the table can prefer it over
    // the line's copy: a renamed or rev-bumped part shows on every BOM at once.
    // lint-conventions-allow: child-table-direct-query — read by a bomId the
    // scoped read above just resolved.
    //
    // Paged (src/lib/paged-query.ts): this is the BOM table, and an unpaged
    // read ends it at line 1,000 with nothing to say so.
    const rows = await selectAll<Record<string, unknown>>((from, to) =>
      db
        .from("bom_items")
        .select(
          "*, file:files!bom_items_fileId_fkey(id, name, partNumber, revision, lifecycleState), part:parts!bom_items_partId_fkey(id, partNumber, name, description, category, revision, lifecycleState, material, unit, unitCost, thumbnailKey), linkedBom:boms!bom_items_linkedBomId_fkey(id, name, revision, status, thumbnailKey, supersededById)"
        )
        .eq("bomId", params.bomId)
        .order("sortOrder")
        .order("id")
        .range(from, to)
    );

    type Linked = ({ thumbnailKey?: string | null } & Record<string, unknown>) | null;

    const [urlByKey, costFacts, latest] = await Promise.all([
      signThumbnailUrls(db.storage, [
        ...rows.map((r) => (r.part as Linked)?.thumbnailKey),
        ...rows.map((r) => (r.linkedBom as Linked)?.thumbnailKey),
      ]),
      loadPartCostFacts(
        db,
        tenantUser.tenantId,
        rows.map((r) => r.partId as string | null)
      ),
      currentRevisionsOf(
        db,
        rows
          .filter((r) => (r.linkedBom as { supersededById?: string | null } | null)?.supersededById)
          .map((r) => r.linkedBomId as string)
      ),
    ]);

    return rows.map((r) => {
      const facts = r.partId ? costFacts.get(r.partId as string) : undefined;
      const cost = resolveLineCost(r.unitCost as number | null, facts);
      const vendor = resolveLineVendor(r.vendor as string | null, facts);
      const linkedBom = r.linkedBom
        ? {
            ...withThumbnailUrl(r.linkedBom as Linked & object, urlByKey),
            /** Set when the linked revision has been superseded: what is current now. */
            latest: latest.get(r.linkedBomId as string) ?? null,
          }
        : null;
      return {
        ...r,
        part: r.part ? withThumbnailUrl(r.part as Linked & object, urlByKey) : null,
        linkedBom,
        /** What one of this line costs, and who says so (lib/bom-line-cost.ts). */
        effectiveUnitCost: cost.unitCost,
        costBasis: cost.costBasis,
        /** The vendor this line shows: its override, else the part's primary vendor. */
        effectiveVendor: vendor.vendor,
        vendorIsOverride: vendor.vendorIsOverride,
        /**
         * The part revision this line was released with. Absent on a BOM that
         * is not released, and on a line the baseline does not hold.
         */
        ...(baseline && baseline.partRevisionByItem.has(r.id as string)
          ? {
              asReleased: {
                partRevision: baseline.partRevisionByItem.get(r.id as string) ?? null,
                snapshotAt: baseline.snapshotAt,
              },
            }
          : {}),
      };
    });
  }
);

// ─── POST ─────────────────────────────────────────────────────────────────

export const POST = withTenant(
  {
    permission: PERMISSIONS.FILE_EDIT,
    params: ParamsSchema,
    // Either shape; which one is decided in `parsePostBody`.
    body: z.record(z.string(), z.unknown()),
  },
  async ({ db, tenantUser, params, body: raw, request }) => {
    const post = parsePostBody(raw);
    const bom = await requireBomMutable(db, tenantUser.tenantId, params.bomId);
    const now = new Date().toISOString();

    if (post.kind === "bulk") {
      if (post.data.items.length === 0) {
        return { items: [], inserted: 0, linked: 0, unmatchedPartNumbers: [] };
      }
      const { inputs, unmatchedPartNumbers } = await prepareLines(
        db,
        tenantUser.tenantId,
        bom,
        post.data.items
      );
      const used = await usedItemNumbers(db, bom.id);
      refuseDuplicateNumbers(
        used.numbers,
        inputs.map((i) => i.itemNumber ?? "")
      );

      const rows = inputs.map((it, index) =>
        buildItemRow(bom.id, { ...it, sortOrder: it.sortOrder ?? used.nextSortOrder + index }, now)
      );
      // lint-conventions-allow: child-table-direct-query — written against the
      // BOM the guard resolved through the scoped client.
      const { data: inserted, error } = await db.from("bom_items").insert(rows).select();
      if (error) throw new Error(error.message);

      const count = inserted?.length ?? 0;
      const linked = rows.filter((r) => r.partId || r.linkedBomId).length;
      const subAssemblies = rows.filter((r) => r.linkedBomId).length;
      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "bom.item.bulk_add",
        entityType: "bom",
        entityId: bom.id,
        details: {
          bomName: bom.name,
          count,
          linked,
          subAssemblies,
          unmatched: unmatchedPartNumbers.length,
        },
      });

      return {
        items: inserted,
        inserted: count,
        /** Lines that point at a part or a sub-assembly. */
        linked,
        /** Of those, lines linked to a sub-assembly's BOM. */
        subAssemblies,
        /** Part numbers no part in this tenant carries; those lines are free text. */
        unmatchedPartNumbers,
      };
    }

    // Single line. A client that retries (a double-click, a dropped
    // connection) sends the same `idempotency-key`, and gets the line it
    // already made instead of a second copy.
    const idempotencyKey = request.headers.get("idempotency-key") || null;
    const existingForKey = async () => {
      if (!idempotencyKey) return null;
      // lint-conventions-allow: child-table-direct-query — scoped by the bomId
      // the guard resolved.
      const { data } = await db
        .from("bom_items")
        .select("*")
        .eq("bomId", bom.id)
        .eq("clientRequestKey", idempotencyKey)
        .maybeSingle();
      return data;
    };
    const replay = await existingForKey();
    if (replay) return replay;

    const { inputs } = await prepareLines(db, tenantUser.tenantId, bom, [post.data]);
    const line = inputs[0];
    const used = await usedItemNumbers(db, bom.id);
    const itemNumber = line.itemNumber?.trim() || used.nextItemNumber;
    refuseDuplicateNumbers(used.numbers, [itemNumber]);

    const row = {
      ...buildItemRow(
        bom.id,
        { ...line, itemNumber, sortOrder: line.sortOrder ?? used.nextSortOrder },
        now
      ),
      clientRequestKey: idempotencyKey,
    };
    // lint-conventions-allow: child-table-direct-query — see above.
    const { data: item, error } = await db.from("bom_items").insert(row).select().single();
    if (error) {
      // Race: the same key landed first from a parallel retry.
      if (error.code === "23505" && idempotencyKey) {
        const raced = await existingForKey();
        if (raced) return raced;
      }
      throw new Error(error.message);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "bom.item.add",
      entityType: "bom",
      entityId: bom.id,
      details: {
        bomName: bom.name,
        itemName: row.name,
        itemNumber: row.itemNumber,
        partId: row.partId,
        linkedBomId: row.linkedBomId,
      },
    });
    return item;
  }
);

// ─── PUT ──────────────────────────────────────────────────────────────────

export const PUT = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: PutBodySchema },
  async ({ db, tenantUser, params, body }) => {
    const { itemId, ...rest } = body;
    const bom = await requireBomMutable(db, tenantUser.tenantId, params.bomId);

    // lint-conventions-allow: child-table-direct-query — scoped by the bomId
    // the guard resolved.
    const { data: current } = await db
      .from("bom_items")
      .select("id, partId, linkedBomId")
      .eq("id", itemId)
      .eq("bomId", bom.id)
      .maybeSingle();
    if (!current) throw notFound("BOM line not found");

    // Linking a line to a part (or to a different one) brings the part's
    // identity with it and, if the part is an assembly, its BOM. The fields
    // the request names explicitly still win.
    let effective: BomItemInput = rest;
    const linkingPart = !!rest.partId && rest.partId !== current.partId;
    if (linkingPart || rest.linkedBomId) {
      // A newly linked part decides the sub-assembly link afresh: the line
      // follows the part, not the BOM it pointed at before.
      const prepared = await prepareLines(db, tenantUser.tenantId, bom, [
        { ...rest, linkedBomId: rest.linkedBomId ?? undefined },
      ]);
      effective = { ...prepared.inputs[0] };
      if (linkingPart && !effective.linkedBomId && current.linkedBomId) {
        effective.linkedBomId = null;
      }
    } else {
      const parts = await fetchPartIdentities(db, [rest]);
      await checkLineReferences(db, [rest], parts);
    }

    if (rest.itemNumber !== undefined) {
      const used = await usedItemNumbers(db, bom.id, itemId);
      refuseDuplicateNumbers(used.numbers, [rest.itemNumber.trim()]);
    }

    const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    const fields = [
      "fileId",
      "partId",
      "linkedBomId",
      "itemNumber",
      "partNumber",
      "name",
      "description",
      "quantity",
      "unit",
      "level",
      "material",
      "vendor",
      "unitCost",
      "sortOrder",
    ] as const;
    for (const field of fields) {
      const value = effective[field];
      if (value !== undefined)
        updates[field] = field === "itemNumber" ? String(value).trim() : value;
    }

    // lint-conventions-allow: child-table-direct-query — scoped by bomId.
    const { data: item, error } = await db
      .from("bom_items")
      .update(updates)
      .eq("id", itemId)
      .eq("bomId", bom.id)
      .select()
      .single();
    if (error) throw new Error(error.message);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "bom.item.update",
      entityType: "bom",
      entityId: bom.id,
      details: {
        bomName: bom.name,
        itemName: item.name,
        itemNumber: item.itemNumber,
        changed: Object.keys(updates).filter((k) => k !== "updatedAt"),
      },
    });
    return item;
  }
);

// ─── DELETE ───────────────────────────────────────────────────────────────

export const DELETE = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: DeleteBodySchema },
  async ({ db, tenantUser, params, body }) => {
    const bom = await requireBomMutable(db, tenantUser.tenantId, params.bomId);

    // lint-conventions-allow: child-table-direct-query — scoped by bomId.
    const { data: existing } = await db
      .from("bom_items")
      .select("name, itemNumber")
      .eq("id", body.itemId)
      .eq("bomId", bom.id)
      .maybeSingle();
    if (!existing) throw notFound("BOM line not found");

    // lint-conventions-allow: child-table-direct-query — scoped by bomId.
    const { error } = await db.from("bom_items").delete().eq("id", body.itemId).eq("bomId", bom.id);
    if (error) throw new Error(error.message);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "bom.item.delete",
      entityType: "bom",
      entityId: bom.id,
      details: { bomName: bom.name, itemName: existing.name, itemNumber: existing.itemNumber },
    });
    return { success: true };
  }
);
