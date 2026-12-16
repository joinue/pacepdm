import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * `implement_eco` releases listed files and files linked to listed parts, but
 * only ones it finds in WIP and not checked out — anything else it skipped
 * without saying so, and it released trashed files and parts. The ECO went to
 * IMPLEMENTED either way. This names all of that before it can happen.
 */

const state = vi.hoisted(() => ({ fake: null as unknown as FakeSupabase }));
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));

import { checkEcoRelease, describeBlockers, fillPartRevisions } from "./eco-release-check";

const TENANT = "tenant-a";

function file(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    tenantId: TENANT,
    name: `${id}.SLDDRW`,
    lifecycleState: "WIP",
    isCheckedOut: false,
    deletedAt: null,
    createdById: "user-1",
    checkedOutBy: null,
    ...extra,
  };
}

beforeEach(() => {
  state.fake = createFakeSupabase({
    eco_items: [
      { id: "i-1", ecoId: "eco-1", fileId: "bracket", partId: null, toRevision: null },
      { id: "i-2", ecoId: "eco-1", fileId: null, partId: "part-1", toRevision: "C" },
    ],
    parts: [
      { id: "part-1", tenantId: TENANT, partNumber: "PN-1042", revision: "B", deletedAt: null },
    ],
    part_files: [{ id: "pf-1", partId: "part-1", fileId: "plate" }],
    files: [file("bracket"), file("plate")],
  });
});

const files = () => state.fake.tables.files;

describe("checkEcoRelease", () => {
  it("releases listed and part-linked files in WIP, with nothing blocking", async () => {
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.blockers).toEqual([]);
    expect(plan.filesToRelease.map((f) => f.id).sort()).toEqual(["bracket", "plate"]);
  });

  it("does not count an already released file as a release, nor block on it", async () => {
    files()[0].lifecycleState = "Released";
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.blockers).toEqual([]);
    expect(plan.filesToRelease.map((f) => f.id)).toEqual(["plate"]);
  });

  it("names a checked-out file and who holds it", async () => {
    Object.assign(files()[0], { isCheckedOut: true, checkedOutBy: { fullName: "Bob" } });

    const atSubmit = await checkEcoRelease(TENANT, "eco-1", "submit");
    const atImplement = await checkEcoRelease(TENANT, "eco-1", "implement");

    expect(atSubmit.blockers).toEqual([
      expect.stringMatching(/bracket.SLDDRW is checked out by Bob. Check it in first/),
    ]);
    expect(atImplement.blockers).toEqual([expect.stringMatching(/Undo the checkout/)]);
    expect(atImplement.filesToRelease.map((f) => f.id)).toEqual(["plate"]);
  });

  it("names a file in a state implement would leave untouched, and which part it came through", async () => {
    files()[1].lifecycleState = "In Review";
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([
      expect.stringMatching(
        /plate.SLDDRW \(linked to PN-1042\) is In Review.*unlink it from PN-1042/
      ),
    ]);
  });

  it("names files and parts in the trash", async () => {
    files()[0].deletedAt = "2026-09-01T00:00:00Z";
    state.fake.tables.parts[0].deletedAt = "2026-09-01T00:00:00Z";
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.blockers).toEqual(
      expect.arrayContaining([
        "Part PN-1042 is in the trash. Restore it, or remove it from the ECO.",
        expect.stringMatching(/bracket.SLDDRW is in the trash/),
      ])
    );
  });

  it("names a file whose own lifecycle change is awaiting approval", async () => {
    state.fake.tables.approval_requests = [
      { id: "r-1", tenantId: TENANT, entityType: "file", entityId: "plate", status: "PENDING" },
    ];
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([expect.stringMatching(/plate.SLDDRW.*awaiting approval/)]);
  });

  it("does not read another tenant's files", async () => {
    files()[0].tenantId = "tenant-b";
    files()[0].deletedAt = "2026-09-01T00:00:00Z";
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.blockers).toEqual([]);
  });
});

/**
 * An ECO that would change nothing. ECO-0012 in the review listed one drawing
 * that was Released and untouched, and went Submit, Approve, Mark Implemented:
 * "ECO implemented", a Release, and the drawing's only version stamped
 * "Released by ECO-0012". Nothing about the drawing had changed.
 *
 * An already-released file is still fine beside something that does change:
 * a part carries several documents and one of them was revised.
 */
