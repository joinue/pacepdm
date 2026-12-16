import { v4 as uuid } from "uuid";
import { withTenant, badRequest, conflict, forbidden } from "@/lib/api-route";
import { startingRevisionProblem } from "@/lib/revision";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, nonEmptyString, optionalString } from "@/lib/validation";
import { PART_SORT_KEYS, applyPartSearch } from "@/lib/parts-list";
import {
  nextPartNumberSequence,
  formatPartNumber,
  readPartNumberSettings,
  advancePartNumberSequence,
  advanceSequencePastNumbers,
  highestTakenSequence,
} from "@/lib/parts";
import { sideEffect } from "@/lib/notifications";
import { signThumbnailUrls, withThumbnailUrl } from "@/lib/thumbnails";
import { getCostSource, unitCostWouldChange, UNIT_COST_LOCKED_MESSAGE } from "@/lib/cost-source";
import { PART_EDITABLE_STATE } from "@/lib/part-lock";

const CreatePartSchema = z.object({
  // Optional — when omitted and the tenant is in AUTO mode the server allocates
  // the next number from tenants.partNumberSequence. MANUAL mode rejects empty.
  partNumber: z.string().trim().min(1).optional(),
  name: nonEmptyString,
  description: optionalString,
  category: z.string().optional(),
  /** Where the part's revision history starts. Nothing is released by creating it. */
  revision: z.string().optional(),
  /**
   * Accepted only to be refused for anything but WIP: a part becomes Released
   * by implementing an ECO (lib/part-lock.ts). A library of already-released
   * parts arrives through the importer, which records the state it came with.
   */
  lifecycleState: z.string().optional(),
  material: optionalString,
  weight: z.number().nullable().optional(),
  weightUnit: z.string().optional(),
  unitCost: z.number().nullable().optional(),
  /** Engineering estimate. Always writable — see lib/cost-source.ts. */
  estimatedCost: z.number().nullable().optional(),
  currency: z.string().optional(),
  unit: z.string().optional(),
  notes: optionalString,
});

const ListQuerySchema = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
  state: z.string().optional(),
  /** How many parts the view has asked for: a page more with each "Load more". */
  limit: z.string().optional(),
  /** The column to sort by; part number when left off. */
  sort: z.enum(PART_SORT_KEYS).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
});

/** Parts in the library's first page, and in each "Load more". */
const PARTS_PAGE_SIZE = 200;
/** The most one request may ask for: twenty-five pages of the library. */
const MAX_LIMIT = 5000;
/** PostgREST's max_rows: a longer read is split into ranges of this size. */
const ROWS_PER_REQUEST = 1000;

/**
 * GET /api/parts: the parts library, by part number. `q` searches number,
 * name and description; `category` and `state` filter ("all" means no
 * filter). Needs a session and nothing more, like the library pages that
 * call it.
 *
 * Returns the first `limit` matches (200 by default) and how many match in
 * all, as `{ parts, total }`. The library shows "Showing 200 of 3,412" and
 * grows `limit` a page at a time ("Load more"), so a refetch after an edit
 * keeps every page already shown. It used to return a bare array capped at
 * 200, so a library past 200 parts ended there with nothing to say so.
 */
export const GET = withTenant({ query: ListQuerySchema }, async ({ db, query: params }) => {
  const asked = Number.parseInt(params.limit ?? "", 10);
  const limit = Number.isFinite(asked) && asked > 0 ? Math.min(asked, MAX_LIMIT) : PARTS_PAGE_SIZE;

  const sort = params.sort ?? "partNumber";
  const ascending = params.dir !== "desc";

  // Rebuilt for each range, with the count asked for on the first only.
  // Sorted on the server, because the view holds only the pages it has
  // loaded: sorting those in the browser would sort 200 of 3,412. Blanks
  // (no cost yet) go last either way, and id breaks ties so ranges never
  // overlap or skip a row.
  const build = (withCount: boolean) => {
    let query = applyPartSearch(
      db
        .from("parts")
        .select("*", withCount ? { count: "exact" } : undefined)
        .is("deletedAt", null)
        .order(sort, { ascending, nullsFirst: false }),
      params
    );
    if (sort !== "partNumber") query = query.order("partNumber");
    query = query.order("id");

    if (params.state && params.state !== "all") {
      query = query.eq("lifecycleState", params.state);
    }
    return query;
  };

  // A limit past max_rows is read in ranges, or PostgREST would stop at
  // 1,000 without saying so. The loop runs on the count, not on a short
  // page: a project with a lower max_rows returns short pages that are not
  // the last (src/lib/paged-query.ts).
  const rows: Array<{ thumbnailKey?: string | null }> = [];
  let total = 0;
  for (let first = true; first || rows.length < Math.min(limit, total); first = false) {
    const from = rows.length;
    const to = Math.min(from + ROWS_PER_REQUEST, limit) - 1;
    const { data, error, count } = await build(first).range(from, to);
    if (error) throw new Error(error.message);
    if (first) total = count ?? 0;
    if (!data || data.length === 0) break;
    rows.push(...(data as Array<{ thumbnailKey?: string | null }>));
  }

  // Resolve thumbnailKey -> signed URL. The frontend reads `thumbnailUrl`;
  // the storage layout and expiry live in lib/thumbnails.ts.
  const urlByKey = await signThumbnailUrls(
    db.storage,
    rows.map((row) => row.thumbnailKey)
  );
  return {
    parts: rows.map((row) => withThumbnailUrl(row, urlByKey)),
    total: Math.max(total, rows.length),
  };
});

