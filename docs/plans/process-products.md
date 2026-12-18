# Process products — consumables beside the ERP, not inside it

**Started:** 2026-12-17 · **Last updated:** 2026-12-17 · **Status:** Proposal,
reviewed against the code twice and corrected the same day. Nothing built. Section 2
lists what the review changed; read it before trusting anything you remember
of the first draft.

<!-- plan-metrics
part-category-migrations: 0
part-custom-field-migrations: 0
formula-bom-migrations: 0
-->

> These numbers are verified by `npm run lint:plans`. Each is 0 until its stage
> lands: Stage 1 adds a migration creating `part_categories`, Stage 2a one
> creating `part_field_values`, Stage 3c one adding `batchSize` to `boms`.
> Building any of them forces this plan to be updated.
> [`erp-export.md`](erp-export.md) asserts the first two as well, so it has to
> be updated in the same commit.

PACE PDM was shaped around designed and built machines: geometry in the vault,
an assembly tree in the BOM, change by revision. Many hardware teams also make
**process products**: things that are mixed, formulated, coated, cut from a
roll or bottled, then sold by the litre, the box or the pack. Abrasives,
suspensions, compounds, adhesives, filters, pads, reagents.

Those teams almost always run an ERP, and the ERP already does the batch-level
work: lots, expiry, stock, work orders, consumption, cost. This plan makes
PACE the thing that **defines** a process product and controls its changes,
and hands the ERP what it needs, without PACE starting to own anything the ERP
already owns.

The export itself is a separate plan, [`erp-export.md`](erp-export.md), which
builds on Stages 1 and 2a here. Section 6 says only what a process product
adds to it.

## 1. The rule this plan follows

**PACE owns the definition. The ERP owns the instances.**

| Fact                                              | Owner      |
| ------------------------------------------------- | ---------- |
| What the product is: formula, spec, process, pack | PACE       |
| Its revision, its approval, when a change applies | PACE       |
| Its documents: SDS, label artwork, declarations   | PACE       |
| Its shelf life, as a number of days               | PACE       |
| Whether an item is lot-tracked                    | ERP        |
| Lots, lot genealogy, the expiry date of a lot     | ERP        |
| Stock, work orders, consumption, actual cost      | ERP        |
| Test results for a lot                            | ERP or QMS |

It is the same rule as [`erp-ownership.md`](../decisions/erp-ownership.md):
one owner per fact. **Do not build** lot tracking, inventory, batch records,
expiry tracking or result entry here. Each one makes two systems believe they
own the same fact.

Everything here is a workspace setting or a per-category setting. A workspace
that only builds machines sees no change.

---

## 2. What the review changed (2026-12-17)

The first draft was written from a skim. Checked line by line against the
code, thirteen things in it were wrong or missing. A second review the same
day found ten more (releases, revise, unit changes, build order, roll stock
among them); those are folded into the stages without a list here. Each is fixed in the
stages below; they are listed here so nobody rebuilds the first version.

1. **"Replace the category with item types" was the wrong shape.**
   `parts.category` is a text code read in more than twenty files: the
   release record, BOM baselines (frozen JSON), the public share viewer,
   `search_ranked` (`p_category`), `implement_eco`
   (`proposedChanges.category`), where-used, the part package. The BOM
   importer writes two of the codes itself. Stage 1 now keeps the column and
   makes the **list** workspace-defined, keyed by that code. No part row
   changes and no SQL function is touched.
2. **"Changed only through an ECO" was promised as if it were free.** A
   part's released state is set only by `implement_eco`, which reads exactly
   seven keys from `eco_items.proposedChanges`
   ([`eco-items.md`](../decisions/eco-items.md)). Anything new an ECO must
   carry costs a hand-pasted migration that replaces that function, a
   capability flag, the release check and the ECO dialog. That work is now
   its own step (Stage 2b) and is sized.
3. **Formula privacy was filed as an open question. It is a precondition.**
   There is no permission for reading a part or a BOM. Parts are open to any
   session; BOM lines need `file.view`, which every role holds, Viewer
   included. A BOM can also be given a public share link. Stage 3b.
4. **The 100% gate could be walked around.** It was placed on
   `DRAFT → IN_REVIEW`, but an ECO releases a BOM straight from `DRAFT`
   (`BOM_STATES_RELEASABLE_BY_ECO`). The check now lives in one function
   called from both doors.
5. **What `bom_items.quantity` means in a formula was never said**, and every
   reader depends on it. It stays "per one unit of the parent". See Stage 3c.
6. **Cost and rollup are unit-blind.** `resolveLineCost` multiplies the
   part's cost by the line's quantity whatever the two units are, and the
   rollup multiplies parent by child the same way. A line in grams against a
   part costed per kilogram is wrong by 1,000. Machines never notice because
   everything is `EA`; a formula hits it on the first line. Stage 3a.
