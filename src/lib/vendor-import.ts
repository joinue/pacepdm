import { v4 as uuid } from "uuid";
import type { ScopedDb } from "@/lib/tenant-db";
import { selectAll } from "@/lib/paged-query";
import { normalizeVendorName } from "@/lib/vendors";

/**
 * Loading a vendor list from a CSV (POST /api/vendors/import).
 *
 * The columns are the vendor's own fields, matched by header ignoring case:
 * `name` (required), `website`, `contactName`, `contactEmail`, `contactPhone`,
 * `notes`. Any other column is reported and ignored.
 *
 * **It never overwrites.** A row whose name the tenant already has (matched
 * the way the parts import matches vendors: trimmed, single-spaced, case
 * ignored) only fills that vendor's empty fields. Whatever someone typed in
 * PDM stands; re-running the same file changes nothing. A new name is
 * created.
 */

export const VENDOR_FIELDS = [
  "name",
  "website",
  "contactName",
  "contactEmail",
  "contactPhone",
  "notes",
] as const;
type VendorField = (typeof VENDOR_FIELDS)[number];
type Details = Exclude<VendorField, "name">;

/** Rows per import. A vendor list is hundreds of rows; this stops a wrong file. */
export const MAX_VENDOR_ROWS = 2000;

export interface VendorImportRow {
  /** 1-based, counting the header as row 1, as a spreadsheet shows it. */
  row: number;
  name: string;
  outcome: "created" | "filled" | "unchanged" | "skipped" | "failed";
  /** For filled: which fields. For skipped and failed: why. */
  detail?: string;
}

export interface VendorImportResult {
  created: number;
  filled: number;
  unchanged: number;
  skipped: number;
  failed: number;
  /** Headers in the file that are not vendor fields. */
  ignoredColumns: string[];
  rows: VendorImportRow[];
}

interface ExistingVendor {
  id: string;
  name: string;
  website: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
}

const HEADER_TO_FIELD = new Map<string, VendorField>(
  VENDOR_FIELDS.map((f) => [f.toLowerCase(), f])
);

/**
 * Import parsed CSV records (`parseCsvRecords`: headers lowercased). Throws
 * only when the file cannot be imported at all (no `name` column); a bad row
 * is reported in `rows` and the rest carry on.
 */
export async function importVendors(
  db: ScopedDb,
  headers: string[],
  records: Record<string, string>[],
  now: string = new Date().toISOString()
): Promise<VendorImportResult> {
  if (!headers.includes("name")) {
    throw new Error('The file needs a "name" column: one vendor per row.');
  }
  const ignoredColumns = headers.filter((h) => h && !HEADER_TO_FIELD.has(h));

  // The tenant's vendors, once. Paged: a vendor past the first 1,000 would
  // otherwise be created a second time.
  const existing = await selectAll<ExistingVendor>((from, to) =>
    db
      .from("vendors")
      .select("id, name, website, contactName, contactEmail, contactPhone, notes")
      .order("id")
      .range(from, to)
  );
  const byName = new Map(existing.map((v) => [normalizeVendorName(v.name).toLowerCase(), v]));
  const seenInFile = new Map<string, number>();

  const result: VendorImportResult = {
    created: 0,
    filled: 0,
    unchanged: 0,
    skipped: 0,
    failed: 0,
    ignoredColumns,
    rows: [],
  };
  const report = (r: VendorImportRow) => {
    result[r.outcome]++;
    result.rows.push(r);
  };

  for (let i = 0; i < records.length; i++) {
    const rowNumber = i + 2;
    const rec = records[i];
    const name = normalizeVendorName(rec.name ?? "");
    if (!name) {
      report({ row: rowNumber, name: "", outcome: "skipped", detail: "No name" });
      continue;
    }
    const key = name.toLowerCase();
    const earlier = seenInFile.get(key);
    if (earlier) {
      report({
        row: rowNumber,
        name,
        outcome: "skipped",
        detail: `Same vendor as row ${earlier}`,
      });
      continue;
    }
    seenInFile.set(key, rowNumber);

    const details: Partial<Record<Details, string>> = {};
    for (const field of VENDOR_FIELDS) {
      if (field === "name") continue;
      const value = (rec[field.toLowerCase()] ?? "").trim();
      if (value) details[field] = value;
    }

    const current = byName.get(key);
    try {
      if (current) {
        // Fill only what is empty: an edit made in PDM is never replaced.
        const fill: Partial<Record<Details, string>> = {};
        for (const [field, value] of Object.entries(details) as [Details, string][]) {
          if (!current[field]?.trim()) fill[field] = value;
        }
        const fields = Object.keys(fill);
        if (fields.length === 0) {
          report({ row: rowNumber, name: current.name, outcome: "unchanged" });
          continue;
        }
        const { error } = await db
          .from("vendors")
          .update({ ...fill, updatedAt: now })
          .eq("id", current.id);
        if (error) throw new Error(error.message);
        Object.assign(current, fill);
        report({
          row: rowNumber,
          name: current.name,
          outcome: "filled",
          detail: fields.join(", "),
        });
        continue;
      }

      const id = uuid();
      const { error } = await db.from("vendors").insert({
        id,
        name,
        website: details.website ?? null,
        contactName: details.contactName ?? null,
        contactEmail: details.contactEmail ?? null,
        contactPhone: details.contactPhone ?? null,
        notes: details.notes ?? null,
        createdAt: now,
        updatedAt: now,
      });
      if (error) {
        throw new Error(
          error.code === "23505" ? "A vendor with this name was added meanwhile" : error.message
        );
      }
      byName.set(key, {
        id,
        name,
        website: null,
        contactName: null,
        contactEmail: null,
        contactPhone: null,
        notes: null,
        ...details,
      });
      report({ row: rowNumber, name, outcome: "created" });
    } catch (err) {
      report({
        row: rowNumber,
        name,
        outcome: "failed",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return result;
}