describe("checkEcoRelease — an ECO that would change nothing", () => {
  /** One file item, Released and untouched: the shape of ECO-0012. */
  function onlyAReleasedDrawing() {
    state.fake.tables.eco_items = [
      { id: "i-1", ecoId: "eco-1", fileId: "spacer", partId: null, bomId: null, toRevision: null },
    ];
    state.fake.tables.files = [file("spacer", { lifecycleState: "Released" })];
  }

  it("is refused at submit, naming the file and what to do", async () => {
    onlyAReleasedDrawing();
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([
      "Nothing on this ECO has changed since it was last released. Start the next revision of " +
        "spacer.SLDDRW, check in the change, then submit.",
    ]);
    expect(plan.filesToRelease).toEqual([]);
    expect(plan.filesUnchanged).toEqual([{ id: "spacer", name: "spacer.SLDDRW" }]);
  });

  it("is refused at implement too, for one submitted before this rule", async () => {
    onlyAReleasedDrawing();
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.blockers).toEqual([
      expect.stringMatching(
        /implementing it would release nothing\. Have an approver reject it.*next revision of spacer\.SLDDRW/
      ),
    ]);
  });

  it("goes through when one of a part's two documents changed, and says which did not", async () => {
    // The fixture's part-1 links `plate`. Give it a second, untouched drawing.
    state.fake.tables.eco_items = [
      { id: "i-2", ecoId: "eco-1", fileId: null, partId: "part-1", bomId: null, toRevision: "C" },
    ];
    state.fake.tables.part_files.push({ id: "pf-2", partId: "part-1", fileId: "bracket" });
    files()[0].lifecycleState = "Released";

    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");

    expect(plan.blockers).toEqual([]);
    expect(plan.filesToRelease.map((f) => f.id)).toEqual(["plate"]);
    expect(plan.filesUnchanged.map((f) => f.id)).toEqual(["bracket"]);
    expect(plan.partsToRelease).toEqual([{ id: "part-1", partNumber: "PN-1042", toRevision: "C" }]);
  });

  it("counts a part's new revision as a change even when none of its documents changed", async () => {
    state.fake.tables.eco_items = [
      { id: "i-2", ecoId: "eco-1", fileId: null, partId: "part-1", bomId: null, toRevision: "C" },
    ];
    state.fake.tables.files = [file("plate", { lifecycleState: "Released" })];
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([]);
  });

  it("counts a BOM it will release as a change, and not one already released", async () => {
    state.fake.tables.eco_items = [
      { id: "i-3", ecoId: "eco-1", fileId: null, partId: null, bomId: "bom-1", toRevision: null },
    ];
    state.fake.tables.files = [];
    state.fake.tables.boms = [
      {
        id: "bom-1",
        tenantId: TENANT,
        name: "Bracket assembly",
        status: "APPROVED",
        deletedAt: null,
      },
    ];

    const going = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(going.blockers).toEqual([]);
    expect(going.bomsToRelease).toEqual([{ id: "bom-1", name: "Bracket assembly" }]);

    state.fake.tables.boms[0].status = "RELEASED";
    const nothing = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(nothing.blockers).toEqual([
      expect.stringMatching(/^Nothing on this ECO has changed since it was last released/),
    ]);
  });

  it("says an ECO with no items has none, instead of talking about revisions", async () => {
    state.fake.tables.eco_items = [];
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([
      "This ECO has no items. Add the part, file or BOM it changes, then submit.",
    ]);
  });

  it("is not added on top of other problems: those are the list to fix", async () => {
    onlyAReleasedDrawing();
    state.fake.tables.eco_items.push({
      id: "i-9",
      ecoId: "eco-1",
      fileId: "held",
      partId: null,
      bomId: null,
      toRevision: null,
    });
    state.fake.tables.files.push(
      file("held", { isCheckedOut: true, checkedOutBy: { fullName: "Bob" } })
    );
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([expect.stringMatching(/held\.SLDDRW is checked out by Bob/)]);
  });
});

/**
 * `implement_eco` bumped a part's revision itself when the item named none,
 * with `chr(ascii + 1)` — raising on R3, 01 or Z and landing on reserved
 * letters — and never checked one that was named. An approved ECO that failed
 * there was stuck for good (AUD-003 CHG-3).
 */
