// Where-used / impact analysis.
//
// Given a part or a file, this module answers "what depends on this?" —
// the core PDM question before any revision. Both entity types produce a
// unified result shape so the UI can render them through one component.
//
// The non-trivial bit is `parentParts` for a part: the assemblies it ends up
// in, however many levels up. Two links carry the structure, and the walk
// follows both (docs/decisions/bom-structure.md):
//
//   boms.partId            the part a BOM builds: the assembly itself
//   bom_items.linkedBomId  a line that is a sub-assembly: the BOM it points to
//
//   part → the BOMs that list it → the part each of those builds (a parent),
//          and the BOMs that carry each of those as a sub-assembly → …
//
// It used to walk `boms.fileId` → `part_files`, a link nothing sets, so a
// part's where-used never reached a single parent assembly. It stops at
// MAX_DEPTH, and a visited set on BOM id and part id ends any cycle.
//
// Every read is paged (src/lib/paged-query.ts). PostgREST stops at 1,000
// rows without an error, so a common part (a fastener on every assembly)
// would otherwise show a where-used list that quietly ends, and the parent
// walk would miss assemblies. A failed read throws rather than reading as
// "used nowhere", which is the one answer this module must never fake.

import type { SupabaseClient } from "@supabase/supabase-js";
import { selectAll, selectAllIn } from "@/lib/paged-query";

/** Maximum depth for transitive parent-assembly walks. */
const MAX_DEPTH = 8;

export interface WhereUsedBom {
  bomId: string;
  bomName: string;
  bomRevision: string;
  bomStatus: string;
  quantity: number;
  unit: string;
  /**
   * A later revision of this BOM has replaced it, or it is obsolete: nobody
   * builds from it. Shown behind a toggle, so the list answers "what is this
   * in today" first.
   */
  superseded?: boolean;
  /** For a file: the linked part that puts the file on this BOM. */
  viaPartNumber?: string;
}

export interface WhereUsedPart {
  partId: string;
  partNumber: string;
  name: string;
  revision: string;
  lifecycleState: string;
  category: string;
  /** Role from part_files (e.g., DRAWING, MODEL_3D). Only set on file→parts linkage. */
  role?: string;
  /** True when this is the primary file for the part. Only set on file→parts linkage. */
  isPrimary?: boolean;
  /** Depth from the source (1 = direct parent, 2 = grandparent, …). Only set on parent-assembly walks. */
  depth?: number;
}

export interface WhereUsedFile {
  fileId: string;
  name: string;
  fileType: string;
  category: string;
  revision: string;
  lifecycleState: string;
  role?: string;
  isPrimary?: boolean;
  /** For the caller to check folder access by; a part is public, its documents are not. */
  folderId?: string | null;
}

export interface WhereUsedEco {
  ecoId: string;
  ecoNumber: string;
  title: string;
  status: string;
  implementedAt: string | null;
  createdAt: string;
  /** Type of change recorded on the eco_item row (ADD / MODIFY / REMOVE / …). */
  changeType?: string | null;
  /** Only populated for parts — reflects the revision bump recorded by the ECO. */
  fromRevision?: string | null;
  toRevision?: string | null;
}

export interface PartWhereUsed {
  /** BOMs that list this part directly as a line item. */
  boms: WhereUsedBom[];
  /** Assembly parts that contain this one, at any depth: the part each parent BOM builds. */
  parentParts: WhereUsedPart[];
  /** Files attached to the part via part_files. */
  linkedFiles: WhereUsedFile[];
  /** ECOs that have touched this part via eco_items (most recent first). */
  ecos: WhereUsedEco[];
}

export interface FileWhereUsed {
  /** BOMs that reference this file as a line item. */
  boms: WhereUsedBom[];
  /** BOMs where this file IS the drawing (i.e. boms.fileId = fileId). */
  representsBoms: WhereUsedBom[];
  /** Parts that have this file attached via part_files. */
  linkedParts: WhereUsedPart[];
  /**
   * BOMs that list one of those parts. A drawing is rarely a BOM line itself;
   * it is "used" wherever the part it documents is.
   */
  partBoms: WhereUsedBom[];
  /** ECOs that have touched this file via eco_items (most recent first). */
  ecos: WhereUsedEco[];
}

// Supabase's joined-row types are loose by design. The helpers below
// accept loose shapes and narrow them before returning — no `any` leaks
// out to callers.
type AnyRow = Record<string, unknown>;
type DbClient = SupabaseClient;