/**
 * POST /api/parts: create a part, numbered automatically or by hand
 * depending on the tenant's numbering mode. Always starts at WIP.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, body: CreatePartSchema },
  async ({ db, tenantUser, body }) => {
    if (body.lifecycleState && body.lifecycleState !== PART_EDITABLE_STATE) {
      throw badRequest(
        `A new part starts at ${PART_EDITABLE_STATE}. It reaches ` +
          `${body.lifecycleState} by being carried on an ECO that is implemented — or, for a ` +
          `library that is already released elsewhere, through the parts importer.`
      );
    }

    const now = new Date().toISOString();

    // Resolve part number based on tenant settings. AUTO mode allocates from
    // the per-tenant sequence and recovers from collisions (a number imported
    // or typed by hand that the counter had not passed yet). MANUAL mode
    // requires the client to provide one.
    const { data: tenantRow } = await db
      .from("tenants")
      .select("settings")
      .eq("id", tenantUser.tenantId)
      .single();
    const numberSettings = readPartNumberSettings(tenantRow?.settings);

    let partNumber = body.partNumber?.trim() || null;
    if (!partNumber && numberSettings.mode === "MANUAL") {
      throw badRequest("Part number is required (this workspace is in manual numbering mode)");
    }

    // Same rule as an edit: under a locked cost source only the connected cost
    // system sets `unitCost`, so a new part may not arrive with one. A null is
    // not a cost and is fine.
    if (
      unitCostWouldChange(null, body.unitCost) &&
      (await getCostSource(db, tenantUser.tenantId)) === "LOCKED"
    ) {
      throw forbidden(UNIT_COST_LOCKED_MESSAGE);
    }

    // A starting revision the sequence cannot continue from is refused here,
    // not when the part's first ECO tries to work out what comes next.
    const startingRevision = body.revision?.trim() || "A";
    // A reserved letter is let through: a part at Rev S is a fact about where
    // it came from, and an ECO can name its next revision by hand.
    const revisionProblem = startingRevisionProblem(startingRevision, { allowReserved: true });
    if (revisionProblem) throw badRequest(revisionProblem);

    const buildRow = (pn: string) => ({
      id: uuid(),
      partNumber: pn,
      name: body.name,
      description: body.description ?? null,
      category: body.category || "MANUFACTURED",
      revision: startingRevision,
      lifecycleState: PART_EDITABLE_STATE,
      material: body.material ?? null,
      weight: body.weight ?? null,
      weightUnit: body.weightUnit || "kg",
      unitCost: body.unitCost ?? null,
      estimatedCost: body.estimatedCost ?? null,
      currency: body.currency || "USD",
      unit: body.unit || "EA",
      notes: body.notes ?? null,
      createdById: tenantUser.id,
      createdAt: now,
      updatedAt: now,
    });

    type PartRow = { id: string; partNumber: string; name: string; category: string };
    let part: PartRow | null = null;
    let lastError: { code?: string; message?: string } | null = null;
    // After the first collision the counter is moved past every taken number,
    // so a further collision means another create won a race for the same
    // slot — a handful of attempts is plenty.
    const maxAttempts = partNumber ? 1 : 5;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (!partNumber) {
        const seq = await nextPartNumberSequence(db, tenantUser.tenantId);
        partNumber = formatPartNumber(seq, numberSettings);
      }
      const { data, error } = await db.from("parts").insert(buildRow(partNumber)).select().single();
      if (!error) {
        part = data as PartRow;
        break;
      }
      lastError = error;
      if (error.code !== "23505") throw new Error(error.message);
      // Collision: a part already exists with this number. If the client
      // supplied it, surface as 409.
      if (body.partNumber) throw conflict("A part with this number already exists");
      // The counter is behind numbers that arrived some other way — an
      // imported item master, or numbers typed by hand. This used to retry
      // one slot at a time, so a tenant that had imported PRT-00001..00500
      // burned ten numbers per create and got a 409 every time. Jump past the
      // highest number the format could collide with, then allocate again. If
      // the jump itself fails, the next attempt still moves on by one.
      await sideEffect(
        highestTakenSequence(db, tenantUser.tenantId, numberSettings).then((highest) =>
          advancePartNumberSequence(db, tenantUser.tenantId, highest)
        ),
        `advance part number sequence past taken numbers after ${partNumber} collided`
      );
      partNumber = null;
    }
    if (!part) throw conflict(lastError?.message || "Could not allocate a unique part number");

    // A number typed by hand that the counter could also have minted moves
    // the counter past it, so the next automatic number does not collide.
    // Not worth failing a create that has already landed: the collision path
    // above recovers if this is missed.
    if (body.partNumber) {
      await sideEffect(
        advanceSequencePastNumbers(db, tenantUser.tenantId, numberSettings, [part.partNumber]),
        `advance part number sequence past ${part.partNumber}`
      );
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "part.create",
      entityType: "part",
      entityId: part.id,
      details: { partNumber: part.partNumber, name: part.name, category: part.category },
    });

    return part;
  }
);
