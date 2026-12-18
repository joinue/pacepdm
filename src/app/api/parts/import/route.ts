import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { withTenant, serverError, failureFromPostgres, type TenantUser } from "@/lib/api-route";
import { log } from "@/lib/log";
import type { ScopedDb } from "@/lib/tenant-db";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit, logAuditMany, type AuditEntry } from "@/lib/audit";
import { fieldChanges } from "@/lib/audit-changes";
import { getCostSource } from "@/lib/cost-source";
import { advanceSequencePastNumbers, readPartNumberSettings } from "@/lib/parts";
import { sideEffect } from "@/lib/notifications";
import { parseCsvRecords } from "@/lib/csv";
import { createVendorResolver, normalizeVendorName } from "@/lib/vendors";
import {
  looksLikeQuickBooksExport,
  parseQuickBooksExport,
  groupByPartNumber,
  chooseRowForPart,
  isUnapplied,
  looksLikeNumberingCollision,
} from "@/lib/quickbooks-import";
import {
  HEADER_MAP,
  UPDATABLE_FIELDS,
  warningsFor,
  buildRow,
  MAX_ROWS,
  decodeCsv,
  canonicalPartState,
  PART_IMPORT_STATES,
} from "../../../../lib/parts-csv-import";
import { WORK_IN_PROGRESS_STATE } from "@/lib/lifecycle-states";
import type { RowResult } from "../../../../lib/parts-csv-import";

/**
 * POST /api/parts/import
 *
 * Accepts a CSV body and upserts parts by `partNumber`: rows whose
 * partNumber already exists in the tenant are UPDATED, new ones are
 * INSERTED. Returns a per-row result so the UI can show exactly which
 * rows failed and why — the single most common pain point when
 * migrating spreadsheets into a PDM.
 *
 * The request body is the raw CSV as text (Content-Type: text/csv) or
 * as a FormData field `file`. Header names are normalized (lowercased,
 * trimmed) and matched against the column map below. Extra columns are
 * ignored. partNumber and name are required. A new part takes the
 * defaults for anything else the sheet leaves out; an existing part keeps
 * whatever the sheet leaves out or leaves blank — see the update below.
 *
 * We intentionally do NOT wrap the import in a transaction. A 500-row
 * spreadsheet with 3 bad rows should land the 497 good ones and
 * surface the 3 for fixing — that's how users actually fix dirty data.
 */

/**
 * Point a part at the vendor QuickBooks calls its preferred one.
 *
 * Returns a note when the link could not be made, and null when there was
 * nothing to do or it worked. The note is a **warning** rather than an error
 * on purpose: the part's own cost and description have already been written by
 * the time this runs, so the row landed — the vendor is the part of it that
 * did not.
 *
 * This used to write `vendorName` and no `vendorId`. `vendorId` has been NOT
 * NULL with a RESTRICT foreign key since migration 009, so every one of those
 * inserts was rejected with 23502 — and because the result was never bound,
 * the row was still reported as `updated` and the import looked clean. The
 * vendor column of a QuickBooks export is one of the three things this import
 * exists to bring across, and none of it had ever landed.
 */