function sortEcosByRecency<T extends { implementedAt: string | null; createdAt: string }>(
  rows: T[]
): T[] {
  // Most recent first. implementedAt wins when set (that's the real
  // "when did this affect production" timestamp); otherwise fall back to
  // the ECO's creation date so drafts still sort chronologically.
  return [...rows].sort((a, b) => {
    const at = a.implementedAt ?? a.createdAt;
    const bt = b.implementedAt ?? b.createdAt;
    return bt.localeCompare(at);
  });
}

/**
 * Resolve every where-used facet for a single part. All four queries
 * run in parallel; the recursive parent-assembly walk is sequential
 * by construction because each level depends on the previous.
 */
export async function getPartWhereUsed(
  db: DbClient,
  tenantId: string,
  partId: string
): Promise<PartWhereUsed> {
  const [bomRows, fileRows, ecoRows] = await Promise.all([
    selectAll<AnyRow>((from, to) =>
      db
        .from("bom_items")
        .select(
          "quantity, unit, bom:boms!bom_items_bomId_fkey(id, name, revision, status, tenantId, deletedAt, supersededById)"
        )
        .eq("partId", partId)
        .order("id")
        .range(from, to)
    ),
    selectAll<AnyRow>((from, to) =>
      db
        .from("part_files")
        .select(
          "role, isPrimary, file:files!part_files_fileId_fkey(id, name, fileType, category, revision, lifecycleState, tenantId, deletedAt, folderId)"
        )
        .eq("partId", partId)
        .order("id")
        .range(from, to)
    ),
    selectAll<AnyRow>((from, to) =>
      db
        .from("eco_items")
        .select(
          "changeType, fromRevision, toRevision, eco:ecos!eco_items_ecoId_fkey(id, ecoNumber, title, status, implementedAt, createdAt, tenantId, deletedAt)"
        )
        .eq("partId", partId)
        .order("id")
        .range(from, to)
    ),
  ]);

  const boms: WhereUsedBom[] = [];
  for (const row of bomRows) {
    const bom = row.bom as {
      id: string;
      name: string;
      revision: string;
      status: string;
      tenantId: string;
      deletedAt: string | null;
    } | null;
    if (!bom || bom.tenantId !== tenantId || bom.deletedAt) continue;
    boms.push({
      bomId: bom.id,
      bomName: bom.name,
      bomRevision: bom.revision,
      bomStatus: bom.status,
      quantity: (row.quantity as number) ?? 0,
      unit: (row.unit as string) ?? "EA",
      superseded: isSuperseded(bom),
    });
  }

  const linkedFiles: WhereUsedFile[] = [];
  for (const row of fileRows) {
    const file = row.file as {
      id: string;
      name: string;
      fileType: string;
      category: string;
      revision: string;
      lifecycleState: string;
      tenantId: string;
      deletedAt: string | null;
    } | null;
    if (!file || file.tenantId !== tenantId || file.deletedAt) continue;
    linkedFiles.push({
      fileId: file.id,
      name: file.name,
      fileType: file.fileType,
      category: file.category,
      revision: file.revision,
      lifecycleState: file.lifecycleState,
      role: (row.role as string) ?? undefined,
      isPrimary: (row.isPrimary as boolean) ?? undefined,
      folderId: (file as { folderId?: string | null }).folderId ?? null,
    });
  }

  const ecos: WhereUsedEco[] = [];
  for (const row of ecoRows) {
    const eco = row.eco as {
      id: string;
      ecoNumber: string;
      title: string;
      status: string;
      implementedAt: string | null;
      createdAt: string;
      tenantId: string;
      deletedAt: string | null;
    } | null;
    if (!eco || eco.tenantId !== tenantId || eco.deletedAt) continue;
    ecos.push({
      ecoId: eco.id,
      ecoNumber: eco.ecoNumber,
      title: eco.title,
      status: eco.status,
      implementedAt: eco.implementedAt,
      createdAt: eco.createdAt,
      changeType: (row.changeType as string | null) ?? null,
      fromRevision: (row.fromRevision as string | null) ?? null,
      toRevision: (row.toRevision as string | null) ?? null,
    });
  }

  const parentParts = await walkParentAssemblies(db, tenantId, partId);

  return {
    boms,
    parentParts,
    linkedFiles,
    ecos: sortEcosByRecency(ecos),
  };
}

/** Nobody builds from a BOM a later revision has replaced, or an obsolete one. */
function isSuperseded(bom: { status?: string | null; supersededById?: string | null }): boolean {
  return !!bom.supersededById || bom.status === "OBSOLETE";
}

