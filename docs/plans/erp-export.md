# ERP export — items and released BOMs, NetSuite first

**Started:** 2026-12-17 · **Last updated:** 2026-12-17 · **Status:** Proposal,
nothing built. Checked against the code and against PACE's NetSuite design on
17 Dec.

<!-- plan-metrics
erp-external-id: 1
part-category-migrations: 0
part-custom-field-migrations: 0
erp-export-layout-files: 0
-->

> Verified by `npm run lint:plans`. `part-category-migrations` and
> `part-custom-field-migrations` are 0 until process-products Stages 1 and 2a
> land; `erp-export-layout-files` counts files in `src/lib/erp-export/` and is 0
> until Stage 2 below starts.

The question that started this: _is the data model built to sync easily with
NetSuite?_ Mostly yes. The ownership rules, the join key and the cost split are
already right. What is missing is a handful of item attributes, an export in a
shape an ERP can import, and a way to take NetSuite's identifiers back in. This
plan is that work, in the order it pays off.

It extends [`cad-erp-integration.md`](cad-erp-integration.md) (the handoff and
`externalId`) and leans on [`process-products.md`](process-products.md) Stages
1 and 2a for part categories and part custom fields. It does not duplicate
either. (That plan's review on 17 Dec kept `parts.category` and made the list
of categories workspace-defined, so the setting in Stage 1 below sits on a
category, not on a new "item type" record.)

## The rules this plan follows

All four are product rules from
[`erp-ownership.md`](../decisions/erp-ownership.md), restated because every
stage below depends on them:

1. **One owner per fact.** Per workspace, the ERP or PACE owns part numbers,
   and one of them owns cost. PACE always owns the engineering record.
2. **Join on `externalId`, never on part number.** A null `externalId` means
   "not linked yet", and the export says so instead of guessing.
3. **Cost never flows outward.** No column of any export carries `unitCost`,
   `estimatedCost` or a line override to an ERP. Inward is the goal.
4. **The core shape is ERP-neutral.** NetSuite column names live in a layout
   file, never in the core. A second ERP is a second layout, not a rewrite.

A workspace with no ERP sees none of this, apart from an export option it can
ignore.

---

## 1. Where things stand (verified 2026-12-17)

**Already right:**

- `parts.externalId` and `boms.externalId`, unique per workspace when set
  (migration 051, live). Only the QuickBooks importer writes it, with the full
  QuickBooks item name (`N1S-M-001-R2`).
- `boms.partId` ties a BOM to the part it builds (migration 044), so a BOM
  line that links a sub-assembly BOM can be exported as that assembly's item.
- `parts.isEndItem` maps to NetSuite's _Available for Sale_.
- `estimatedCost` / `unitCost` with `costSource: LOCKED`, so an ERP can own
  cost without leaving engineers nowhere to type a figure (migration 052).
- The primary `part_vendors` link carries vendor, vendor part number and lead
  time: NetSuite's preferred vendor, vendor code and lead time.
- `parts.unit` is free text, which NetSuite's units type will need mapped.
- ECO implement commits all at once, in one Postgres function, so it is a
  reliable moment to export a released BOM.
- `GET /api/boms/[bomId]/export` writes a generic CSV with a Cost Basis
  column. Useful to a person and to the BOM line import; not an ERP import.

**Not there yet:**

- **No item type an ERP can use.** `parts.category` is a fixed list
  (Manufactured, Purchased, Standard hardware, Raw material, Sub-assembly).
  "Manufactured" here means _custom-designed_, which is not NetSuite's
  make/buy: a machined bracket bought from a shop is an Inventory Item in
  NetSuite. So category does not map to NetSuite's item type directly. See
  §2, Stage 1.