async function linkPreferredVendor(
  db: ScopedDb,
  vendors: ReturnType<typeof createVendorResolver>,
  partId: string,
  rawVendorName: string,
  unitCost: number | null,
  now: string
): Promise<string | null> {
  let vendorId: string | null;
  const vendorName = normalizeVendorName(rawVendorName);
  try {
    vendorId = await vendors.resolve(rawVendorName, now);
  } catch (err) {
    // The part itself was saved; only the vendor link was not.
    const known = rowFailure(err, { partId }, null);
    return `Preferred vendor "${vendorName}" could not be recorded${known ? `: ${known}` : "."}`;
  }
  if (!vendorId) return null;

  // lint-conventions-allow: child-table-direct-query — part_vendors has no
  // tenantId; the parent part was resolved through a tenant-filtered query
  // above, so partId is already known to belong to this tenant, and vendorId
  // came from the tenant-scoped resolver.
  const { data: link } = await db
    .from("part_vendors")
    .select("id")
    .eq("partId", partId)
    .eq("vendorId", vendorId)
    .maybeSingle();

  // An existing link is left exactly as it is. Re-running the import is safe,
  // and a price or a primary flag somebody set by hand is not this importer's
  // to overwrite.
  if (link) return null;

  const linkId = uuid();
  // lint-conventions-allow: child-table-direct-query — same parent as the
  // lookup directly above.
  const { error } = await db.from("part_vendors").insert({
    id: linkId,
    partId,
    vendorId,
    // The legacy free-text column, kept in sync until migration 010 drops it.
    vendorName,
    unitCost,
    currency: "USD",
    isPrimary: true,
    createdAt: now,
    updatedAt: now,
  });

  if (error) {
    return `Preferred vendor "${vendorName}" could not be linked: ${error.message}`;
  }

  // A part has at most one primary vendor — `/api/boms/[bomId]/items` keys its
  // primary-cost lookup by partId and would otherwise pick one of two
  // arbitrarily. Demote after inserting, not before: doing it first leaves the
  // part with no primary at all if the insert then fails.
  //
  // The ERP's preferred vendor wins over one set here, which is the same
  // ownership split cost follows → docs/decisions/erp-ownership.md.
  // lint-conventions-allow: child-table-direct-query — same parent again.
  const { error: demoteError } = await db
    .from("part_vendors")
    .update({ isPrimary: false, updatedAt: now })
    .eq("partId", partId)
    .neq("id", linkId);

  if (demoteError) {
    return `Vendor "${vendorName}" was linked, but an earlier primary vendor on this part could not be demoted: ${demoteError.message}`;
  }

  return null;
}

/**
 * Import a raw QuickBooks item export.
 *
 * **Update-only, and that is the design rather than a limitation.** The export
 * holds every item the business sells or consumes — 6,000+ part numbers
 * against a parts library of a few hundred. Inserting them all would bury the
 * engineering library in consumables and sales items. Since QuickBooks will
 * not filter the export, the filter is "parts this PDM already knows about",
 * which is exactly the set the BOM import created.
 *
 * So a part appears here because a BOM references it. Enriching those with
 * cost, description and vendor is the whole job; anything else in the file is
 * counted and ignored.
 */
