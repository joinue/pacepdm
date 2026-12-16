// Types for the BOMs page and its sub-components.
//
// Kept in a separate file so the page component, dialogs, and list
// rendering can all import the same shapes without re-declaring them.

export interface BOM {
  id: string;
  name: string;
  revision: string;
  status: string;
  createdAt: string;
  /**
   * BOMs that reference this one as a sub-assembly, derived by the list
   * endpoint from `bom_items.linkedBomId`. Empty means top-level. Absent on
   * responses from endpoints other than `GET /api/boms` — treat undefined as
   * "unknown", not as "top-level".
   */
  usedIn?: { id: string; name: string }[];
  /**
   * Set when this BOM has no parents but some line references a name that
   * differs from it only in punctuation or case — i.e. a sub-assembly link
   * broken by a typo. Holds the misspelt reference as written.
   */
  orphanHint?: string | null;
  /** The part this BOM describes, if it has been linked to one. */
  part?: { id: string; partNumber: string; isEndItem: boolean } | null;
  /**
   * Signed URL for the BOM's image, valid for a few minutes. Null when none has
   * been uploaded. The storage key never reaches the client — see
   * `src/lib/thumbnails.ts`.
   */
  thumbnailUrl?: string | null;
  /**
   * Declared on the part, never derived from structure: this BOM describes
   * something sold or shipped on its own. Orthogonal to `usedIn` — a
   * sub-assembly you also sell as a spare is both nested and an end item.
   * See docs/decisions/bom-structure.md.
   */
  isEndItem?: boolean;
  /** The revision this one was created from, if it was revised into being. */
  previousRevisionId?: string | null;
  /** Set on a retired revision once its successor is released. */
  supersededById?: string | null;
  /**
   * The next revision, being drafted while this one stays in effect. The list
   * shows it on this row rather than as a second BOM of the same name.
   */
  pendingRevision?: { id: string; revision: string; status: string } | null;
  /** Set on a pending revision: the id of the revision still in effect. */
  pendingOf?: string | null;
}

export interface BOMItem {
  id: string;
  itemNumber: string;
  partNumber: string | null;
  name: string;
  description: string | null;
  quantity: number;
  unit: string;
  level: number;
  parentItemId: string | null;
  material: string | null;
  /** A vendor typed on this line, overriding the part's primary vendor. */
  vendor: string | null;
  /** A cost typed on this line, overriding the part's. Null means "use the part's". */
  unitCost: number | null;
  /**
   * What one of this line costs, resolved on the server the one way every
   * screen resolves it (lib/bom-line-cost.ts): the override, else the part's
   * cost, else its estimate. Read this, never `unitCost`, to show or sum.
   */
  effectiveUnitCost: number | null;
  /** Where `effectiveUnitCost` came from: "line" (override), "part", "estimate", or null. */
  costBasis: "line" | "part" | "estimate" | null;
  /** The vendor the line shows: its override, else the part's primary vendor. */
  effectiveVendor: string | null;
  vendorIsOverride: boolean;
  sortOrder: number;
  partId: string | null;
  linkedBomId: string | null;
  /**
   * Configure-to-order group ("Voltage") when this line is one variant of a
   * set, null for the ordinary always-included lines. A BOM carries every
   * variant; exactly one ships. Excluded from base-configuration rollup
   * totals — see `src/lib/bom-rollup.ts`.
   */
  optionGroup: string | null;
  optionPrompt: string | null;
  file: {
    id: string;
    name: string;
    partNumber: string | null;
    revision: string;
    lifecycleState: string;
  } | null;
  // Live snapshot of the linked part. When non-null, the BOM items table
  // prefers these fields over the per-row snapshot columns — so renaming
  // a part or releasing a new revision shows up immediately on every BOM
  // that references it (no backfill required).
  part: {
    id: string;
    partNumber: string;
    name: string;
    description: string | null;
    category: string;
    revision: string;
    lifecycleState: string;
    material: string | null;
    unit: string;
    unitCost: number | null;
    thumbnailUrl: string | null;
  } | null;
  /**
   * On a released or obsolete BOM: the part revision this line was released
   * with, from the baseline captured then. `part.revision` is what the part
   * is at now, which may have moved since.
   */
  asReleased?: { partRevision: string | null; snapshotAt: string };
  linkedBom: {
    id: string;
    name: string;
    revision: string;
    status: string;
    thumbnailUrl: string | null;
    /**
     * Set when the linked revision has been superseded: the revision in
     * effect now. A released parent stays on what it was released with; an
     * editable one is offered the newer revision.
     */
    latest: { id: string; revision: string; status: string } | null;
  } | null;
}

export interface FileSearchResult {
  id: string;
  name: string;
  partNumber: string | null;
  category: string;
  lifecycleState: string;
}

export interface PartSearchResult {
  id: string;
  partNumber: string;
  name: string;
  category: string;
  revision?: string;
  /** Released or not: what someone adding it to a BOM needs to see. */
  lifecycleState?: string;
  unitCost: number | null;
  estimatedCost?: number | null;
  thumbnailUrl: string | null;
}

/**
 * Shape returned by the `/api/boms/compare` endpoint. Two BOMs in, a
 * structured diff out: per-item changes plus aggregate counts and the
 * total-cost delta.
 */
export interface CompareResult {
  bomA: { name: string; revision: string; itemCount: number; totalCost: number };
  bomB: { name: string; revision: string; itemCount: number; totalCost: number };
  changes: { type: string; itemNumber: string; name: string; diffs: string[] }[];
  summary: { added: number; removed: number; changed: number; unchanged: number };
}

/**
 * Form fields for the Add Item dialog. Strings (not numbers) so the inputs
 * stay controlled even when temporarily empty during editing. `unitCost` and
 * `vendor` are overrides: left empty, the line shows the part's, live.
 */
export interface NewItemForm {
  itemNumber: string;
  partNumber: string;
  name: string;
  quantity: string;
  unit: string;
  material: string;
  vendor: string;
  unitCost: string;
  description: string;
}

export const EMPTY_NEW_ITEM: NewItemForm = {
  itemNumber: "",
  partNumber: "",
  name: "",
  quantity: "1",
  unit: "EA",
  material: "",
  vendor: "",
  unitCost: "",
  description: "",
};