/**
 * Breadth-first walk up the assembly tree, a level at a time so each round
 * trip batches every candidate for that level.
 *
 * A level is a set of BOMs. Each one names the assembly it builds
 * (`boms.partId`), which is a parent of the part we started from; and each
 * may itself be a sub-assembly line on other BOMs (`bom_items.linkedBomId`),
 * which are the next level, as are the BOMs that list those parent parts as
 * ordinary lines.
 */
async function walkParentAssemblies(
  db: DbClient,
  tenantId: string,
  startPartId: string
): Promise<WhereUsedPart[]> {
  const seenParts = new Set<string>([startPartId]);
  const seenBoms = new Set<string>();
  const found: WhereUsedPart[] = [];

  const bomsListing = async (column: "partId" | "linkedBomId", ids: string[]) => {
    const rows = await selectAllIn<AnyRow>(ids, (chunk, from, to) =>
      db.from("bom_items").select("id, bomId").in(column, chunk).order("id").range(from, to)
    );
    return rows.map((row) => row.bomId as string).filter((id) => typeof id === "string");
  };

  let frontier = [...new Set(await bomsListing("partId", [startPartId]))];

  for (let depth = 1; depth <= MAX_DEPTH && frontier.length > 0; depth++) {
    for (const id of frontier) seenBoms.add(id);

    const boms = (
      await selectAllIn<AnyRow>(frontier, (chunk, from, to) =>
        db
          .from("boms")
          .select("id, partId, tenantId")
          .in("id", chunk)
          .is("deletedAt", null)
          .order("id")
          .range(from, to)
      )
    ).filter((b) => b.tenantId === tenantId);
    const liveBomIds = boms.map((b) => b.id as string);

    // The assembly each of these BOMs builds.
    const parentIds = [
      ...new Set(
        boms
          .map((b) => b.partId as string | null)
          .filter((id): id is string => typeof id === "string" && !seenParts.has(id))
      ),
    ];
    const parents = await selectAllIn<AnyRow>(parentIds, (chunk, from, to) =>
      db
        .from("parts")
        .select("id, partNumber, name, revision, lifecycleState, category, tenantId, deletedAt")
        .in("id", chunk)
        .order("id")
        .range(from, to)
    );
    const reached: string[] = [];
    for (const part of parents) {
      if (part.tenantId !== tenantId || part.deletedAt) continue;
      seenParts.add(part.id as string);
      reached.push(part.id as string);
      found.push({
        partId: part.id as string,
        partNumber: part.partNumber as string,
        name: part.name as string,
        revision: part.revision as string,
        lifecycleState: part.lifecycleState as string,
        category: part.category as string,
        depth,
      });
    }

    // One level up: BOMs that carry these as sub-assemblies, and BOMs that
    // list the assemblies just found as ordinary lines.
    const [bySubAssembly, byPart] = await Promise.all([
      bomsListing("linkedBomId", liveBomIds),
      bomsListing("partId", reached),
    ]);
    frontier = [...new Set([...bySubAssembly, ...byPart])].filter((id) => !seenBoms.has(id));
  }

  return found;
}

/**
 * Resolve every where-used facet for a single file. Unlike parts, the
 * walk is flat — one layer of each relationship is sufficient because
 * a file isn't itself a "container" in the same way an assembly part is.
 */