7. **"Formula" was hung on the item type, but a BOM need not have a part**
   (`boms.partId` is nullable). Formula is now a property of the BOM; the
   category only sets the default when one is created.
8. **Density was waved off as a later question.** Formulas are made by mass
   and packs are filled by volume, so it arrives at Stage 4. The first
   version still does not convert, but the plan now says what a person does
   instead.
9. **A stored `isBulk` flag contradicted
   [`bom-structure.md`](../decisions/bom-structure.md)**: structure is
   derived, never stored. Packs are now a view over where-used with no
   column.
10. **"Released by hand or by ECO" was wrong.** Nothing releases a part by
    hand. And the document roles the draft leaned on are five hard-coded
    values (`DRAWING`, `MODEL_3D`, `SPEC_SHEET`, `DATASHEET`, `OTHER`) in a
    dialog, with a route that accepts any string. There is no SDS or label
    role to require.
11. **A lot-tracked flag on the item type broke this plan's own rule.**
    Whether an item is lot-tracked is the ERP's fact. Removed.
12. **The NetSuite column of the handoff table was not checked, and three of
    seven rows were wrong.** Section 6 now separates what Oracle's
    documentation confirms from what has to be tried in the account.
13. **Nothing said how the consumables get in.** The QuickBooks path of the
    parts importer is update-only by design: it touches parts the library
    already holds (135 of 6,096 at the last count in
    [`cad-erp-integration.md`](cad-erp-integration.md)). Section 4.

---

## 3. Where things stand (verified 2026-12-17)

**Already works for a process product:**

- **A formula can be typed as a BOM**, crudely. `bom_items.quantity` is a
  double and `unit` is free text everywhere (no list, no validation).
- **Change control is complete**: ECOs, approval routes, revisions, release,
  audit trail, each record's own history.
- **A released part's design fields are locked**, and an ECO item carries the
  new values ([`part-lock.ts`](../../src/lib/part-lock.ts),
  [`eco-part-changes.ts`](../../src/lib/eco-part-changes.ts)).
- **Use-up effectivity exists** (`USE_UP`, migration 053), with a note that
  the answer lives in the ERP.
- **Where-used** answers "which products contain this raw material".
- **An issue can carry a lot number** in one of its two workspace-named
  fields (migration 086).
- **`externalId`** on `parts` and `boms` is the ERP join key (migration 051).
- **The BOM CSV export already writes quantity per one parent**, which is the
  shape an ERP's BOM wants.

**Does not fit:**

- **Categories are a constant** in
  [`part-categories.ts`](../../src/lib/part-categories.ts), and the API does
  not validate them: `POST /api/parts` takes any string.
- **Custom fields exist for files only.** `metadata_values` keys on `fileId`.
  `metadata_fields.appliesTo` has only ever held `[]`.
- **A BOM has no batch size, yield or percentage**, and nothing converts
  units (item 6 above).
- **Anyone in the workspace can read any BOM** (item 3 above).
- **A spec's limits are prose** in a PDF.
- **`part_vendors` has `isPrimary` and nothing else**; there is no approved
  alternate for a line.

---

## 4. Getting the catalogue in

Not a stage, but nothing below is useful until the consumables are parts.

- The **generic** CSV path of `POST /api/parts/import` creates parts. The
  **QuickBooks** path only updates parts already in the library. Consumables
  therefore come in through the generic path, once, as a prepared sheet.
- The generic path does not set `externalId` (the QuickBooks path does).
  Stage 2 adds an `external id` column to it, so a bulk-created consumable is
  linked to its ERP item from the start. Without that, the next ERP sync has
  nothing to join on.
- Stage 2 also lets the sheet carry one column per part field, so grit,
  size and shelf life arrive with the part instead of being typed 6,000
  times.
- For a workspace whose ERP issues part numbers (`partNumberMode: MANUAL`),
  the item exists in the ERP first. The sheet is an export from there.
- The NetSuite import planned in [`erp-export.md`](erp-export.md) Stage 4 is
  update-only as well, so it does not solve this either. Creating thousands
  of parts from an ERP file is a deliberate, one-time act through the generic
  path, not a side effect of a sync.

---

## 5. The stages

### Build order

| Step | What                                   | Migration                      | Size   |
| ---- | -------------------------------------- | ------------------------------ | ------ |
| 1    | Categories a workspace defines         | 1 table                        | Small  |
| 2a   | Fields on parts                        | 3 tables                       | Medium |
| 2b   | An ECO carries field values            | replaces `implement_eco`       | Medium |
| 3a   | Units convert in cost and rollup       | none                           | Small  |
| 3b   | Formulas are private                   | role backfill, and 3c's first  | Medium |
| 3c   | Formula BOMs                           | columns on 2 tables            | Large  |
| 4    | Packs of a bulk product                | none                           | Small  |
| 6    | Release needs the category's documents | 1 column                       | Small  |
| 7    | Disposition of existing stock          | 1 column                       | Small  |
| 5    | Spec limits (when asked for)           | 1 table, replaces the fn again | Medium |

