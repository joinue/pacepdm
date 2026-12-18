# MRP — planning against released BOMs, with NetSuite as the first data source

**Started:** 2026-12-18 · **Last updated:** 2026-12-18 · **Status:** Proposal.
The ownership setting is decided; nothing built. Effort figures are rough, from the pace of the last eight months.

<!-- plan-metrics
erp-external-id: 1
erp-export-layout-files: 0
mrp-engine-files: 0
-->

> Verified by `npm run lint:plans`. `mrp-engine-files` counts files in
> `src/lib/mrp/` and stays 0 until Stage 4 starts. `erp-export-layout-files` is
> asserted here because Stage 2 below depends on
> [`erp-export.md`](erp-export.md) Stages 2–4 having landed.

The question that started this: _how far is PACE from MRP, and how well could
it work with NetSuite, both now and for NetSuite customers once PACE has MRP
of its own?_

The short answer: the hardest input, a released multi-level BOM, already
exists. What is missing is stock on hand, demand and open supply, plus the
planning settings on each part and the engine itself. For a workspace with an
ERP, all four of those inputs belong to the ERP, so PACE reads them and plans.
For a workspace with no ERP, PACE would one day hold them itself. The planning
engine is the same either way. Only where the numbers come from changes.

The pitch to a NetSuite customer is not "replace NetSuite's planning". It is
planning that knows about engineering change. NetSuite plans from the item
record; PACE knows that revision C is released, that an ECO says use up
revision B stock first, and which open ECOs are about to change a BOM.

## 1. Where things stand (checked 2026-12-18)

- **Released BOMs** with quantities, revisions and option lines: `boms`,
  `bom_items`, the revision lineage. The rollup in `src/lib/bom-rollup.ts`
  already walks a multi-level structure.
- **Vendor links** on each part: `part_vendors` carries `leadTimeDays` and
  `unitCost`.
- **`externalId`** on `parts` and `boms`, the join key to the ERP
  ([`erp-ownership.md`](../decisions/erp-ownership.md)).
- **Effectivity is stored on ECOs** (`effectivityType`, `effectiveFrom`,
  `effectiveSerial`) and nothing reads it
  ([`change-control.md`](change-control.md), item 3).
- **The ERP export is a proposal** ([`erp-export.md`](erp-export.md)): CSV
  hand-offs of items and released BOMs, then NetSuite internal IDs read back
  into `externalId`. Nothing built.

Not present at all: stock on hand, sales orders or a forecast, open purchase
or work orders, planning settings on a part (make or buy, minimum order,
order multiple, safety stock, scrap), and any NetSuite API connection.

## 2. The rules this plan follows

From [`erp-ownership.md`](../decisions/erp-ownership.md), plus one new rule
that the ownership decision now records:

1. **One owner per fact.** Stock, open orders and demand have exactly one
   owner per workspace, set by one workspace setting, `operationsSource`:
   `ERP` (PACE reads them and never edits them) or `PACE` (PACE holds them,
   for a workspace with no ERP or one leaving it). One setting covers stock,
   open orders, demand and the planning settings together; see
   [`erp-ownership.md`](../decisions/erp-ownership.md). The column is added
   in Stage 3.
2. **Join on `externalId`.** Every row read from NetSuite matches a part by
   NetSuite's internal ID. A part without one is not planned against ERP
   data, and the planning view says so.
3. **PACE cost never flows outward.** A purchase order PACE creates in
   NetSuite carries no price. NetSuite fills it from its own vendor pricing.
4. **ERP data in PACE is a snapshot, not a record.** Every value read from
   the ERP is stored with the time it was read, and every screen that shows
   one shows that time.
5. **Write-back creates drafts.** PACE proposes; a person in the ERP releases.
   Nothing PACE writes to NetSuite is a firm order without that step.

## 3. The stages

### Stage 1 — Planning settings on a part (1–2 weeks)