describe("checkEcoRelease — part revisions", () => {
  const partItem = () => state.fake.tables.eco_items[1];
  const part = () => state.fake.tables.parts[0];

  it("works out the next revision for an item that names none, by the ASME rules", async () => {
    partItem().toRevision = null;
    part().revision = "H";
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([]);
    // Not I, which the old bump would have used.
    expect(plan.revisionsToFill).toEqual([
      { itemId: "i-2", partNumber: "PN-1042", toRevision: "J" },
    ]);
  });

  /**
   * A new part's first release is not a change to it, so it keeps the
   * revision it was created with (docs/decisions/revisions.md). Only once the
   * database's function agrees (migration 081): before that the old rule
   * stands, or an approved ECO would be refused at the last step.
   */
  describe("a part that has never been released", () => {
    const databaseAllowsIt = () => {
      state.fake.rpcResults.implement_eco_capabilities = {
        data: { firstReleaseKeepsRevision: true },
        error: null,
      };
    };

    it("is released at the revision it was created with", async () => {
      databaseAllowsIt();
      partItem().toRevision = null;
      Object.assign(part(), { revision: "A", lifecycleState: "WIP" });

      const plan = await checkEcoRelease(TENANT, "eco-1", "submit");

      expect(plan.blockers).toEqual([]);
      expect(plan.revisionsToFill).toEqual([
        { itemId: "i-2", partNumber: "PN-1042", toRevision: "A" },
      ]);
      expect(plan.partsToRelease).toEqual([expect.objectContaining({ toRevision: "A" })]);
    });

    it("may name that same revision, or a later one", async () => {
      databaseAllowsIt();
      Object.assign(part(), { revision: "R2", lifecycleState: "WIP" });

      partItem().toRevision = "R2";
      expect((await checkEcoRelease(TENANT, "eco-1", "submit")).blockers).toEqual([]);
      partItem().toRevision = "R3";
      expect((await checkEcoRelease(TENANT, "eco-1", "submit")).blockers).toEqual([]);
    });

    it("still has to move on once it has been released", async () => {
      databaseAllowsIt();
      partItem().toRevision = "R2";
      Object.assign(part(), { revision: "R2", lifecycleState: "Released" });

      expect((await checkEcoRelease(TENANT, "eco-1", "submit")).blockers).toEqual([
        expect.stringMatching(/cannot be released as the same revision/),
      ]);
    });

    it("keeps the old rule while the database has not been updated", async () => {
      partItem().toRevision = null;
      Object.assign(part(), { revision: "A", lifecycleState: "WIP" });

      const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
      expect(plan.revisionsToFill).toEqual([expect.objectContaining({ toRevision: "B" })]);
    });
  });

  it("follows a prefixed revision on, where the old bump raised", async () => {
    partItem().toRevision = null;
    part().revision = "R3";
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.revisionsToFill).toEqual([expect.objectContaining({ toRevision: "R4" })]);
  });

  it("names a revision it cannot follow on from, and how to fix it at each moment", async () => {
    partItem().toRevision = null;
    part().revision = "Z";

    const atSubmit = await checkEcoRelease(TENANT, "eco-1", "submit");
    const atImplement = await checkEcoRelease(TENANT, "eco-1", "implement");

    expect(atSubmit.blockers).toEqual([
      expect.stringMatching(
        /PN-1042 is at revision Z, which cannot be followed on from automatically. Remove the part/
      ),
    ]);
    expect(atImplement.blockers).toEqual([
      expect.stringMatching(/Have an approver reject the ECO/),
    ]);
    expect(atSubmit.revisionsToFill).toEqual([]);
  });

  it("leaves an explicit revision alone when it is later", async () => {
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([]);
    expect(plan.revisionsToFill).toEqual([]);
  });

  it("refuses releasing a part as the revision it is already at", async () => {
    partItem().toRevision = "b";
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.blockers).toEqual([
      expect.stringMatching(
        /PN-1042 is at revision B, so it cannot be released as the same revision/
      ),
    ]);
  });

  it("refuses a revision that goes backwards", async () => {
    part().revision = "D";
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([
      expect.stringMatching(/cannot be released as revision C, which comes before it/),
    ]);
  });
});

describe("fillPartRevisions", () => {
  it("writes each worked-out revision onto its item, on this ECO only", async () => {
    const items = state.fake.tables.eco_items;
    items[1].toRevision = null;
    items.push({ id: "i-9", ecoId: "eco-other", fileId: null, partId: "part-1", toRevision: null });

    await fillPartRevisions("eco-1", [
      { itemId: "i-2", partNumber: "PN-1042", toRevision: "C" },
      { itemId: "i-9", partNumber: "PN-1042", toRevision: "C" },
    ]);

    expect(items.find((i) => i.id === "i-2")?.toRevision).toBe("C");
    expect(items.find((i) => i.id === "i-9")?.toRevision).toBeNull();
  });
});

describe("describeBlockers", () => {
  it("shows the first four and counts the rest", () => {
    const message = describeBlockers("ECO-1 cannot be submitted yet", [
      "A.",
      "B.",
      "C.",
      "D.",
      "E.",
      "F.",
    ]);
    expect(message).toBe(
      "ECO-1 cannot be submitted yet: A. B. C. D. And 2 more — see the details."
    );
  });
});

/**
 * An item is added as Add, Modify or Remove, and the choice was never read:
 * a part put on an ECO as "Remove" was released like any other. With
 * migration 083 it is made Obsolete instead, and the plan says so.
 */
