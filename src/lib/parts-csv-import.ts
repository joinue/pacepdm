/**
 * Reading a parts CSV: the column names it accepts, how one row becomes a
 * part, what is worth warning about, and the limits on the file.
 *
 * No database access. `POST /api/parts/import` owns the writes; this is the
 * parsing it does first, kept apart so it can be read and tested without the
 * route. The QuickBooks export has its own reader in `quickbooks-import.ts`.
 */

import { unitCostNotImportedNote } from "@/lib/cost-source";
import { usesReservedLetter } from "@/lib/revision";
import { OBSOLETE_STATE, RELEASED_STATE, WORK_IN_PROGRESS_STATE } from "@/lib/lifecycle-states";

// Header aliases → canonical field name. All headers are lowercased and
// trimmed before lookup. First match wins.
export const HEADER_MAP: Record<string, string> = {
  "part number": "partNumber",
  partnumber: "partNumber",
  pn: "partNumber",
  name: "name",
  description: "description",
  category: "category",
  revision: "revision",
  rev: "revision",
  "lifecycle state": "lifecycleState",
  lifecyclestate: "lifecycleState",
  state: "lifecycleState",
  material: "material",
  weight: "weight",
  "weight unit": "weightUnit",
  weightunit: "weightUnit",
  "unit cost": "unitCost",
  unitcost: "unitCost",
  cost: "unitCost",
  currency: "currency",
  unit: "unit",
  notes: "notes",
};

const VALID_CATEGORIES = new Set([
  "MANUFACTURED",
  "PURCHASED",
  "STANDARD_HARDWARE",
  "RAW_MATERIAL",
  "SUB_ASSEMBLY",
]);

/**
 * One sheet row. Every optional field is null when the sheet has nothing to
 * say about it — the column is absent, or its cell is blank.
 */
interface ParsedRow {
  partNumber: string;
  name: string;
  description: string | null;
  category: string | null;
  revision: string | null;
  lifecycleState: string | null;
  material: string | null;
  weight: number | null;
  weightUnit: string | null;
  unitCost: number | null;
  currency: string | null;
  unit: string | null;
  notes: string | null;
  /** Number cells that had something in them but did not parse. */
  unparsedNumbers: Array<{ column: string; raw: string }>;
  /** The Unit Cost cell as written, blank when the sheet has none. */
  unitCostRaw: string;
}

/**
 * The optional fields an update writes, each only when the row has a value.
 *
 * `revision` and `lifecycleState` are deliberately absent. A part that is
 * already in the PDM has its revision and state set by implementing an ECO
 * (lib/part-lock.ts); re-importing last month's export would otherwise
 * re-letter parts or mark them Released with nobody behind it (AUD-003
 * CHG-4). A new part still arrives with both, which is how an existing
 * library is loaded — see the insert below.
 */
export const UPDATABLE_FIELDS = [
  "description",
  "category",
  "material",
  "weight",
  "weightUnit",
  "unitCost",
  "currency",
  "unit",
  "notes",
] as const satisfies ReadonlyArray<keyof ParsedRow>;

export interface RowResult {
  row: number;
  partNumber: string;
  action: "inserted" | "updated" | "failed";
  error?: string;
  /**
   * The row landed, but something about it is worth a second look. Distinct
   * from `error`, which means the row did not land at all.
   */
  warning?: string;
}

/**
 * Non-fatal observations about a row that is otherwise fine.
 *
 * A number cell that does not parse — `2.5 kg`, `€1.234,50` — is one. It used
 * to become null without a word, which on an update erased the value the part
 * already had. It is now skipped and named here, so the user can see which
 * cell was not taken rather than find a missing cost later.
 *
 * The other is a revision using a letter ASME Y14.35 reserves. The standard
 * excludes I, O, Q, S, X and Z because they misread — I and O as 1 and 0, Q as
 * O, S as 5, Z as 2, and X means experimental.
 *
 * Warned rather than rejected, deliberately. An imported part at revision `S`
 * is a fact about the source system, not a mistake this importer gets to
 * refuse — QuickBooks does not know about Y14.35 and the part exists either
 * way. What it does mean is that `nextRevision` cannot sequence it, so the
 * first person to revise that part will be told to set the revision by hand,
 * and this is where they find out why.
 */
export function warningsFor(
  parsed: ParsedRow,
  updating: boolean,
  costLocked: boolean
): string | undefined {
  const notes: string[] = [];
  if (parsed.revision && usesReservedLetter(parsed.revision)) {
    notes.push(
      `Revision "${parsed.revision}" uses a letter ASME Y14.35 reserves ` +
        `(I, O, Q, S, X, Z). Imported as-is, but it cannot be sequenced — ` +
        `revising this part will ask for the next revision by hand.`
    );
  }
  // Under a locked cost source the cell is not read at all, parseable or not,
  // and the note says so instead of complaining about its format.
  if (costLocked && parsed.unitCostRaw) notes.push(unitCostNotImportedNote(parsed.unitCostRaw));
  // Said plainly, because the sheet looks like it was applied otherwise.
  if (updating && (parsed.revision || parsed.lifecycleState)) {
    const named = [parsed.revision && "Revision", parsed.lifecycleState && "Lifecycle State"]
      .filter(Boolean)
      .join(" and ");
    notes.push(
      `${named} ${parsed.revision && parsed.lifecycleState ? "were" : "was"} not imported: ` +
        `this part is already in the workspace, and those change by implementing an ECO.`
    );
  }
  for (const { column, raw } of parsed.unparsedNumbers) {
    if (costLocked && column === UNIT_COST_COLUMN) continue;
    notes.push(
      `${column} "${raw}" is not a number, so ` +
        (updating ? `the part's existing value was left unchanged.` : `it was left blank.`)
    );
  }
  return notes.length > 0 ? notes.join(" ") : undefined;
}