Typed columns on `parts`, because the engine computes with them: make or buy,
minimum order quantity, order multiple, safety stock, scrap or yield
percentage, and a planning lead time for made parts (bought parts use the
primary vendor link's `leadTimeDays`).

In ERP mode these are owned by the ERP and read in Stage 3; in PACE mode they
are edited here. The same rule as cost: one owner per workspace.

Check against [`process-products.md`](process-products.md) Stage 1 first. If
a workspace's part categories already carry "made" or "bought", make or buy
should default from the category and not be typed twice.

### Stage 2 — The NetSuite connection (2–3 weeks)

**Depends on [`erp-export.md`](erp-export.md) Stage 4**, which puts NetSuite
internal IDs into `externalId`. Without them nothing can be joined.

- **Sign-in.** OAuth 2.0 machine-to-machine (client credentials with a
  certificate), from an integration record the customer's NetSuite admin
  creates. Credentials stored per tenant, encrypted, never sent to the
  browser. A settings page to connect, test and disconnect.
- **Reads.** SuiteQL through the REST API, which returns pages of at most
  1,000 rows: the same trap as PostgREST, so the client pages every query
  and has a test that proves it.
- **Writes.** The REST record API.
- **Limits.** NetSuite caps how many requests an account runs at once, and
  the customer's other integrations share that cap. The client runs one
  request at a time per tenant and backs off on a 429.
- **Mapping.** Every account is configured differently. A per-tenant screen
  maps NetSuite locations and subsidiaries to what PACE plans, and NetSuite
  units of measure to `parts.unit`. Expect this to be most of the stage.

**Get field and table names from a real account before writing queries.**
PACE Technologies' own NetSuite sandbox is the obvious first test account;
treat its configuration as one customer's, not the product's.

This stage also covers what `erp-export.md` Stage 5 calls service-account
auth for NetSuite workspaces. Once it lands, the CSV hand-offs in that plan
can become API calls over the same neutral records.

### Stage 3 — Reading the planning inputs (2–3 weeks)

The same migration adds `operationsSource` to `tenants`, default `PACE`.
Syncing is offered only to a workspace set to `ERP`.

Read-only snapshot tables, tenant-scoped, RLS on with no policies, each row
stamped with the time it was read:

- stock on hand by part and location,
- open purchase orders: quantity still due and expected date,
- open work orders: quantity still due and due date,
- demand: open sales orders, and a forecast if the workspace keeps one
  (NetSuite's demand plan, or a forecast entered in PACE),
- the Stage 1 planning settings, where the ERP owns them.

A nightly cron and a "sync now" button. Full read once, then only rows
modified since the last read. A failed sync leaves the last good snapshot in
place and says how old it is. Hourly is plenty for planning; real-time is
Stage 7.

### Stage 4 — The planning engine (2–3 weeks)

Pure functions in `src/lib/mrp/`, handed data and returning planned orders,
tested like `bom-rollup.ts`. Same split as the rollup: the engine does not
know where a number came from; the route does.

- Explode released BOMs level by level, a part's level being its deepest use
  anywhere, so each part is netted once.
- Gross to net: demand, minus stock, minus open supply, plus safety stock.
- Offset each shortage by lead time; round by minimum order and order
  multiple; add scrap.
- **Option lines:** only one member of a group ships. Plan the base
  configuration unless the demand names the option.
- **Pegging.** Every planned order records the demand it serves, so the view
  can answer "why does it want 40 of these?".
- **Revisions.** Plan the released revision. Where an ECO says use-up, plan
  the old revision's stock to be consumed first, and show when it runs out.

### Stage 5 — The planning view (1–2 weeks)

A dashboard page: suggested purchases and builds, shortages, orders that need
expediting or are no longer needed, each with its pegging. The snapshot's age
in the header. Runs on demand; nothing is ordered from this page except
through Stage 6.

### Stage 6 — Writing suggestions back to NetSuite (1–2 weeks)

From selected suggestions, create purchase orders (bought parts) and work
orders (made parts) in NetSuite, unreleased, for someone there to approve.

- Idempotent: each suggestion carries a request key, so a retry does not
  create a second order. Same pattern as `clientRequestKey`.
- No price on the purchase order (rule 3).
- Audit-logged in PACE, with the NetSuite record's ID.
- The vendor is the part's primary vendor link. Quoting and RFQs are out of
  scope here.

### Stage 7 — Later, when the earlier stages are in use

- **Real-time updates.** NetSuite sends nothing out by itself. A small script
  installed in the customer's account, packaged as a SuiteApp, could tell
  PACE when stock or orders change.
- **The "Built for NetSuite" listing.** Oracle's partner programme and
  review. Mostly calendar time and fees, not engineering.
- **PACE-owned stock and orders,** for workspaces with no ERP: receiving,
  issuing, purchase and work orders held here. Its own plan, and only once
  the planning side has users. Reading from PACE's own tables in place of
  the snapshot is the only change the engine sees.

**Total to a usable NetSuite-connected MRP: roughly 2–3 months** after
`erp-export.md` Stage 4.

## 4. Open questions

1. **Use-up effectivity.** The ownership decision rules out computing "is
   this in effect?" for use-up, because the stock level is in the ERP. With a
   stock snapshot PACE can _project_ when old stock runs out. That is a
   forecast with a date on it, not a claim about what is being built, and it
   should be labelled as one. Settle that wording before Stage 4 ships it.
2. **Where demand comes from** for a workspace that does not keep sales
   orders in NetSuite: a forecast entered in PACE, or a CSV upload?
3. **Routings.** `erp-export.md` rules out modelling routings in PACE. The
   engine uses a single planning lead time for made parts. Is that enough
   for the first customers?

## 5. What this rules out

- Editing ERP-owned stock, orders or demand from PACE in ERP mode.
- A price on any order PACE writes to the ERP.
- Matching ERP rows to parts by part number.
- Firm orders created in the ERP without a person releasing them there.
- NetSuite field names in `src/lib/mrp/`. The engine takes neutral inputs;
  NetSuite knowledge lives in the connector.