describe("items added as Remove", () => {
  const live = (flags: Record<string, boolean>) => {
    state.fake.rpcResults.implement_eco_capabilities = { data: flags, error: null };
  };
  const all = {
    firstReleaseKeepsRevision: true,
    removeMakesObsolete: true,
    itemCarriesChanges: true,
  };

  beforeEach(() => {
    state.fake = createFakeSupabase({
      eco_items: [
        {
          id: "i-1",
          ecoId: "eco-1",
          partId: "part-1",
          fileId: null,
          bomId: null,
          changeType: "REMOVE",
          toRevision: null,
        },
      ],
      parts: [
        {
          id: "part-1",
          tenantId: TENANT,
          partNumber: "PN-1042",
          revision: "B",
          lifecycleState: "Released",
          deletedAt: null,
        },
      ],
      part_files: [{ id: "pf-1", partId: "part-1", fileId: "plate" }],
      files: [file("plate"), file("old", { lifecycleState: "Released" })],
      boms: [
        { id: "bom-1", tenantId: TENANT, name: "Gearbox", status: "RELEASED", deletedAt: null },
        { id: "bom-2", tenantId: TENANT, name: "Frame", status: "DRAFT", deletedAt: null },
      ],
    });
    live(all);
  });
  const items = () => state.fake.tables.eco_items;

  it("makes the part obsolete: no revision is asked for and nothing is released", async () => {
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.blockers).toEqual([]);
    expect(plan.toObsolete.parts).toEqual([{ id: "part-1", partNumber: "PN-1042" }]);
    expect(plan.partsToRelease).toEqual([]);
    expect(plan.revisionsToFill).toEqual([]);
  });

  /** A removed part's drawing may document other parts. */
  it("leaves the removed part's linked files out of it", async () => {
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.filesToRelease).toEqual([]);
    expect(plan.toObsolete.files).toEqual([]);
  });

  it("does nothing to a part that is already obsolete, and says the ECO changes nothing", async () => {
    state.fake.tables.parts[0].lifecycleState = "Obsolete";
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.toObsolete.parts).toEqual([]);
    expect(plan.blockers).toHaveLength(1);
  });

  it("makes a listed file obsolete, and refuses one that is checked out", async () => {
    items().push({
      id: "i-2",
      ecoId: "eco-1",
      partId: null,
      fileId: "old",
      bomId: null,
      changeType: "REMOVE",
      toRevision: null,
    });
    expect((await checkEcoRelease(TENANT, "eco-1", "implement")).toObsolete.files).toEqual([
      { id: "old", name: "old.SLDDRW" },
    ]);

    Object.assign(state.fake.tables.files[1], {
      isCheckedOut: true,
      checkedOutBy: { fullName: "Bob" },
    });
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.toObsolete.files).toEqual([]);
    expect(plan.blockers).toEqual([
      expect.stringMatching(/old.SLDDRW is checked out by Bob, so it cannot be made obsolete/),
    ]);
  });

  it("makes a released BOM obsolete, and refuses to remove one that was never released", async () => {
    items().push(
      {
        id: "i-3",
        ecoId: "eco-1",
        partId: null,
        fileId: null,
        bomId: "bom-1",
        changeType: "REMOVE",
        toRevision: null,
      },
      {
        id: "i-4",
        ecoId: "eco-1",
        partId: null,
        fileId: null,
        bomId: "bom-2",
        changeType: "REMOVE",
        toRevision: null,
      }
    );
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.toObsolete.boms).toEqual([{ id: "bom-1", name: "Gearbox" }]);
    // The draft is neither released nor obsoleted: it is named as a blocker.
    expect(plan.bomsToRelease).toEqual([]);
    expect(plan.blockers).toEqual([expect.stringMatching(/BOM Frame .* has not been released/)]);
  });

  /**
   * On a database one step behind, the function would release the part. The
   * ECO is stopped at submit, before anyone approves it.
   */
  it("refuses a Remove item until the database can act on it", async () => {
    live({ firstReleaseKeepsRevision: true });
    const plan = await checkEcoRelease(TENANT, "eco-1", "submit");
    expect(plan.blockers).toEqual([expect.stringMatching(/migration 083.*released instead/)]);
  });
});

/** A part item carries the design fields it changes (migration 083). */
describe("field changes on a part item", () => {
  beforeEach(() => {
    state.fake.tables.eco_items[1].proposedChanges = { material: "AL7075", partNumber: "HACK" };
  });

  it("puts the changes in the plan, read down to the design fields", async () => {
    state.fake.rpcResults.implement_eco_capabilities = {
      data: {
        firstReleaseKeepsRevision: true,
        removeMakesObsolete: true,
        itemCarriesChanges: true,
      },
      error: null,
    };
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.partsToRelease).toEqual([
      { id: "part-1", partNumber: "PN-1042", toRevision: "C", changes: { material: "AL7075" } },
    ]);
  });

  it("promises none on a database that would not apply them", async () => {
    const plan = await checkEcoRelease(TENANT, "eco-1", "implement");
    expect(plan.partsToRelease[0].changes).toBeUndefined();
  });
});