async function importFromQuickBooks(
  db: ScopedDb,
  tenantUser: TenantUser,
  records: Array<Record<string, string>>
) {
  const { rows: parsed, skipped } = parseQuickBooksExport(records);
  const groups = groupByPartNumber(parsed);

  // Read the tenant's own parts rather than querying by 6,000 part numbers.
  // A `.in()` filter with that many values produces a URL PostgREST refuses,
  // and the library is inherently the smaller side of this join.
  //
  // Ordered, because `.range()` pages over whatever order Postgres returns and
  // without an ORDER BY that order is not stable between requests — pages can
  // overlap and skip parts, which would then be reported as notInLibrary.
  const existing = new Map<
    string,
    {
      id: string;
      partNumber: string;
      revision: string | null;
      name: string;
      description: string | null;
      unitCost: number | null;
      weight: number | null;
      externalId: string | null;
    }
  >();
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db
      .from("parts")
      .select("id, partNumber, revision, name, description, unitCost, weight, externalId")
      .eq("tenantId", tenantUser.tenantId)
      .is("deletedAt", null)
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const p of data ?? []) existing.set(p.partNumber as string, p as never);
    if (!data || data.length < PAGE) break;
  }

  const now = new Date().toISOString();
  const vendors = createVendorResolver(db);
  const results: RowResult[] = [];
  // One row per part changed, so each part's own history shows the import.
  const partAudits: AuditEntry[] = [];
  let updated = 0;
  let failed = 0;
  let warned = 0;
  let notInLibrary = 0;

  for (const [partNumber, candidates] of groups) {
    const part = existing.get(partNumber);
    if (!part) {
      notInLibrary++;
      continue;
    }

    const chosen = chooseRowForPart(candidates, part.revision);
    if (!chosen) continue;

    const notes: string[] = [];
    if (chosen.warning) notes.push(chosen.warning);

    // Two components sharing a number is not something an importer may
    // resolve — picking one would put the wrong description and vendor on a
    // part a BOM already references.
    if (candidates.length > 1 && looksLikeNumberingCollision(candidates)) {
      notes.push(
        `The QuickBooks entries describe different things (` +
          candidates.map((c) => `${c.leaf}: "${c.description ?? "—"}"`).join("; ") +
          `). This may be two parts sharing a number rather than revisions of one.`
      );
    }

    if (isUnapplied(chosen, part.revision)) {
      results.push({
        row: chosen.row.sourceRow,
        partNumber,
        action: "failed",
        error: notes.join(" "),
      });
      failed++;
      continue;
    }

    const row = chosen.row;
    const updates: Record<string, unknown> = { updatedAt: now };
    // Not gated on a LOCKED cost source, unlike the generic path: this file is
    // the accounting system's own item export, which is the source a locked
    // `unitCost` defers to — see docs/decisions/erp-ownership.md.
    if (row.unitCost !== null) updates.unitCost = row.unitCost;
    if (row.description) updates.description = row.description;
    if (row.weight !== null) updates.weight = row.weight;
    // The ERP's own identifier for this exact revision. See
    // docs/decisions/erp-ownership.md — the systems join on this, never on
    // part number, because the part number no longer matches after the split.
    updates.externalId = row.leaf;
    // Only replace a placeholder name. The BOM importer sets name = part
    // number when it has nothing better; a name somebody curated is left
    // alone.
    if (part.name === part.partNumber && row.description) updates.name = row.description;

    const { error } = await db.from("parts").update(updates).eq("id", part.id);
    if (error) {
      results.push({ row: row.sourceRow, partNumber, action: "failed", error: error.message });
      failed++;
      continue;
    }
    const changes = fieldChanges(part, updates, [
      "name",
      "description",
      "unitCost",
      "weight",
      "externalId",
    ]);
    if (Object.keys(changes).length > 0) {
      partAudits.push({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "part.update",
        entityType: "part",
        entityId: part.id,
        details: { partNumber, changes, source: "quickbooks import" },
      });
    }

    if (row.vendor) {
      const note = await linkPreferredVendor(db, vendors, part.id, row.vendor, row.unitCost, now);
      if (note) notes.push(note);
    }

    const warning = notes.length > 0 ? notes.join(" ") : undefined;
    if (warning) warned++;
    results.push({ row: row.sourceRow, partNumber, action: "updated", warning });
    updated++;
  }

  await logAuditMany(partAudits);
  await logAudit({
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    action: "parts.import",
    entityType: "part",
    entityId: "bulk",
    details: {
      source: "quickbooks",
      updated,
      failed,
      warned,
      notInLibrary,
      vendorsCreated: vendors.created,
      rows: records.length,
    },
  });

  return NextResponse.json({
    source: "quickbooks",
    inserted: 0,
    updated,
    failed,
    warned,
    /**
     * Vendors this import brought into existence. The export names a preferred
     * vendor per item and most of them are not in the vendor list yet, so an
     * import that creates thirty of them should say so rather than leaving
     * them to be found later.
     */
    vendorsCreated: vendors.created,
    /** Rows that are parts but name something this PDM does not carry. */
    notInLibrary,
    /** Rows that were never parts — services, sales tax items, inactive. */
    notParts: skipped.length,
    total: records.length,
    results,
  });
}

/**
 * Converted to `withTenant` while adding the QuickBooks path.
 *
 * No body schema is declared, deliberately: the wrapper only parses a body
 * when one is, and this route takes raw CSV bytes or a FormData file rather
 * than JSON. `FILE_EDIT` is the same permission the UI paths use — import is
 * not a lower bar.
 */

/**
 * What the import report says about a row that failed. A Postgres error the
 * file can cause (a duplicate, a bad value) reads as such; anything else as a
 * row that could not be saved. The database's own text, with its table and
 * constraint names, goes to the log, never into the report.
 */
