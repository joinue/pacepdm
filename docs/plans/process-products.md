# Process products — consumables beside the ERP, not inside it

**Started:** 2026-12-17 · **Last updated:** 2026-12-17 · **Status:** Proposal,
nothing built. Checked against the code on 17 Dec.

<!-- plan-metrics
item-type-migrations: 0
formula-bom-migrations: 0
-->

> These numbers are verified by `npm run lint:plans`. Each is 0 until its stage
> lands: Stage 1 adds a migration creating `item_types`, Stage 3 one adding
> `batchSize` to `boms`. Building either forces this plan to be updated.

PACE PDM was shaped around designed and built machines: geometry in the vault,
an assembly tree in the BOM, change by revision. Many hardware teams also make
**process products**: things that are mixed, formulated, coated, cut from a
roll or bottled, then sold by the litre, the box or the pack. Abrasives,
suspensions, compounds, adhesives, filters, pads, reagents.

Those teams almost always run an ERP (NetSuite, QuickBooks, Odoo, Business
Central), and the ERP already does the batch-level work: lots, expiry, stock,
work orders, consumption, cost. This plan is about making PACE the thing that
**defines** a process product and controls its changes, and handing the ERP
what it needs, without PACE starting to own anything the ERP already owns.

## The rule this plan follows

**PACE owns the definition. The ERP owns the instances.**

| Fact                                              | Owner      |
| ------------------------------------------------- | ---------- |
| What the product is: formula, spec, process, pack | PACE       |
| Its revision, its approval, when a change applies | PACE       |
| Its documents: SDS, label artwork, declarations   | PACE       |
| Lots, lot genealogy, expiry dates of a lot        | ERP        |
| Stock, work orders, consumption, actual cost      | ERP        |
| Test results for a lot                            | ERP or QMS |

It is the same rule as [`erp-ownership.md`](../decisions/erp-ownership.md):
one owner per fact. Every item below sits on the PACE side of that table.
**Do not build** lot tracking, inventory, batch records, expiry tracking or
result entry here. Each one makes two systems believe they own the same fact.

Everything here is a workspace setting or an item-type setting. A workspace
that only builds machines sees no change.

---

## 1. Where things stand (verified 2026-12-17)

**What already works for a process product:**

- **A formula can be a BOM today**, crudely. `bom_items.quantity` is a double
  and `unit` is free text, so `0.42 kg` and `150 mL` both store. Ingredients
  are parts in the `RAW_MATERIAL` category.
- **Change control is complete.** ECOs with approval routes, revisions,
  release, the audit trail and each record's own history all apply unchanged.
- **Use-up effectivity exists.** `USE_UP` was added in migration 053 for
  exactly the "finish the old stock first" case, and the ECO form already says
  the answer lives in the ERP ([`change-control.md`](change-control.md) §3).
- **Where-used** answers "which products contain this raw material" when a
  supplier changes a grade.
- **Issues can carry a lot number.** Migration 086 gives each issue two
  workspace-named fields, so an out-of-spec batch can be reported against its
  lot without PACE knowing what a lot is.
- **`externalId`** on `parts` and `boms` is the ERP join key (migration 051),
  and ECO implement is the planned handoff point
  ([`cad-erp-integration.md`](cad-erp-integration.md)).

**What does not fit:**

- **Part categories are a fixed list** in
  [`part-categories.ts`](../../src/lib/part-categories.ts): Manufactured,
  Purchased, Standard hardware, Raw material, Sub-assembly. A workspace cannot
  say "Formulated product" or "Packaged SKU", and nothing can hang behaviour
  off a category.
- **Custom fields apply to files only.** `metadata_fields.appliesTo` is an
  array of file categories and `metadata_values` keys on `fileId`. A part
  cannot carry grit, concentration, viscosity, shelf life or hazard class as
  data; they end up in `notes`.
- **A BOM has no batch size, yield or percentage.** Quantities are absolute,
  per one parent. A formula written as percentages, or against a 200 kg
  batch, has to be converted by hand and nothing checks it sums to 100%.
- **One bulk product, many pack sizes** has no shape. It can be built as
  several small BOMs linking the bulk part, but nothing groups them and
  where-used is the only way to find them.