- **No attributes beyond the fixed columns.** PACE's NetSuite design carries
  product line (NetSuite's Class), item category, hazmat flag, country of
  origin and tariff (HTS) code on every item. Parts have none of them, and
  custom fields apply to files only (`metadata_values` keys on `fileId`).
- **No ERP-shaped export** and no file listing which items NetSuite has to
  create before a BOM can be imported.
- **No way to bring NetSuite's identifiers back.** Nothing reads a NetSuite
  export, so `externalId` will keep holding QuickBooks names after the
  NetSuite migration.
- **No machine-to-machine auth.** Every route needs a browser session
  (`cad-erp-integration.md`, blocker 4). Only matters for Stage 5.

---

## 2. The stages

In order. Stages 1–4 are all manual hand-offs through CSV, which
`cad-erp-integration.md` already calls a legitimate steady state for a team
releasing a handful of BOM revisions a month. Stage 5 waits until that hurts.

### Stage 1 — The item attributes an ERP needs

**Built by process-products Stages 1 and 2a, not here.** Workspace-defined
part categories and custom fields on parts are the right home for these, and a separate
"ERP fields" feature would be a second copy. What this plan adds is two
settings on what those stages build:

- **On a part category: its ERP item type** (`part_categories.erpItemType`).
  One of `ASSEMBLY`, `INVENTORY`, `NON_INVENTORY`, `OTHER`, neutral names a
  layout maps to NetSuite's. A part whose category says `INVENTORY` but that has a released BOM is exported as an
  assembly and the export says so, because the BOM is the stronger fact.
- **On a part custom field: an optional export column name**
  (`part_fields.exportColumn`). A field with
  one is written to the export under that name; a field without one is not
  exported. This is how product line, hazmat, country of origin and HTS reach
  NetSuite without any of them being a hard-coded column.

For a workspace that takes values from a list in the ERP (NetSuite Class,
item category), use a `SELECT` field whose options match the ERP list's names
exactly. NetSuite's CSV import matches list fields by name. Keep the list in
the ERP authoritative; PACE's options are a copy and the import fails loudly
on a mismatch, which is the right failure.

**Until those stages land**, the export (Stage 2) can still run: item type
falls back to "has a released BOM → assembly, otherwise inventory", and
custom attributes are simply absent.

### Stage 2 — A neutral export of a released BOM and its items

From a released BOM, or from an implemented ECO (every BOM it released),
produce two record sets:

**Items** — every part the BOM touches that is new or changed since the
last export, one row each:

| Neutral field      | From                                        |
| ------------------ | ------------------------------------------- |
| `externalId`       | `parts.externalId`, blank if not linked     |
| `partNumber`       | `parts.partNumber`                          |
| `revision`         | `parts.revision`                            |
| `name`             | `parts.name`                                |
| `description`      | `parts.description`                         |
| `erpItemType`      | category setting (Stage 1), or the BOM rule |
| `unit`             | `parts.unit`                                |
| `forSale`          | `parts.isEndItem`                           |
| `preferredVendor`  | primary `part_vendors` link's vendor name   |
| `vendorPartNumber` | the same link                               |
| `leadTimeDays`     | the same link                               |
| custom fields      | each part field with an export column name  |

**BOM revision** — one header plus its lines:

| Neutral field  | From                                                       |
| -------------- | ---------------------------------------------------------- |
| assembly item  | the BOM's part (`boms.partId`): its `externalId`           |
| revision name  | the BOM's revision                                         |
| effective from | the ECO's date, for `IMMEDIATE` and `DATE` only            |
| line component | the line's part, or the linked BOM's part, by `externalId` |
| line quantity  | `bom_items.quantity`                                       |
| line unit      | the line's unit                                            |

Things to get right:

- **No cost column, anywhere.** Rule 3. A test asserts the core shape has no
  cost field, so adding one is a deliberate act with a failing test to delete.
- **Unlinked items are listed first, not hidden.** An ERP BOM import fails on
  a component the ERP does not have. The export opens with the parts that
  have no `externalId`, so the person creates those items first.
- **Option lines are left out of the BOM revision and listed separately.**
  Only one member of an option group ships; NetSuite would build every one.
  Base configuration only, until the open question in §3 is answered.
- **Serial and use-up effectivity are not computed.** The export leaves the
  effective date blank and says "from serial N1S-0470: set it in the ERP", the
  same stance as [`effectivity.ts`](<../../src/app/(dashboard)/ecos/effectivity.ts>).
- **Draft and in-review BOMs are refused.** Only what is released goes to an
  ERP.
- **Every export is an audit event** (`logAudit`), with the BOM, the ECO if
  any, and the layout.
- Code: `src/lib/erp-export/` holds the neutral builder (pure, tested) and
  one file per layout. The route is a wrapped `GET` under `src/app/api/boms/`
  and `src/app/api/ecos/`, gated on BOM view.

### Stage 3 — The NetSuite layout

One layout file that renames and reshapes the neutral records into NetSuite's
CSV Import Assistant files: an items file (assembly and inventory items),
and a BOM / BOM revision file with its components.

**Get the column headers from a real NetSuite account before writing it.**
The import field names, and whether the account uses advanced BOMs (Bill of
Materials and BOM Revision records) or the older member list on the assembly,
depend on how NetSuite is configured. A layout written from documentation and
not tested against a sample import is the "built, then not trusted, then
bypassed with a spreadsheet" outcome the CAD/ERP plan warns about.

Also from the NetSuite side: the units type for each `parts.unit` value, and
which location a new BOM is assigned to. Both are ERP configuration, held as
workspace settings on the layout. PACE does not model locations.

### Stage 4 — Bringing NetSuite's identifiers and cost back

A NetSuite item export (a saved search as CSV) read by
`POST /api/parts/import`, detected the same way the QuickBooks file is
([`quickbooks-import.ts`](../../src/lib/quickbooks-import.ts)). Update-only,
like that importer. It sets:

- **`externalId` to NetSuite's internal ID**, not its item name. The internal
  ID survives a rename; the name is what broke matching in the first place.
- **`unitCost`** when the workspace's cost source is `LOCKED`. This is the
  inward cost flow the ownership decision calls the point of the integration.
- The primary vendor link's cost and lead time, under the same rule the
  QuickBooks importer follows for an existing link (see the CAD/ERP plan).

**The one-time re-key.** Today's `externalId` values are QuickBooks item
names. The first NetSuite import matches each NetSuite row to a part by the
name the item was migrated under, writes the internal ID over it, and reports
every part it could not match. After that it matches on internal ID only.
Run it once the NetSuite item master is loaded, and not before.

This is also where the "a new part has no number until the ERP issues one"
question gets answered in practice: a part created in PACE with a placeholder
number is exported in Stage 2 as unlinked, created in NetSuite, and linked
here when its internal ID comes back. Whether the placeholder is then
renumbered to NetSuite's item name is the open question below.

### Stage 5 — Automation, only when the manual hand-off hurts

Unchanged from [`cad-erp-integration.md`](cad-erp-integration.md) step 8:
service-account auth (an API-key variant of `withTenant` resolving to a
narrow synthetic user), then either a push on ECO implement or a middleware
tool (Celigo, Boomi) pulling the Stage 2 export. Both carry the same neutral
records, so nothing above is thrown away.

For NetSuite workspaces, [`mrp-netsuite.md`](mrp-netsuite.md) Stage 2 builds
the API connection this stage needs, so the hand-offs can move onto it.

---

## 3. Open questions

1. **Placeholder part numbers.** When NetSuite owns numbering, does a new
   part wait for its number, or carry a placeholder that Stage 4 renumbers?
   Renumbering a released part is a change to the engineering record, so it
   likely needs an ECO or a dedicated "adopt ERP number" action.
2. **Option lines.** Base configuration only, with order entry adding the
   variant? To settle with whoever configures NetSuite.
3. **Routings.** If assembly runs as NetSuite work orders with routings,
   the routings live in NetSuite. PACE should not grow operations
   or work centres to feed them.
4. **Revision in the item name.** The 14 archive parts whose QuickBooks name
   embeds the revision: does NetSuite keep one item per revision, or one item
   with BOM revisions? This decides how Stage 4 re-keys them.

## 4. What this rules out

- Any export column carrying PACE cost.
- Matching on part number in the export or the import.
- NetSuite field names in `src/lib/erp-export/`'s core, or in the schema.
- Locations, lots, routings or work orders modelled in PACE to feed the ERP.
  Each is an ERP fact; see the ownership decision.