function rowFailure(err: unknown, context: Record<string, unknown>): string;
function rowFailure(err: unknown, context: Record<string, unknown>, otherwise: null): string | null;
function rowFailure(
  err: unknown,
  context: Record<string, unknown>,
  otherwise: string | null = "This row could not be saved."
): string | null {
  log.warn("[parts/import] row failed", {
    ...context,
    detail:
      err instanceof Error ? err.message : String((err as { message?: unknown })?.message ?? err),
  });
  return failureFromPostgres(err)?.message ?? otherwise;
}

export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT },
  async ({ db, tenantUser, request }) => {
    // Accept either a raw text/csv body or a multipart/form-data with
    // a `file` field — the UI uses FormData but curl scripts and tools
    // like Insomnia prefer raw bodies.
    let csvText: string;
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing file field" }, { status: 400 });
      }
      csvText = decodeCsv(await file.arrayBuffer());
    } else {
      csvText = decodeCsv(await request.arrayBuffer());
    }

    if (!csvText.trim()) {
      return NextResponse.json({ error: "Empty CSV" }, { status: 400 });
    }

    const { headers, rows } = parseCsvRecords(csvText);
    if (headers.length === 0 || rows.length === 0) {
      return NextResponse.json({ error: "CSV has no data rows" }, { status: 400 });
    }

    // Cap imports to keep a runaway paste job from hammering the DB.
    //
    // Raised from 1000 because a QuickBooks item export cannot be filtered on
    // the QuickBooks side — you get the entire catalogue or nothing, and PACE's
    // is over 7,000 rows covering consumables, services and every machine. A
    // cap below that would reject the only file the user can actually produce.
    //
    // The number of *writes* is bounded separately and much lower: the
    // QuickBooks path only touches parts that already exist here, so 7,000 rows
    // resolve to a few hundred updates at most.
    if (rows.length > MAX_ROWS) {
      return NextResponse.json(
        { error: `Too many rows (${rows.length}). Maximum is ${MAX_ROWS} per import.` },
        { status: 400 }
      );
    }

    // A QuickBooks export is a different shape from our own template and needs
    // its own reader — see src/lib/quickbooks-import.ts for the six things
    // about that file which are not guessable from its header row.
    if (looksLikeQuickBooksExport(headers)) {
      return await importFromQuickBooks(db, tenantUser, rows);
    }

    // Build the header→canonical map once per import. Unknown headers
    // are silently skipped; we keep them in the parsed record so the
    // error messages can reference them if needed.
    const headerMap = new Map<string, string>();
    for (const h of headers) {
      const canonical = HEADER_MAP[h];
      if (canonical) headerMap.set(h, canonical);
    }

    if (!Array.from(headerMap.values()).includes("partNumber")) {
      return NextResponse.json({ error: "CSV must include a Part Number column" }, { status: 400 });
    }
    if (!Array.from(headerMap.values()).includes("name")) {
      return NextResponse.json({ error: "CSV must include a Name column" }, { status: 400 });
    }

    // Fetch every existing part in this tenant that matches any
    // incoming partNumber. We use this to decide insert vs update per row.
    const incomingPartNumbers = Array.from(
      new Set(
        rows
          .map((r) => {
            for (const [header, canonical] of headerMap) {
              if (canonical === "partNumber") {
                const v = r[header];
                if (v) return v.trim();
              }
            }
            return null;
          })
          .filter((v): v is string => !!v)
      )
    );

    // Each existing part as it stood, to record what the import changed on it.
    const existingById = new Map<string, Record<string, unknown> & { id: string }>();
    // In chunks, and a failed lookup fails the import. This was one `.in()`
    // over every part number with its error discarded. PostgREST caps a
    // response at 1,000 rows, so re-importing a larger sheet sent every
    // existing part past the cap down the insert path to fail on the unique
    // index — and a long enough `.in()` list is a URL the gateway refuses.
    // Part numbers are unique per tenant, so a chunk can never return more
    // rows than it has part numbers, which keeps each one under the cap.
    const LOOKUP_CHUNK = 100;
    for (let i = 0; i < incomingPartNumbers.length; i += LOOKUP_CHUNK) {
      // Includes soft-deleted parts on purpose. parts_tenantId_partNumber_key
      // is a plain unique index, so a deleted part still owns its part
      // number; treating it as absent would send the row down the insert
      // path and fail it with a 23505 the importer can't recover from.
      // Matching it means a re-import revives the row instead.
      // lint-conventions-allow: unpaged-read — bounded by construction: one chunk of
      // LOOKUP_CHUNK (100) part numbers, each unique in the tenant, so at most 100 rows.
      const { data: existing, error } = await db
        .from("parts")
        .select(`id, partNumber, name, deletedAt, ${UPDATABLE_FIELDS.join(", ")}`)
        .eq("tenantId", tenantUser.tenantId)
        .in("partNumber", incomingPartNumbers.slice(i, i + LOOKUP_CHUNK));
      if (error) {
        throw serverError(
          "Could not look up the parts that already exist, so nothing was imported.",
          error
        );
      }
      for (const row of (existing ?? []) as unknown as (Record<string, unknown> & {
        id: string;
        partNumber: string;
      })[]) {
        existingById.set(row.partNumber, row);
      }
    }

    // `unitCost` belongs to the connected cost system once the tenant locks it
    // (lib/cost-source.ts). This import used to write it regardless, so a
    // spreadsheet could overwrite every figure Finance relies on — the one
    // thing the lock exists to prevent. The column is now left unwritten and
    // each row that carried a value says so.
    const costLocked = (await getCostSource(db, tenantUser.tenantId)) === "LOCKED";
    let costsNotImported = 0;
    const insertedNumbers: string[] = [];

    const now = new Date().toISOString();
    const results: RowResult[] = [];
    // One row per part created or changed, so each part's own history shows
    // the import rather than only a count on the workspace log (AUD-3).
    const partAudits: AuditEntry[] = [];
    let inserted = 0;
    let updated = 0;
    let failed = 0;
    let warned = 0;
    // New parts that came in past WIP, by state: no ECO stands behind them,
    // so the audit row says how many and who.
    const importedStates: Record<string, number> = {};

    // Process rows sequentially. Parallelizing would be faster but
    // would fight the per-row error reporting (we want a stable order
    // in the response) and risk unique-constraint races between rows
    // that insert the same partNumber.
    for (let i = 0; i < rows.length; i++) {
      const rowNumber = i + 2; // +2 for header and 1-based rows
      const built = buildRow(rows[i], headerMap);
      if ("error" in built) {
        results.push({
          row: rowNumber,
          partNumber: rows[i]["part number"] || rows[i]["partnumber"] || "",
          action: "failed",
          error: built.error,
        });
        failed++;
        continue;
      }

      const parsed = built.row;
      const existing = existingById.get(parsed.partNumber);

      // A new part takes the sheet's state, so it must be one a part can be
      // in. An existing part ignores the column (warningsFor says so).
      const state = parsed.lifecycleState ? canonicalPartState(parsed.lifecycleState) : null;
      if (!existing && parsed.lifecycleState && !state) {
        results.push({
          row: rowNumber,
          partNumber: parsed.partNumber,
          action: "failed",
          error: `Lifecycle State "${parsed.lifecycleState}" is not a part state. Use ${PART_IMPORT_STATES.join(", ")}, or leave it blank for WIP.`,
        });
        failed++;
        continue;
      }
      const warning = warningsFor(parsed, !!existing, costLocked);
      if (warning) warned++;
      const costWithheld = costLocked && !!parsed.unitCostRaw;

      try {
        if (existing) {
          const changes: Record<string, unknown> = {
            name: parsed.name,
            updatedAt: now,
            // Re-importing a part number that was soft-deleted brings it
            // back, rather than updating a row the user can't see.
            deletedAt: null,
          };
          // An import never erases a value. A column the sheet does not have
          // is not written, and neither is a blank cell in one it does: a
          // spreadsheet cannot tell "clear this" from "nothing to say", and
          // reading it as the first wiped every description and cost in the
          // library whenever someone re-imported a sheet of a few columns.
          // An unparseable number is null here too, so it is skipped and
          // warned about rather than written.
          for (const key of UPDATABLE_FIELDS) {
            if (key === "unitCost" && costLocked) continue;
            if (parsed[key] !== null) changes[key] = parsed[key];
          }
          const { error } = await db.from("parts").update(changes).eq("id", existing.id);
          if (error) throw error;
          const diff = fieldChanges(existing, changes, ["name", ...UPDATABLE_FIELDS]);
          const restored = existing.deletedAt != null;
          if (restored || Object.keys(diff).length > 0) {
            partAudits.push({
              tenantId: tenantUser.tenantId,
              userId: tenantUser.id,
              action: "part.update",
              entityType: "part",
              entityId: existing.id,
              details: {
                partNumber: parsed.partNumber,
                changes: diff,
                source: "import",
                ...(restored ? { restored: true } : {}),
              },
            });
          }
          Object.assign(existing, changes);
          results.push({
            row: rowNumber,
            partNumber: parsed.partNumber,
            action: "updated",
            warning,
          });
          updated++;
          if (costWithheld) costsNotImported++;
        } else {
          const id = uuid();
          const fresh = {
            id,
            tenantId: tenantUser.tenantId,
            partNumber: parsed.partNumber,
            name: parsed.name,
            description: parsed.description,
            category: parsed.category ?? "MANUFACTURED",
            revision: parsed.revision || "A",
            lifecycleState: state ?? WORK_IN_PROGRESS_STATE,
            material: parsed.material,
            weight: parsed.weight,
            weightUnit: parsed.weightUnit || "kg",
            unitCost: costLocked ? null : parsed.unitCost,
            currency: parsed.currency || "USD",
            unit: parsed.unit || "EA",
            notes: parsed.notes,
            createdById: tenantUser.id,
            createdAt: now,
            updatedAt: now,
          };
          const { error } = await db.from("parts").insert(fresh);
          if (error) throw error;
          // The same part number further down the file is now an update to
          // this row, not a second insert that fails on the unique index.
          existingById.set(parsed.partNumber, { ...fresh, deletedAt: null });
          partAudits.push({
            tenantId: tenantUser.tenantId,
            userId: tenantUser.id,
            action: "part.create",
            entityType: "part",
            entityId: id,
            details: {
              partNumber: parsed.partNumber,
              name: parsed.name,
              category: fresh.category,
              revision: fresh.revision,
              lifecycleState: fresh.lifecycleState,
              source: "import",
            },
          });
          insertedNumbers.push(parsed.partNumber);
          if (state && state !== WORK_IN_PROGRESS_STATE) {
            importedStates[state] = (importedStates[state] ?? 0) + 1;
          }
          results.push({
            row: rowNumber,
            partNumber: parsed.partNumber,
            action: "inserted",
            warning,
          });
          inserted++;
          if (costWithheld) costsNotImported++;
        }
      } catch (err) {
        results.push({
          row: rowNumber,
          partNumber: parsed.partNumber,
          action: "failed",
          error: rowFailure(err, { tenantId: tenantUser.tenantId, row: rowNumber }),
        });
        failed++;
      }
    }

    // An imported item master usually carries numbers in the tenant's own
    // format. The counter did not know about them, so every automatic number
    // after an import collided until it had walked past them one at a time.
    if (insertedNumbers.length > 0) {
      await sideEffect(
        (async () => {
          const { data: tenantRow, error } = await db
            .from("tenants")
            .select("settings")
            .eq("id", tenantUser.tenantId)
            .maybeSingle();
          if (error) throw new Error(error.message);
          await advanceSequencePastNumbers(
            db,
            tenantUser.tenantId,
            readPartNumberSettings(tenantRow?.settings),
            insertedNumbers
          );
        })(),
        "advance part number sequence past imported numbers"
      );
    }

    await logAuditMany(partAudits);
    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "parts.import",
      entityType: "part",
      entityId: "bulk",
      details: {
        inserted,
        updated,
        failed,
        warned,
        costsNotImported,
        total: rows.length,
        importedStates,
      },
    });

    return NextResponse.json({
      inserted,
      updated,
      failed,
      warned,
      /** True when the tenant's cost source is LOCKED, so no unit cost was written. */
      unitCostLocked: costLocked,
      /** Rows that landed with a unit cost the lock kept out. */
      costsNotImported,
      total: rows.length,
      results,
    });
  }
);