- **A spec's limits are prose** in a PDF. Nothing holds "viscosity 800–1,200
  cP by method M-04" as data, so nothing can hand it to an ERP's QC step.
- **`part_vendors` has `isPrimary` and nothing else.** There is no notion of
  an approved alternate for a formula, so swapping a second-source ingredient
  either needs an ECO or happens off the record.

---

## 2. The stages

In order. Stages 1 and 2 are the foundation and each is small. Stage 3 is the
first one a person making a process product would notice. Stages 4 to 7 are
independent of each other and can be taken in any order once 1 and 2 land.

### Stage 1 — Item types a workspace defines

Replace the fixed category list with types the workspace owns, seeded with
today's five so nothing moves. A type carries:

- a name and a short code;
- which custom fields its parts show (Stage 2);
- which BOM style it uses: `ASSEMBLY` (today's) or `FORMULA` (Stage 3);
- which documents its release requires (Stage 6);
- whether it is lot-tracked and its default shelf life, both purely as data
  for the ERP export (§3). PACE does nothing with them itself.

Shape: an `item_types` table (tenant-scoped, RLS deny-all, added to
`probe:rls`), `parts.itemTypeId`, and a backfill that maps each existing
`category` to its seeded type. `category` stays readable until every reader
has moved, then goes.

Things to get right:

- **The CSV importers validate categories.** `parts-csv-import.ts` checks
  against `VALID_CATEGORIES`; it has to accept a workspace's type names or
  codes instead. (The QuickBooks importer never sets a category; it only
  updates parts the library already has.)
- **Search and the parts filter key on `category`** (`parts-list.ts`,
  migration 084). Move them in the same change.
- **A type in use cannot be deleted**, only archived. Same rule as roles.
- **Never branch on a type's name** in code, for the same reason as roles in
  [`system-roles.md`](../decisions/system-roles.md). Behaviour hangs off the
  type's settings, not off the word "Formulated".

### Stage 2 — Custom fields on parts

Let `metadata_fields` apply to parts as well as files, filtered by item type.
Values for parts need their own home: `metadata_values` keys on `fileId`, so
either add a nullable `partId` with a check that exactly one is set, or add a
`part_metadata_values` table. Prefer the second: it keeps the file vault's
queries and RLS untouched.

Field types already exist (text, number, date, boolean, select, URL). Add one
thing: **a number field can carry a unit** ("cP", "µm", "days"), stored on the
field, so values stay plain numbers and can be compared and exported.

These fields are revisioned with the part. A change to a released part's
field value goes through an ECO, the same as any other change to a released
part. That is the point: a viscosity target changed by an approved ECO is
traceable, one typed into a spreadsheet is not.

### Stage 3 — Formula BOMs

For an item type whose BOM style is `FORMULA`:

- **The BOM has a batch size and a unit** (`boms.batchSize`, `batchUnit`)
  and an expected **yield** (percent, default 100).
- **Each line is entered as a percentage or as an amount per batch**, the
  person's choice per BOM. The other is computed and shown beside it.
- **Percent lines must total 100%** before `DRAFT → IN_REVIEW`. Same gate
  shape as the existing "every line resolves to a part" check: the forward
  transition is refused with the offending total; backward stays open.
- **The cost rollup works per batch and per unit of output**, dividing by
  batch size and yield. Lines without a cost still report as missing; nothing
  rolls up as zero.

What an ERP needs from it is component quantity per base unit of output,
which is `amount ÷ (batchSize × yield)`. That is the number the export
writes (§3).

Units: keep `unit` free text, but a formula BOM needs line units to be
convertible to the batch unit or the percent cannot be computed. Start with a
small fixed table (mass: g, kg, lb; volume: mL, L, gal) and refuse
cross-dimension lines (kg into a litre batch) rather than guess a density.
Density per ingredient is a later question, not a first-version one.

### Stage 4 — One bulk product, many packs

A **pack** is a part whose BOM is: some quantity of one bulk product, plus its
container, closure and label. Mark the bulk line as such (`bom_items.isBulk`,
at most one per BOM) and give the bulk part's sheet a **Packs** tab listing
every pack that draws on it, with fill quantity.

Then an ECO against the bulk formula shows every pack SKU it reaches, which is
the question a formula change always raises. No new table: it is a flag and a
where-used view.

### Stage 5 — The spec, with limits

A part revision can carry **test characteristics**: name, method (a link to a
controlled document in the vault), lower limit, upper limit or target, unit.
Released with the part, changed only by ECO, shown on the part sheet and
exported (§3).

PACE holds the limits and never the results. When a lot fails, it comes back
into PACE as an Issue against the part, with the lot in the issue's custom
field, and the Issue can raise the ECO. That loop already works.

Later, and only if asked: a certificate-of-analysis template that the ERP or
QMS fills with a lot's results. PACE would supply the characteristics and
limits; it would still not store the results.

### Stage 6 — Release requires the documents the type says

An item type lists the document roles its release needs (for example SDS,
label artwork, regulatory declaration). `part_files.role` already exists.
Releasing a part of that type, by hand or by ECO implement, is refused while a
required role has no released document linked, naming what is missing.

Machines are unaffected unless their type asks for something.

### Stage 7 — Approved alternates, and what happens to old stock

Two smaller items for the change loop:

- **Approved alternates.** A formula line can list alternate parts approved
  for it (`bom_item_alternates`), each approved by ECO. Purchasing can then
  switch between approved sources without a change order each time; adding
  a new alternate still needs one.
- **Disposition on an ECO.** `USE_UP` says when a change applies, not what
  happens to stock already made. Add a disposition per affected item: use as
  is, use up, rework, scrap. Free choice, exported, never computed. The ERP
  and production act on it.

**Lot effectivity** ("from lot 2412-07") is the process-product version of
serial effectivity and is not computable here for the same reason: PACE does
not know lots. If a workspace wants it recorded, it is another
`effectivityType` with a deferral note, following the pattern in
[`effectivity.ts`](<../../src/app/(dashboard)/ecos/effectivity.ts>).

---

## 3. The ERP handoff

Unchanged in principle from
[`cad-erp-integration.md`](cad-erp-integration.md): ECO implement is the
trigger, `externalId` is the join, and **a manual CSV export into the ERP's
import tool is a legitimate steady state**. Automated push waits until the
manual step actually hurts, and needs service-account auth first.

What a process product adds to the export:

| Field                         | From                       | ERP use (NetSuite terms)          |
| ----------------------------- | -------------------------- | --------------------------------- |
| Component qty per output unit | Stage 3                    | Assembly component quantity       |
| Batch size, yield             | Stage 3                    | Build quantity, expected yield    |
| Units of measure              | Stage 3                    | Unit type on item and component   |
| Lot-tracked flag, shelf life  | Stage 1 item type, Stage 2 | Lot-numbered item, expiry default |
| Pack → bulk fill quantity     | Stage 4                    | Assembly of the packaged item     |
| Test characteristics, limits  | Stage 5                    | QC inspection / quality spec      |
| Disposition, effectivity      | Stage 7, existing          | Instruction to production         |

Write the exporter against a neutral shape first, then one ERP's CSV layout.
Columns named after one ERP in the core shape is how the second ERP becomes
a rewrite.

---

## 4. Open questions

1. **Recipe privacy.** A formula is often the most sensitive thing a company
   owns. Does it need a permission of its own (`FORMULA_VIEW`) beyond BOM
   view, so a viewer can see a pack's BOM without the bulk formula's
   percentages? Likely yes; decide before Stage 3 ships, because adding a
   gate later means auditing every place that already shows the lines.
2. **Density.** Some formulas mix mass and volume. First version refuses it.
   Is that acceptable to the first workspace that uses this?
3. **Where results live.** Stage 5 assumes the ERP or a QMS records test
   results. If a workspace has neither, the honest answer is still a
   spreadsheet, not a results table here. Revisit only if several ask.
4. **Category removal.** Once every reader is on item types, drop
   `parts.category` or keep it as a derived label? Dropping is cleaner;
   check the exports and saved searches first.

## Related

- [`erp-ownership.md`](../decisions/erp-ownership.md): one owner per fact.
- [`cad-erp-integration.md`](cad-erp-integration.md): the handoff, `externalId`.
- [`change-control.md`](change-control.md): effectivity, `USE_UP`.
- [`bom-structure.md`](../decisions/bom-structure.md): end items, derived structure.
- [`issues.md`](issues.md): reporting a bad lot.