/** The states a new part may be imported in: the ones `implement_eco` sets. */
export const PART_IMPORT_STATES = [WORK_IN_PROGRESS_STATE, RELEASED_STATE, OBSOLETE_STATE] as const;

/**
 * The canonical spelling of an imported Lifecycle State cell, or null when it
 * names no state a part can be in.
 *
 * The cell used to be stored as written. "released" or "Relased" left a part
 * that had left WIP, so its design fields locked (lib/part-lock.ts), but that
 * `isReleasedState` did not recognise and no state filter found, with only
 * SQL to put it right.
 */
export function canonicalPartState(raw: string): string | null {
  const wanted = raw.trim().toLowerCase();
  return PART_IMPORT_STATES.find((s) => s.toLowerCase() === wanted) ?? null;
}

/** How the Unit Cost column is named in row notes. */
const UNIT_COST_COLUMN = "Unit Cost";

function parseOptionalNumber(value: string): number | null {
  if (!value) return null;
  const n = Number(value.replace(/[$,]/g, ""));
  return Number.isFinite(n) ? n : null;
}

// Map a CSV record (normalized string keys → string values) to a
// typed parts row. Returns a row or an error message — never both.
export function buildRow(
  record: Record<string, string>,
  headerMap: Map<string, string>
): { row: ParsedRow } | { error: string } {
  const field = (name: string): string => {
    // Walk the caller's header map in insertion order so the first
    // matching alias wins — mirrors how HEADER_MAP is declared.
    for (const [header, canonical] of headerMap) {
      if (canonical === name) {
        const v = record[header];
        if (v !== undefined && v !== "") return v;
      }
    }
    return "";
  };

  const partNumber = field("partNumber");
  const name = field("name");
  if (!partNumber) return { error: "Missing Part Number" };
  if (!name) return { error: "Missing Name" };

  // Null when blank, so an update leaves the part's category alone; only an
  // insert falls back to MANUFACTURED.
  const category = field("category").toUpperCase().replace(/\s+/g, "_") || null;
  if (category !== null && !VALID_CATEGORIES.has(category)) {
    return {
      error: `Invalid category "${field("category")}" (allowed: ${Array.from(VALID_CATEGORIES).join(", ")})`,
    };
  }

  // A cell that has something in it but does not parse is recorded rather
  // than collapsed into a blank, so the row can say which one it skipped.
  const unparsedNumbers: ParsedRow["unparsedNumbers"] = [];
  const numberField = (name: string, column: string): number | null => {
    const raw = field(name);
    const n = parseOptionalNumber(raw);
    if (raw && n === null) unparsedNumbers.push({ column, raw });
    return n;
  };

  return {
    row: {
      partNumber,
      name,
      description: field("description") || null,
      category,
      revision: field("revision") || null,
      lifecycleState: field("lifecycleState") || null,
      material: field("material") || null,
      weight: numberField("weight", "Weight"),
      weightUnit: field("weightUnit") || null,
      unitCost: numberField("unitCost", UNIT_COST_COLUMN),
      currency: field("currency") || null,
      unit: field("unit") || null,
      notes: field("notes") || null,
      unparsedNumbers,
      unitCostRaw: field("unitCost"),
    },
  };
}

/**
 * Upper bound on rows parsed from one file.
 *
 * A QuickBooks item export cannot be narrowed on the QuickBooks side — the
 * user gets the whole catalogue or nothing — and PACE's is over 7,000 rows.
 * A cap below that would reject the only file they can actually produce.
 * Writes are bounded far lower and separately: the QuickBooks path only
 * touches parts that already exist here.
 */
export const MAX_ROWS = 20000;

/**
 * Decode CSV bytes, preferring UTF-8 and falling back to Windows-1252.
 *
 * QuickBooks writes Windows-1252. Decoding that as UTF-8 does not throw — it
 * substitutes U+FFFD — so µm becomes "�m" and a part description silently
 * loses the one character that made it meaningful. For a metallography
 * business whose catalogue is full of micron sizes, that is most of the
 * descriptions.
 *
 * `fatal: true` is what makes the UTF-8 attempt a real test rather than a
 * formality: it throws on the first invalid sequence, so a genuine UTF-8 file
 * still decodes as UTF-8 and anything else falls through.
 */
export function decodeCsv(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