export async function getFileWhereUsed(
  db: DbClient,
  tenantId: string,
  fileId: string
): Promise<FileWhereUsed> {
  const [bomItemRows, representsRows, partRows, ecoRows] = await Promise.all([
    selectAll<AnyRow>((from, to) =>
      db
        .from("bom_items")
        .select(
          "quantity, unit, bom:boms!bom_items_bomId_fkey(id, name, revision, status, tenantId, deletedAt)"
        )
        .eq("fileId", fileId)
        .order("id")
        .range(from, to)
    ),
    // Files that ARE the drawing the BOM is attached to — boms.fileId.
    // This is a qualitatively different signal ("this file represents
    // that BOM") so we surface it as a separate list in the UI.
    selectAll<AnyRow>((from, to) =>
      db
        .from("boms")
        .select("id, name, revision, status, tenantId")
        .eq("fileId", fileId)
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
    ),
    selectAll<AnyRow>((from, to) =>
      db
        .from("part_files")
        .select(
          "role, isPrimary, part:parts!part_files_partId_fkey(id, partNumber, name, revision, lifecycleState, category, tenantId, deletedAt)"
        )
        .eq("fileId", fileId)
        .order("id")
        .range(from, to)
    ),
    selectAll<AnyRow>((from, to) =>
      db
        .from("eco_items")
        .select(
          "changeType, eco:ecos!eco_items_ecoId_fkey(id, ecoNumber, title, status, implementedAt, createdAt, tenantId, deletedAt)"
        )
        .eq("fileId", fileId)
        .order("id")
        .range(from, to)
    ),
  ]);

  const boms: WhereUsedBom[] = [];
  for (const row of bomItemRows) {
    const bom = row.bom as {
      id: string;
      name: string;
      revision: string;
      status: string;
      tenantId: string;
      deletedAt: string | null;
    } | null;
    if (!bom || bom.tenantId !== tenantId || bom.deletedAt) continue;
    boms.push({
      bomId: bom.id,
      bomName: bom.name,
      bomRevision: bom.revision,
      bomStatus: bom.status,
      quantity: (row.quantity as number) ?? 0,
      unit: (row.unit as string) ?? "EA",
    });
  }

  const representsBoms: WhereUsedBom[] = [];
  for (const row of representsRows) {
    if ((row.tenantId as string) !== tenantId) continue;
    representsBoms.push({
      bomId: row.id as string,
      bomName: row.name as string,
      bomRevision: row.revision as string,
      bomStatus: row.status as string,
      // No line-item quantity applies here — the file represents the
      // whole BOM, not a line. Use 1 EA so the shared UI can render
      // the row without branching on a separate shape.
      quantity: 1,
      unit: "EA",
    });
  }

  const linkedParts: WhereUsedPart[] = [];
  for (const row of partRows) {
    const part = row.part as {
      id: string;
      partNumber: string;
      name: string;
      revision: string;
      lifecycleState: string;
      category: string;
      tenantId: string;
      deletedAt: string | null;
    } | null;
    if (!part || part.tenantId !== tenantId || part.deletedAt) continue;
    linkedParts.push({
      partId: part.id,
      partNumber: part.partNumber,
      name: part.name,
      revision: part.revision,
      lifecycleState: part.lifecycleState,
      category: part.category,
      role: (row.role as string) ?? undefined,
      isPrimary: (row.isPrimary as boolean) ?? undefined,
    });
  }

  const ecos: WhereUsedEco[] = [];
  for (const row of ecoRows) {
    const eco = row.eco as {
      id: string;
      ecoNumber: string;
      title: string;
      status: string;
      implementedAt: string | null;
      createdAt: string;
      tenantId: string;
      deletedAt: string | null;
    } | null;
    if (!eco || eco.tenantId !== tenantId || eco.deletedAt) continue;
    ecos.push({
      ecoId: eco.id,
      ecoNumber: eco.ecoNumber,
      title: eco.title,
      status: eco.status,
      implementedAt: eco.implementedAt,
      createdAt: eco.createdAt,
      changeType: (row.changeType as string | null) ?? null,
    });
  }

  // The BOMs the file's parts are on. A drawing is rarely a BOM line itself:
  // it is used wherever the part it documents is used.
  const partNumberById = new Map(linkedParts.map((p) => [p.partId, p.partNumber]));
  const partLines = await selectAllIn<AnyRow>([...partNumberById.keys()], (chunk, from, to) =>
    db
      .from("bom_items")
      .select(
        "id, partId, quantity, unit, bom:boms!bom_items_bomId_fkey(id, name, revision, status, tenantId, deletedAt, supersededById)"
      )
      .in("partId", chunk)
      .order("id")
      .range(from, to)
  );
  const partBoms: WhereUsedBom[] = [];
  for (const row of partLines) {
    const bom = row.bom as {
      id: string;
      name: string;
      revision: string;
      status: string;
      tenantId: string;
      deletedAt: string | null;
      supersededById?: string | null;
    } | null;
    if (!bom || bom.tenantId !== tenantId || bom.deletedAt) continue;
    partBoms.push({
      bomId: bom.id,
      bomName: bom.name,
      bomRevision: bom.revision,
      bomStatus: bom.status,
      quantity: (row.quantity as number) ?? 0,
      unit: (row.unit as string) ?? "EA",
      superseded: isSuperseded(bom),
      viaPartNumber: partNumberById.get(row.partId as string),
    });
  }

  return {
    boms,
    representsBoms,
    linkedParts,
    partBoms,
    ecos: sortEcosByRecency(ecos),
  };
}