2b follows 2a directly: part fields are not announced until an ECO can
change them. 3b must be live before 3c. Everything else after 2b is
independent. Stage 5, alternates and lot effectivity (in Stage 7) wait until
a workspace asks.

**Stage 5 is not built with 2b.** Holding 2b for a stage nobody has asked
for would leave released field values editable only by an admin for that
long. If Stage 5 is wanted later, it replaces `implement_eco` again, starting
from 2b's definition; its capability key keeps the app from offering it
before the paste.

### Rules for every stage

These are the repo's rules; they are repeated because each stage trips at
least one.

- **The migration goes first.** Migrations are pasted by hand, and a push
  deploys. Ship the SQL in its own commit, ask the owner to paste it, confirm
  it is live by reading the schema (PostgREST's OpenAPI with the service
  role), and only then ship code that selects the new columns. Stage 1 is the
  exception: its loader falls back to the built-in list when the table is
  missing.
- **Check the next migration number** with
  `git ls-tree origin/main supabase/migrations/` before naming a file. Other
  sessions add migrations.
- **Every new table**: RLS on with no policies, added to
  `scripts/rls-probe.mjs`, and `npm run probe:schema` run after.
- **Child tables have no `tenantId`.** `part_field_values`,
  `part_category_fields`, `part_characteristics` and `bom_item_alternates`
  are reached only through a parent the scoped client resolved, with the
  `child-table-direct-query` allow comment saying so.
- **Anything `implement_eco` must do** is a new migration that replaces the
  function, starting from its newest definition (migration 083 today; grep
  for `CREATE OR REPLACE FUNCTION implement_eco(` before copying), plus a key
  in `implement_eco_capabilities()`. The app offers the feature only when the
  key answers ([`eco-capabilities.ts`](../../src/lib/eco-capabilities.ts)).
- **Routes** are `withTenant`, mutations call `logAudit`, reads are bounded
  or paged, tests sit beside the route.
- **Help**: a stage that changes what `src/lib/help/categories/` says updates
  the article and its stamp in the same commit.
- **This plan** is updated in the same commit, then
  `npm run lint:plans -- --update`.

### Stage 1 — Categories a workspace defines

The word in the UI stays "Category". Only the list stops being a constant.

**Table `part_categories`** (tenant-scoped, modelled on `project_types`,
migration 068):

| Column                                | Notes                                                           |
| ------------------------------------- | --------------------------------------------------------------- |
| `id`, `tenantId`                      |                                                                 |
| `code`                                | What `parts.category` holds. Upper snake case, see below.       |
| `name`                                | The label. Renaming changes only this.                          |
| `bomStyle`                            | `ASSEMBLY` or `FORMULA`. The default for a new BOM (Stage 3c).  |
| `isSystem`                            | True for `MANUFACTURED` and `SUB_ASSEMBLY`: cannot be archived. |
| `sortOrder`, `archivedAt`, timestamps |                                                                 |

[`erp-export.md`](erp-export.md) adds one more column here, `erpItemType`.
If its Stage 2 is being built alongside, put the column in this migration and
save the owner a paste; otherwise leave it to that plan.

**The code is made once, from the name, when the category is created**:
upper case, every run of other characters an underscore, trimmed
("Formulated product" → `FORMULATED_PRODUCT`), with `_2`, `_3` added if the
workspace already has it, archived rows included. Renaming the category never
touches it, and the admin page does not show it except as a hint beside the
name.

Unique on `(tenantId, code)` across archived rows too, because parts keep the
code. Unique live name per tenant, partial on `archivedAt IS NULL`.

- **The migration seeds** the five existing codes for every workspace, and
  one row for any other code a workspace's parts already hold (the API never
  validated them). `on conflict do nothing`, so it re-runs.
- **A new workspace is seeded** in `src/app/api/tenants/route.ts`, beside the
  project type.
- **No foreign key from `parts.category`.** The app deployed before the
  migration writes `MANUFACTURED` for a workspace that may have no rows yet.
  A code with no row renders as itself.
- **Two codes are written by code** and so cannot be archived:
  `MANUFACTURED` (the default in `POST /api/parts` and in the column) and
  `SUB_ASSEMBLY` (`src/app/api/boms/import/route.ts`). That is the only
  place a code is named; behaviour hangs off a category's settings, never
  its name ([`system-roles.md`](../decisions/system-roles.md) gives the
  reason).
- **Archiving** hides a category from pickers. Parts that hold it keep it
  and still show its name.

**Code:**

- `src/lib/part-categories.ts` keeps the five as `DEFAULT_PART_CATEGORIES`
  and gains `categoryLabel(code, categories)`: the name, else the code made
  readable.
- `src/lib/part-categories-server.ts`: `loadPartCategories(db)`. Returns the
  defaults when the table is missing or the workspace has no rows.
