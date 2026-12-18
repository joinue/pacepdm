import { NextResponse } from "next/server";
import { readerToday } from "@/lib/timezone-server";
import { withTenant } from "@/lib/api-route";
import { toCsv } from "@/lib/csv";
import { z, ilikeContains } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";

/**
 * GET /api/parts/export?q=...&category=...&state=...
 *
 * Streams a CSV of the tenant's parts, honoring the same search and
 * filter params as the parts list endpoint so "export what I'm seeing"
 * works the way engineers expect. The CSV is round-trippable through
 * the import endpoint — same column names, no computed fields, no
 * join payloads that the importer wouldn't know how to reconstruct.
 *
 * Every matching part, paged past PostgREST's row cap. It used to ask for
 * `.limit(10000)`, which the cap quietly turned into 1,000. Parts in the
 * trash are left out, as the list leaves them out: exporting them, then
 * re-importing the sheet, brought them back.
 */

// The canonical column order for parts import/export. Mirrored by the
// import route so a round-trip (export → edit in Excel → re-import)
// lines up without reordering. Human-friendly headers; the importer
// normalizes them back to field names.
const COLUMNS: { header: string; field: string }[] = [
  { header: "Part Number", field: "partNumber" },
  { header: "Name", field: "name" },
  { header: "Description", field: "description" },
  { header: "Category", field: "category" },
  { header: "Revision", field: "revision" },
  { header: "Lifecycle State", field: "lifecycleState" },
  { header: "Material", field: "material" },
  { header: "Weight", field: "weight" },
  { header: "Weight Unit", field: "weightUnit" },
  { header: "Unit Cost", field: "unitCost" },
  { header: "Currency", field: "currency" },
  { header: "Unit", field: "unit" },
  { header: "Notes", field: "notes" },
];

const QuerySchema = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
  state: z.string().optional(),
});

export const GET = withTenant({ query: QuerySchema }, async ({ db, query: params }) => {
  // Rebuilt for every page: `selectAll` ranges a fresh query each time.
  const build = () => {
    let query = db
      .from("parts")
      .select(
        "partNumber, name, description, category, revision, lifecycleState, material, weight, weightUnit, unitCost, currency, unit, notes"
      )
      .is("deletedAt", null)
      .order("partNumber")
      .order("id");

    if (params.q) {
      const term = ilikeContains(params.q);
      query = query.or(`name.ilike.${term},partNumber.ilike.${term},description.ilike.${term}`);
    }
    if (params.category && params.category !== "all") query = query.eq("category", params.category);
    if (params.state && params.state !== "all") query = query.eq("lifecycleState", params.state);
    return query;
  };

  const data = await selectAll<Record<string, unknown>>((from, to) => build().range(from, to));

  const rows = data.map((row) => COLUMNS.map((c) => row[c.field]));
  const csv = toCsv(
    COLUMNS.map((c) => c.header),
    rows
  );

  // Filename includes an ISO date stamp so repeated exports don't
  // overwrite each other in the user's Downloads folder. The date is the
  // reader's (docs/plans/timezones.md): UTC's turns over at 5 pm in Arizona.
  const stamp = await readerToday();
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="parts-${stamp}.csv"`,
    },
  });
});