- `src/hooks/use-part-categories.ts` (`useFetch`), because the parts, BOM,
  ECO and search screens all need the list. Pages that know they need it
  preload it.
- Routes: `GET /api/part-categories` (any session), `POST`, and
  `PUT`/`DELETE /api/part-categories/[categoryId]` (`ADMIN_METADATA`, whose
  description already says "files and parts"). `DELETE` archives. `POST`
  seeds the five first if the workspace has none.
- An admin page beside `admin/metadata`, linked from the admin hub.
- **Validate where a category is written**: `POST /api/parts`,
  `PUT /api/parts/[partId]`, the ECO items route (`POST` and `PUT`, for the
  proposed category), and `parts-csv-import.ts`, which today checks a fixed
  `VALID_CATEGORIES` and must accept the workspace's live codes and names.
- **Replace the constant where a label is shown.** Find them with
  `grep -rn "PART_CATEGORIES" src`. The public share route
  (`src/app/api/public/share/[token]/content/route.ts`) has no session, so
  it sends the label with the part.
- **Leave alone**: the column, its index, `search_ranked`, `implement_eco`,
  the release record, baselines, where-used. They hold or pass the code.
- The help article `parts-and-boms.ts` lists the five by name. Reword it.

**Tests:** both routes; the importer accepts a workspace's code and its name
and refuses an unknown one, naming what is allowed; a system category cannot
be archived; an unknown code still renders.

### Stage 2a — Fields on parts

**Three tables.** Not an extension of `metadata_fields`: the vault, the file
panel and the admin page read every field in the workspace, so a part field
added to that table would appear on every file form until each reader was
found and filtered.

- `part_fields` (tenant-scoped): `name`, `fieldType` (`TEXT`, `NUMBER`,
  `DATE`, `BOOLEAN`, `SELECT`, `URL`; files also have `VENDOR` and `PROJECT`
  since migration 095, and `src/lib/metadata-fields.ts` holds the types, the
  unit list and the value checks to reuse), `options`,
  **`unit`** (text, for a number: "cP", "µm", "days"), `sortOrder`,
  `archivedAt`. **A field's type and unit cannot change once any part holds a
  value for it**: changing "cP" to "Pa·s" would silently reinterpret every
  stored number. Make a new field and archive the old one.
  [`erp-export.md`](erp-export.md) adds `exportColumn` to this table, on the
  same terms as `erpItemType` in Stage 1. Its product line, hazmat, country
  of origin and tariff code are fields made here, usually `SELECT` fields
  whose options match the ERP's list.
- `part_category_fields`: `categoryId`, `fieldId`, `isRequired`, `sortOrder`.
  Which fields a category's parts show. A field can serve several
  categories.
- `part_field_values`: `partId`, `fieldId`, `value` (text, as
  `metadata_values`). Unique on `(partId, fieldId)`.

**Behaviour:**

- `GET /api/parts/[partId]` returns the fields of the part's category with
  their values. `PUT` takes `fieldValues: { [fieldId]: string | null }`.
- **Values are design data, locked once the part leaves WIP**, with the same
  admin exemption and refusal wording as `part-lock.ts`. That module compares
  columns on the part row, and these values live in their own table, so the
  check is a second function beside `partEditRefusal` (say
  `fieldValueEditRefusal(part, changedFieldIds, isAdmin)`), called by every
  route that writes `part_field_values`: the part `PUT` and the CSV import.
  Until Stage 2b, an admin is the only way to change a released part's value,
  which is the gap migration 083 closed for the seven built-in fields. That
  is why 2b follows directly and the feature is not announced before it.
- **A part that changes category keeps its values.** Fields the new category
  does not have are hidden, not deleted, as migration 086 does for issue
  fields.
- **Required is checked at the ECO, not on save.** A blocker in
  `checkEcoRelease` ("PN-1042 has no Shelf life"), at submit and at
  implement. Drafting stays free.
- **CSV**: the parts export adds a column per live field. The generic import
  accepts those headers (the field's name, case-insensitive) and an
  `external id` column (section 4). Locked values on a released part are
  refused the way its other design fields are.
- The admin page from Stage 1 gains a Fields tab and, per category, the
  fields it shows.

**Not in the first version:** searching or filtering by a field's value, and
showing fields on a part's public share link. Both are easy to add and
neither is needed to define a product.

### Stage 2b — An ECO carries field values

- `proposedChanges.fields = { [fieldId]: string | null }`, beside the seven
  keys.
- **Migration**: replace `implement_eco` to apply them (upsert or delete in
  `part_field_values`, only for fields belonging to the part's workspace),
  and to put old and new values on the `part.eco_released` audit row.
  Capability key `itemCarriesFieldValues`.
- **App**: `readPartChanges` and `describePartChanges` in
  `eco-part-changes.ts`; the item route's validation;
  `part-changes-dialog.tsx`; the plan in `checkEcoRelease`;
  `record-history-text.ts`. The rule from
  [`eco-items.md`](../decisions/eco-items.md) holds: add a key in the
  function and in the app, or in neither.
- **Refuse a unit change that would break a formula.** `unit` is one of the
  seven keys an ECO can change. A formula's per-unit quantities are worked
  out from its part's unit (Stage 3c), so changing the bulk part from kg to L
  would leave its released formula silently wrong. Once 3c is built, a
  blocker in `checkEcoRelease`: an item that changes the unit of a part with
  a formula BOM is refused unless the same ECO carries a new revision of that
  BOM, which is recomputed and checked on the way through. Not needed before
  3c, because no formula exists.

### Stage 3a — Units convert in cost and rollup

No migration. Ships alone, and is right for machines too.

- `src/lib/units.ts`: a small table and two functions, `dimensionOf(unit)`
  and `convert(quantity, from, to)` (null when it cannot). Mass: `mg`, `g`,
  `kg`, `oz`, `lb`. Volume: `mL`, `L`, `fl oz`, `qt`, `gal`, US measures.
  Length: `mm`, `cm`, `m`, `in`, `ft`. Area: `mm²`, `cm²`, `m²`, `in²`,
  `ft²` (also written `sq m`, `sqft`, `m2`). Case-insensitive, with the
  obvious spellings. Anything else, `EA` included, is a count. Length and
  area are there for roll and bar stock: abrasive paper or cloth bought by
  the square metre and cut into discs, bar bought by the foot and used by the
  inch.
- **Cost**: `loadPartCostFacts` also returns the part's `unit`, and
  `resolveLineCost` converts the part's cost to the line's unit. It is the
  single place every reader gets a line's cost, so the table, the flat
  total, the rollup, the export, baselines and compare all follow.
- **Rollup**: a sub-assembly line's quantity is converted to the child BOM's
  part's unit before it multiplies the child's lines.
- **When to convert.** Only when both units are in the table. Same
  dimension: convert. Different dimensions (kilograms against litres): the
  line has no cost, and is counted in a new `itemsUnitMismatch` beside
  `itemsMissingCost`, shown the same way. If either unit is unknown, do what
  happens today.
- **Some existing totals will change, and that is the fix.** A line in `g`
  against a part costed per `kg` is overstated 1,000 times today. Before
  shipping, count the lines whose unit differs from their part's unit in the
  live data (PostgREST with the service role, as in the live-schema checks),
  and say in the commit how many totals moved. Lines where both are `EA`, the
  usual machine case, do not change.
- **No density.** A product made by mass and filled by volume has its fill
  written in the bulk's unit (0.262 kg, not 250 mL). That is the first
  version's answer; see section 7.

**Tests:** the table, both functions, a gram line against a per-kilogram
part, a mismatch counted and not summed, and an existing `EA` rollup giving
the number it gave before.

### Stage 3b — Formulas are private

A formula is usually the most valuable thing its maker owns. Today every
member could read it and anyone with `share.create` could publish it.

**The rule:** a formula BOM is visible only to people holding
`formula.view`. To everyone else it does not exist: not in lists, not by id,
not through a parent.

- `PERMISSIONS.FORMULA_VIEW`, with its `PERMISSION_INFO` entry. In
  `DEFAULT_ROLES`: Manager and Engineer (Admin holds `*`). Not Viewer. A
  **backfill migration for existing workspaces' system roles goes in the
  same commit**; migration 066 did this for the project permissions and is
  the shape to copy. Custom
  roles get it when an admin ticks it.
- One module, `src/lib/formula-access.ts`: `isFormulaBom(bom)`
  (`formulaBasis` is set), `canSeeFormulas(permissions)`,
  `assertBomVisible(bom, permissions)` (throws `notFound`), and a filter for
  list queries. Editing a formula needs `file.edit` and `formula.view`.
- **Paste 3c's column migration before shipping this step.** The helper
  filters on `boms.formulaBasis`, and a query that names a column the
  database does not have fails outright. The columns do nothing until 3c's
  code writes them, so pasting them early is safe.

**Every place a formula could show.** Each gets the helper and a test as a
person without the permission:

1. `GET /api/boms` (the list and its `usedIn`).
2. By id: `GET /api/boms/[bomId]`, and its `items`, `rollup`, `export`,
   `baselines` (both), `revisions`, `history`, `release-check`; and
   `compare`, for either side.
3. **Through a parent.** A pack's rollup, export and compare walk into the
   BOM a line links to. For someone who cannot see formulas the walk stops
   at the line: the bulk part and its quantity, costed at **the formula's
   cost per unit of output**, worked out on the server. That number reveals
   nothing the line does not already imply, and without it a pack would show
   as missing cost, since a bulk part rarely has a cost of its own. The line
   is marked so the reader knows why it cannot be opened.
4. Where-used: `src/lib/where-used.ts` and `whereUsed` on
   `GET /api/parts/[partId]`. Formula BOMs are left out and counted, never
   named, as `hiddenFiles` already does for documents.
5. ECOs: `bom-impact`, and an ECO item that is a formula BOM shows its name
   and revision and not its lines.
6. Search. BOMs are one of its kinds, on both paths (`search_ranked` and
   the per-table fallback in `src/app/api/search/route.ts`).
7. **Frozen copies.** Baselines (`bom_snapshots`) and releases hold their
   own copy of the lines, as JSON, and never read `bom_items`. The internal
   release page reads them through `releases.ts`, which loads every
   snapshot's `items` for the release; for a formula BOM it returns the name
   and revision without `items` unless the reader holds the permission. The
   same for baselines, compare against a baseline, and the part package
   (`part-package.ts`, which lists a part's BOMs). A snapshot records whether
   its BOM was a formula (Stage 3c adds `formulaBasis` to it), so the check
   needs no join to the live BOM.
8. **Nothing public.** A formula BOM cannot be given a share link, and
   `shared-bom.ts` refuses one that became a formula afterwards. A release's
   public view shows a formula BOM's name and revision without its lines.

The audit log needs nothing new: it is already behind `audit.view`.

**Make forgetting fail the build.** Add a rule to
`scripts/lint-conventions.mjs`, a correctness rule that is never baselined:
a source file that reads `bom_items` **or `bom_snapshots`, or a snapshot's
`items`** must import from `@/lib/formula-access` or carry
`lint-conventions-allow: formula-gate` with the reason. Checking only
`bom_items` would miss every frozen copy in item 7, which is where the first
draft of this plan missed them too. The existing `unenforced-permission` rule already refuses a
permission that no route enforces.

### Stage 3c — Formula BOMs

**What is not a formula.** Products cut from roll or bar stock (discs,
pads, papers, cloths, gaskets) are made by count, so they are ordinary BOMs
with a fractional quantity: 0.0045 m² of cloth per disc, and Stage 3a converts
the unit. A formula is for output measured in mass or volume: suspensions,
compounds, adhesives, resins.

**A BOM is a formula when `boms.formulaBasis` is set.** It is chosen when the
BOM is created, defaulted from the part's category (`bomStyle`), and cannot
be changed once the BOM has lines.

**What `quantity` means does not change.** `bom_items.quantity` is the amount
of the line, in the line's unit, per **one unit of the parent**. The rollup,
where-used, the export, baselines, compare and the ERP all read it that way
and none of them changes. What a person types for a formula is stored beside
it, and the server works `quantity` out.

| Column                   | Meaning                                                     |
| ------------------------ | ----------------------------------------------------------- |
| `boms.formulaBasis`      | `PERCENT` or `AMOUNT`. Null for an ordinary BOM.            |
| `boms.batchSize`         | What goes in for one batch, in `batchUnit`.                 |
| `boms.batchUnit`         | A mass or a volume unit from `units.ts`.                    |
| `boms.yieldPercent`      | Good product out, as a percentage of what went in. 100.     |
| `bom_items.batchPercent` | The line's share of the batch. Typed when basis is PERCENT. |
| `bom_items.batchAmount`  | The line's amount per batch, in its unit. Typed for AMOUNT. |

**One pure function** in `src/lib/bom-formula.ts` takes the BOM, its lines
and the BOM's part's unit, and returns each line's three numbers plus a list
of problems. Every write to a formula line, and every change to batch size,
yield or the BOM's part, runs it and saves the result. Nothing else writes
`quantity` on a formula line. A change to the part's own unit is the one
input that can arrive from elsewhere, through an ECO; Stage 2b refuses it
unless the ECO also revises the formula.

- **Output of a batch** = `batchSize × yieldPercent ÷ 100`, converted to the
  part's unit.
- **A batch line** has a unit of the batch's dimension. Its percentage and
  amount are each other's (`amount = percent × batchSize ÷ 100`), and
  `quantity = amount ÷ output`.
- **A per-batch extra** has a count unit (`EA`, a filter bag, a drum liner).
  It has an amount and no percentage, sits outside the 100%, and
  `quantity = amount ÷ output`.
- **AMOUNT basis**: batch size is the sum of the batch lines, worked out and
  saved. Nothing to check.
- **PERCENT basis**: batch size is typed, as a reference batch.

**Problems, each of which stops the BOM leaving draft:**

- PERCENT lines do not total 100, within 0.05. (Three lines at 33.33 pass.)
- A line's unit is the other dimension (millilitres in a kilogram batch). It
  must not fall through as an extra; that would drop it from the total
  without a word.
- The BOM has no part, or the part's unit is not the batch's dimension.
- Batch size or yield is not above zero, or yield is over 100.

**The check is called from both doors**: `PUT /api/boms/[bomId]` on
`DRAFT → IN_REVIEW` and on release, and `checkEcoRelease` for every BOM the
ECO will release, as a blocker. An ECO releases a draft BOM directly, so the
first alone is not a gate.

**Everything that copies or freezes a line must carry the new columns:**

- `boms/[bomId]/revise` copies the lines **and the header**. The route
  names each header column it copies (`name`, `fileId`, `partId`), so
  `formulaBasis`, `batchSize`, `batchUnit` and `yieldPercent` must be added
  there by hand. Miss them and Rev B of a formula comes out as an ordinary
  BOM with no batch, and every derived quantity is wrong.
- `bom-snapshot.ts`: `BomSnapshotItem` and the metrics, so a baseline shows
  the formula as it was, plus the BOM's `formulaBasis`, batch size and yield
  on the snapshot itself (Stage 3b item 7 reads it).
- `bom-compare.ts` and its dialog: show the percentage change, not only the
  per-unit quantity.
- The CSV export adds `%` and `Per batch` columns for a formula.
- `bom-lock.ts`: batch size, yield and basis lock with the lines while an
  ECO carries the BOM, and after release.
- A line that names a part built by another formula links to that BOM, as
  any sub-assembly line does (`assemblyBomsForParts`). A premix inside a
  formula therefore works, and Stage 3a converts its unit.

**Screens:** the create dialog asks ordinary or formula; the items table
shows `%`, per batch and per unit with a running total; the rollup panel
shows cost per unit of output and per batch (the same total, times output).
Option groups are not offered on a formula.

**Not in the first version:** importing a formula from CSV, and density.

**Tests:** `bom-formula.ts` exhaustively (both bases, extras, yield, each
problem, the 33.33 case); both gates refuse; revise and baseline carry the
columns, header included; a pack's rollup through a formula gives the right
cost per pack, with and without `formula.view`.

### Stage 4 — Packs of a bulk product

A pack is an ordinary BOM: a quantity of the bulk part, a bottle, a cap, a
label. Its bulk line links to the formula because the part it names is built
by one. **Nothing is stored to say so.**

- The bulk part's sheet gains a **Packs** section: the parents whose line
  links to this part's BOM, each with its part number, fill quantity and
  state. It is where-used, filtered and labelled.
- Check that `ecos/[ecoId]/bom-impact` already lists those parents for an ECO
  that carries the formula. If it only follows direct part lines, extend it;
  "which SKUs does this formula change reach" is the reason for the stage.
- The fill is written in the bulk's unit (Stage 3a). A fill in the other
  dimension shows as a unit mismatch, which is the prompt to fix it.

### Stage 5 — The spec, with limits (when asked for)

- `part_characteristics`: `partId`, `name`, `methodFileId` (a controlled
  document in the vault, nullable), `lowerLimit`, `upperLimit`, `target`,
  `unit`, `sortOrder`.
- Design data: locked off WIP like field values, and changed through an ECO
  as `proposedChanges.characteristics`, a full replacement list, applied by
  `implement_eco` (capability `itemCarriesCharacteristics`), in a new
  migration that starts from 2b's definition of the function.
- **There is no per-revision copy of a part.** What Rev B's limits were is
  answered by the `part.eco_released` audit row, which records old and new.
  Add the limits and field values to the release record in `releases.ts`
  too, so a release link shows the spec that was released.
- A method document in a folder the reader cannot open is counted, not
  named.
- PACE holds limits and never results. A failed lot comes back as an issue
  with the lot in its custom field.

### Stage 6 — Release needs the category's documents

- `src/lib/part-document-roles.ts`: the five existing roles plus `SDS`,
  `LABEL`, `PROCEDURE`, `TEST_METHOD` and `DECLARATION`. The link dialog
  offers them and `POST /api/parts/[partId]/files` validates the role, which
  today it does not.
- `part_categories.requiredDocumentRoles text[]`, set on the category's
  admin page. Added here, not in Stage 1: a column nothing reads is how
  "stored and never read" happens.
- **The check is a blocker in `checkEcoRelease`**, at submit and at
  implement, because an ECO is the only thing that releases a part. For each
  part the ECO releases: every required role has a linked document that is
  released, or is in WIP and released by this same ECO (the function already
  works out which linked files it will release). Not for a Remove item.
- No change to `implement_eco`. The message names the part and the role.

### Stage 7 — What happens to existing stock

- **Disposition**: `eco_items.disposition`, one of use as is, use up, rework,
  scrap, or empty. Set while the ECO is a draft, shown to approvers, carried
  into the release record and the export. Nothing computes it and
  `implement_eco` does not read it.
  It is a different question from effectivity: `USE_UP` on the ECO says when
  the new revision takes over; disposition says what to do with each item
  already made. Do not fill one from the other.
- **Approved alternates (when asked for)**: `bom_item_alternates`
  (`bomItemId`, `partId`, `note`). Part of the BOM's content, so they lock,
  revise, baseline and export with it, and adding one to a released formula
  is a revision through an ECO. The rollup costs the primary only. An
  alternate's unit must be the primary's dimension.
- **Lot effectivity (when asked for)**: a fifth `effectivityType` with a
  deferral note, as `SERIAL` has. It needs its CHECK widened first: migration
  053 is the record of what happens when the form offers a value the
  database refuses.

---

## 6. The ERP handoff

The export is [`erp-export.md`](erp-export.md): a neutral shape, then one
layout per ERP, triggered by ECO implement, joined on `externalId`, never
carrying cost. Nothing here repeats it. This section is what a process
product adds, and what was learned about NetSuite while checking the first
draft.

**What a formula adds to that export:**

- **Nothing to the line itself.** The neutral BOM line is component,
  `bom_items.quantity` and unit. Stage 3c keeps `quantity` as "per one unit
  of the parent", already adjusted for yield, so a formula exports correctly
  through the same code as an assembly.
- **Reference columns** for a formula: `%`, amount per batch, batch size and
  yield. A person reads them; an ERP import ignores them.
- **Shelf life and the like** are part fields with an export column name,
  which is that plan's mechanism for every attribute.
- **Disposition** (Stage 7) travels with the ECO's effectivity, as an
  instruction to a person.
- **A formula export needs `formula.view`** (Stage 3b). That plan gates its
  routes "on BOM view", which does not exist as a permission; for a formula
  the gate is this one.
- **Lines must convert before they leave.** An ERP holds one unit per
  component. Stage 3a's mismatch count is the check: a formula with a line in
  the wrong dimension is not exported.

**NetSuite, from Oracle's documentation (checked 2026-12-17).** That plan
says to take column headers from a real account before writing the layout.
These are the facts that shape Stage 3c, not a substitute for that:

- A BOM revision's component has an item, a quantity, units and a
  **component yield**. Quantity is per one unit of the assembly. **There is
  no batch size.** So `quantity` is the number to send, with component yield
  left at 100%.
- The BOM revision import exists only with the **Advanced Bill of
  Materials** feature on.
- **Send each released revision as a new NetSuite BOM revision. Never update
  the components of an existing one.** The documented sublist import cannot
  delete lines, and people report it adding a line where they meant to
  change one.

**Not confirmed; try it in the account before building on it:**

- **Shelf life.** No standard item field was found that sets a lot's expiry
  from a number of days. Expiry is typed on the lot when it is built; the WMS
  feature has its own "Shelf Life in Days". PACE exports the number; where it
  lands is the account's choice, probably a custom item field.
- **Lot tracking** looks to be a kind of item chosen when the item is made,
  not a field an import sets. It is the ERP's fact either way, and PACE does
  not export it.
- **Spec limits.** The Quality Management SuiteApp has specifications and
  inspections. No documented import for limits was found. Treat Stage 5's
  export as a sheet a person reads.
- **Alternates** have no known home on a BOM revision.

---

## 7. Decisions made here, and what is still open

**Decided in this plan. The owner can overrule any of them; each says what
would change.**

1. **Formulas are private by default (Stage 3b).** Viewer and sales roles do
   not see them. If every member should see formulas, 3b shrinks to "a
   formula BOM cannot be shared publicly" and the lint rule goes.
2. **No density in the first version.** A fill is written in the bulk's
   unit. If that proves painful, density becomes a number on the part and
   `convert` takes it; nothing else moves.
3. **Document roles are a fixed list**, not a workspace setting. Making them
   configurable later is a table and a picker.
4. **The word stays "Category".**

**Open:**

1. **Can an approver who cannot see formulas approve an ECO that carries
   one?** As specified they see its name and not its lines. A workspace that
   minds gives its approvers the permission. Say so in the help article.
2. **US measures only** (`gal`, `qt`, `fl oz`). An imperial workspace would
   read `gal` wrongly. Nobody has asked. Length and area have no such
   ambiguity.
3. **Where results live** when a workspace has neither an ERP quality module
   nor a QMS. Still a spreadsheet, not a table here. Revisit if several ask.

## Related

- [`erp-ownership.md`](../decisions/erp-ownership.md): one owner per fact.
- [`eco-items.md`](../decisions/eco-items.md): what an ECO item carries, and
  the capability check.
- [`revisions.md`](../decisions/revisions.md): what a part's revision means.
- [`bom-structure.md`](../decisions/bom-structure.md): structure is derived.
- [`erp-export.md`](erp-export.md): the export this plan feeds.
- [`cad-erp-integration.md`](cad-erp-integration.md): the handoff.
- [`change-control.md`](change-control.md): effectivity, `USE_UP`.
- [`issues.md`](issues.md): reporting a bad lot.
- Oracle NetSuite help:
  [BOM revision import](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_1551194432.html),
  [component yield](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/article_161538552887.html),
  [replacing the BOM sublist by CSV](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4583275282.html),
  [building a lot-numbered assembly](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2238544.html),
  [Quality Management glossary](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/chapter_1498594076.html).
