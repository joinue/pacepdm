import { describe, it, expect } from "vitest";
import {
  describeHistoryRow,
  type AuditRow,
  type FileVersionFact,
  type HistoryContext,
  type HistoryRecordType,
} from "./record-history-text";

/**
 * A record's history, one sentence a row. The rows below are the shapes the
 * app really writes (copied from the review workspace's bracket drawing, its
 * part and its ECO), so a sentence here is the sentence a person reads.
 *
 * Revisions are `R2` and `Z` where a letter is derived: the letter of a
 * release comes from the version rows, never from arithmetic on another one.
 */

const FILE = "file-1";
const PART = "part-1";
const ECO = "eco-1";
const BOM = "bom-1";

let seq = 0;
function row(
  action: string,
  details: Record<string, unknown> | null,
  over: Partial<AuditRow> = {}
): AuditRow {
  return {
    id: `row-${++seq}`,
    action,
    entityType: action.split(".")[0],
    entityId: FILE,
    userId: "u-ana",
    details,
    createdAt: "2026-12-16T16:00:00.000",
    ...over,
  };
}

function context(
  type: HistoryRecordType,
  id: string,
  rows: AuditRow[] = [],
  versions: FileVersionFact[] = []
): HistoryContext {
  return {
    subject: { type, id },
    names: {
      people: new Map([
        ["u-ana", "Ana Ruiz"],
        ["u-ben", "Ben Okafor"],
      ]),
      files: new Map([[FILE, "bracket-drawing.pdf"]]),
      parts: new Map([[PART, "RVW-1001"]]),
      ecos: new Map([[ECO, "ECO-0011"]]),
      boms: new Map([[BOM, "Bracket assembly Rev A"]]),
      releases: new Map([[ECO, "rel-1"]]),
    },
    versions: new Map([[FILE, versions]]),
    rows,
  };
}

/** The drawing's versions: 1 and 2 under R1, 3 under R2, 4 under Z. */
const versions: FileVersionFact[] = [
  { version: 1, revision: "R1", comment: "Initial upload", createdAt: "2026-12-16T16:22:46" },
  { version: 2, revision: "R1", comment: "Hole 6.0 -> 6.5 mm", createdAt: "2026-12-16T16:24:32" },
  { version: 3, revision: "R2", comment: null, createdAt: "2026-12-16T16:28:32" },
  { version: 4, revision: "Z", comment: "Early idea", createdAt: "2026-12-16T16:37:17" },
];

const text = (r: AuditRow, ctx: HistoryContext) => describeHistoryRow(r, ctx)?.text;

describe("a file's history", () => {
  const ctx = (rows: AuditRow[] = []) => context("file", FILE, rows, versions);

  it("says an upload, and says when it skipped approval", () => {
    expect(text(row("file.upload", { name: "x", version: 1 }), ctx())).toBe(
      "Uploaded as version 1."
    );
    expect(text(row("file.upload", { version: 1, initialState: "Released" }), ctx())).toBe(
      "Uploaded as version 1, loaded straight in as Released without approval."
    );
  });

  it("quotes the check-in comment, from the version row when the audit row has none", () => {
    const line = describeHistoryRow(row("file.checkin", { version: 2 }), ctx());
    expect(line).toMatchObject({ text: "Checked in version 2.", detail: "Hole 6.0 -> 6.5 mm" });
  });

  it("does not quote the boilerplate comment of a first upload", () => {
    expect(describeHistoryRow(row("file.checkin", { version: 1 }), ctx())!.detail).toBeNull();
  });

  it("says who asked for a release and who approved it, and at which revision", () => {
    const requested = row(
      "file.approval.requested",
      { title: "Approve & Release: bracket-drawing.pdf" },
      { userId: "u-ana", createdAt: "2026-12-16T16:25:35" }
    );
    const approved = row(
      "file.transition.approved",
      { newState: "Released", transition: "Approve & Release" },
      { userId: "u-ben", createdAt: "2026-12-16T16:26:36" }
    );
    const c = ctx([requested, approved]);

    expect(text(requested, c)).toBe("Sent for approval (Approve & Release).");
    // Version 2 was current then, checked in under R1.
    expect(text(approved, c)).toBe(
      "Released as Rev R1. Requested by Ana Ruiz, approved by Ben Okafor."
    );
  });

  it("leaves out the approval-complete row written beside a release", () => {
    const approved = row(
      "file.transition.approved",
      { newState: "Released" },
      { createdAt: "2026-12-16T16:26:36.100" }
    );
    const completed = row(
      "approval.completed",
      { title: "Approve & Release: x", signatureLabel: "Released" },
      { entityType: "file", createdAt: "2026-12-16T16:26:36.400" }
    );
    expect(describeHistoryRow(completed, ctx([approved, completed]))).toBeNull();
    // Without that twin it is the only record of the approval, so it shows.
    expect(text(completed, ctx([completed]))).toBe("Approval complete, signed as “Released”.");
  });

  it("says a reopen starts the next revision, with the letter the next check-in used", () => {
    const reopen = row(
      "file.transition",
      { from: "Released", to: "WIP", transition: "Revise" },
      { createdAt: "2026-12-16T16:37:06" }
    );
    // Version 4 was the next check-in, under Z.
    expect(text(reopen, ctx())).toBe("Reopened to start Rev Z.");
  });

  it("says a reopen starts the next revision when nothing has been checked in since", () => {
    const reopen = row(
      "file.transition",
      { from: "Released", to: "WIP" },
      { createdAt: "2026-12-16T18:00:00" }
    );
    expect(text(reopen, ctx())).toBe("Reopened to start the next revision.");
  });

  it("carries the reason given for a reopen or an obsolete", () => {
    expect(
      describeHistoryRow(
        row(
          "file.transition",
          { from: "Released", to: "WIP", reason: "Customer changed the hole pattern" },
          { createdAt: "2026-12-16T16:37:06" }
        ),
        ctx()
      )!.detail
    ).toBe("Customer changed the hole pattern");
    expect(
      describeHistoryRow(
        row("file.transition", { from: "Released", to: "Obsolete", reason: "Superseded by 1002" }),
        ctx()
      )
    ).toMatchObject({ text: "Made obsolete.", detail: "Superseded by 1002" });
  });

  it("says an ordinary state change plainly", () => {
    expect(text(row("file.transition", { from: "WIP", to: "In Review" }), ctx())).toBe(
      "Moved from WIP to In Review."
    );
  });

  it("links the ECO that released it, with the revision the ECO recorded", () => {
    const line = describeHistoryRow(
      row("file.eco_implemented", {
        ecoId: ECO,
        ecoNumber: "ECO-0011",
        revision: "R2",
        version: 3,
        transitioned: true,
      }),
      ctx()
    );
    expect(line).toEqual({
      text: "Released as Rev R2 by ECO-0011.",
      detail: null,
      link: { href: `/ecos/${ECO}`, label: "ECO-0011" },
    });
  });

  it("says so when an ECO listed the file and changed nothing", () => {
    expect(
      text(
        row("file.eco_implemented", { ecoId: ECO, ecoNumber: "ECO-0012", transitioned: false }),
        ctx()
      )
    ).toBe("Listed on ECO-0012. It was already released, so the ECO did not change it.");
  });

  it("leaves downloads and thumbnail changes to the audit log", () => {
    expect(describeHistoryRow(row("file.download", { version: 3 }), ctx())).toBeNull();
    expect(describeHistoryRow(row("file.thumbnail.regenerated", {}), ctx())).toBeNull();
  });

  it("covers the rest of a file's life", () => {
    expect(text(row("file.checkout", {}), ctx())).toBe("Checked out.");
    expect(text(row("file.undo_checkout", {}), ctx())).toBe(
      "Checkout undone. Nothing was checked in."
    );
    expect(text(row("file.rename", { oldName: "a.pdf", newName: "b.pdf" }), ctx())).toBe(
      "Renamed from “a.pdf” to “b.pdf”."
    );
    expect(text(row("file.move", { toFolder: "/Released" }), ctx())).toBe("Moved to /Released.");
    expect(text(row("file.restore", { fromVersion: 2, newVersion: 5 }), ctx())).toBe(
      "Version 2 restored as version 5."
    );
    expect(text(row("file.delete", {}), ctx())).toBe("Moved to the trash.");
    expect(text(row("share.create", { includeWip: true }, { entityType: "file" }), ctx())).toBe(
      "Share link created, including work in progress."
    );
    expect(text(row("share.revoke", {}, { entityType: "file" }), ctx())).toBe(
      "Share link revoked."
    );
  });

  it("never shows a dotted key for an action nobody has written a sentence for", () => {
    expect(text(row("file.something_new", {}), ctx())).toBe("File Something New.");
  });
});

describe("a part's history", () => {
  const ctx = (rows: AuditRow[] = []) => context("part", PART, rows, versions);
  const onPart = (action: string, details: Record<string, unknown>) =>
    row(action, details, { entityType: "part", entityId: PART });

  it("says how the part reached its revision, with a link to the ECO", () => {
    expect(
      describeHistoryRow(
        onPart("part.eco_released", {
          ecoId: ECO,
          ecoNumber: "ECO-0011",
          fromRevision: "R2",
          toRevision: "Z",
        }),
        ctx()
      )
    ).toEqual({
      text: "Released at Rev Z by ECO-0011 (was Rev R2).",
      detail: null,
      link: { href: `/ecos/${ECO}`, label: "ECO-0011" },
    });
  });

  /** Migration 083: an ECO item carries the design fields it changes. */
  it("says which details the ECO changed with the release, old to new", () => {
    const line = describeHistoryRow(
      onPart("part.eco_released", {
        ecoId: ECO,
        ecoNumber: "ECO-0011",
        fromRevision: "A",
        toRevision: "B",
        changes: { material: "AL7075", weight: 0.75, partNumber: "ignored" },
        previous: { material: "AL6061", weight: 0.5 },
      }),
      ctx()
    );
    expect(line?.text).toBe("Released at Rev B by ECO-0011 (was Rev A).");
    expect(line?.detail).toBe("Material: AL6061 → AL7075; Weight: 0.5 → 0.75");
  });

  it("says when an ECO made the part obsolete", () => {
    expect(
      describeHistoryRow(
        onPart("part.eco_obsoleted", { ecoId: ECO, ecoNumber: "ECO-0011", revision: "B" }),
        ctx()
      )
    ).toMatchObject({
      text: "Made obsolete by ECO-0011 at Rev B.",
      link: { href: `/ecos/${ECO}`, label: "ECO-0011" },
    });
  });

  it("names its documents and vendors as they come and go", () => {
    expect(
      text(
        onPart("part.file_link", {
          fileId: FILE,
          fileName: "bracket-drawing.pdf",
          role: "DRAWING",
        }),
        ctx()
      )
    ).toBe("Linked bracket-drawing.pdf as its drawing.");
    // An older row with no file name: read from the file's id.
    expect(text(onPart("part.file_unlink", { fileId: FILE }), ctx())).toBe(
      "Unlinked bracket-drawing.pdf."
    );
    expect(text(onPart("part.vendor_add", { vendorName: "Acme Machining" }), ctx())).toBe(
      "Added vendor Acme Machining."
    );
  });

  it("lists the fields an edit changed", () => {
    expect(
      text(
        onPart("part.update", {
          changes: { name: { from: "a", to: "b" }, unitCost: { from: 1, to: 2 } },
        }),
        ctx()
      )
    ).toBe("Changed name and unit cost.");
  });

  it("prefixes a row about a related ECO or document with its name", () => {
    const ecoRow = row(
      "eco.status_change",
      { ecoNumber: "ECO-0011", from: "IN_REVIEW", to: "APPROVED" },
      { entityType: "eco", entityId: ECO }
    );
    expect(text(ecoRow, ctx())).toBe("ECO-0011: Approved.");

    const fileRow = row(
      "file.eco_implemented",
      { ecoId: ECO, ecoNumber: "ECO-0011", revision: "R2", transitioned: true },
      { entityType: "file", entityId: FILE }
    );
    expect(text(fileRow, ctx())).toBe("bracket-drawing.pdf: Released as Rev R2 by ECO-0011.");
  });

  it("does not name a document the caller may not see", () => {
    const hidden = context("part", PART);
    hidden.names.files.clear();
    const fileRow = row(
      "file.transition",
      { from: "WIP", to: "In Review" },
      { entityType: "file", entityId: "file-hidden" }
    );
    expect(text(fileRow, hidden)).toBe("A file: Moved from WIP to In Review.");
  });
});

describe("an ECO's history", () => {
  const ctx = () => context("eco", ECO);
  const onEco = (action: string, details: Record<string, unknown>) =>
    row(action, details, { entityType: "eco", entityId: ECO });

  it("walks its statuses in words", () => {
    expect(
      text(onEco("eco.create", { ecoNumber: "ECO-0011", title: "Hole 6.5 -> 7.0" }), ctx())
    ).toBe("ECO created.");
    expect(
      text(
        onEco("eco.status_change", {
          from: "DRAFT",
          to: "SUBMITTED",
          revisionsSet: [{ partNumber: "RVW-1001", toRevision: "R2" }],
        }),
        ctx()
      )
    ).toBe("Submitted for review. It will set RVW-1001 to Rev R2.");
    expect(text(onEco("eco.status_change", { from: "SUBMITTED", to: "IN_REVIEW" }), ctx())).toBe(
      "Review started."
    );
    expect(text(onEco("eco.status_change", { from: "IN_REVIEW", to: "APPROVED" }), ctx())).toBe(
      "Approved."
    );
    expect(
      text(
        onEco("eco.status_change", { from: "IN_REVIEW", to: "DRAFT", reason: "rework_requested" }),
        ctx()
      )
    ).toBe("Sent back for rework. Back to Draft.");
  });

  it("says what implementing released, with a link to the release", () => {
    expect(
      describeHistoryRow(
        onEco("eco.implemented", {
          partsReleased: 1,
          filesTransitioned: 1,
          bomsReleased: 0,
          filesStamped: 1,
        }),
        ctx()
      )
    ).toEqual({
      text: "Implemented. Released 1 part and 1 file.",
      detail: null,
      link: { href: "/releases/rel-1", label: "Release" },
    });
  });

  it("says so when implementing released nothing", () => {
    expect(
      text(
        onEco("eco.implemented", { partsReleased: 0, filesTransitioned: 0, bomsReleased: 0 }),
        ctx()
      )
    ).toBe("Implemented. Nothing was released: everything on it already was.");
  });

  it("names an added item from its id, since the row carries only ids", () => {
    expect(
      text(
        onEco("eco.item.added", {
          target: "part",
          partId: PART,
          fileId: null,
          bomId: null,
          toRevision: "R2",
        }),
        ctx()
      )
    ).toBe("Added part RVW-1001, to become Rev R2.");
    expect(text(onEco("eco.item.added", { target: "bom", bomId: BOM }), ctx())).toBe(
      "Added BOM Bracket assembly Rev A."
    );
    expect(text(onEco("eco.item.added", { target: "file", fileId: "gone" }), ctx())).toBe(
      "Added a file."
    );
  });

  it("records an approval decision with its signature and comment", () => {
    expect(
      describeHistoryRow(
        onEco("approval.approved", { signatureLabel: "Approved", comment: "Checked the stack-up" }),
        ctx()
      )
    ).toMatchObject({
      text: "Approved, signed as “Approved”.",
      detail: "Checked the stack-up",
    });
    expect(
      describeHistoryRow(onEco("approval.rejected", { comment: "Tolerance missing" }), ctx())
    ).toMatchObject({ text: "Rejected.", detail: "Tolerance missing" });
  });
});

describe("a BOM's history", () => {
  const ctx = () => context("bom", BOM);
  const onBom = (action: string, details: Record<string, unknown>) =>
    row(action, details, { entityType: "bom", entityId: BOM });

  it("reads a status change stored as an arrow", () => {
    expect(text(onBom("bom.update", { status: "APPROVED → RELEASED" }), ctx())).toBe(
      "Moved from Approved to Released."
    );
  });

  it("says when it was released with lines that were not, by hand or by an ECO", () => {
    expect(
      text(
        onBom("bom.update", {
          status: "APPROVED → RELEASED",
          releasedWithUnreleasedLines: ["002 PRT-00001 (WIP)"],
        }),
        ctx()
      )
    ).toBe(
      "Moved from Approved to Released. Released with 1 line not released: 002 PRT-00001 (WIP)."
    );
    expect(
      describeHistoryRow(
        onBom("bom.released_with_unreleased_lines", {
          lines: ["002 PRT-00001 (WIP)", "003 Bracket sub-assembly Rev R2 (sub-assembly is Draft)"],
          ecoId: ECO,
          ecoNumber: "ECO-0011",
        }),
        ctx()
      )
    ).toMatchObject({
      text:
        "Released by ECO-0011 with 2 lines not released: 002 PRT-00001 (WIP) and " +
        "003 Bracket sub-assembly Rev R2 (sub-assembly is Draft).",
      link: { href: `/ecos/${ECO}`, label: "ECO-0011" },
    });
  });

  it("names the part a BOM was linked to by number, never by id", () => {
    const linked = text(onBom("bom.update", { partId: "an-id-nobody-should-read" }), ctx());
    expect(linked).toBe("Linked to a part.");
    expect(text(onBom("bom.update", { partId: null }), ctx())).toBe("Unlinked from its part.");
  });

  it("describes its lines", () => {
    expect(text(onBom("bom.item.add", { itemNumber: "002", itemName: "Spacer" }), ctx())).toBe(
      "Added line 002 Spacer."
    );
    expect(
      text(
        onBom("bom.item.update", { itemNumber: "002", itemName: "Spacer", changed: ["quantity"] }),
        ctx()
      )
    ).toBe("Edited line 002 Spacer: quantity.");
    expect(text(onBom("bom.item.bulk_add", { count: 12 }), ctx())).toBe("Imported 12 lines.");
  });

  it("links the ECO that released it", () => {
    expect(
      describeHistoryRow(
        onBom("bom.eco_released", { ecoId: ECO, ecoNumber: "ECO-0011", revision: "R2" }),
        ctx()
      )
    ).toMatchObject({
      text: "Released at Rev R2 by ECO-0011.",
      link: { href: `/ecos/${ECO}`, label: "ECO-0011" },
    });
  });

  it("says a new revision was started from the last", () => {
    expect(text(onBom("bom.revise", { fromRevision: "R2", toRevision: "Z" }), ctx())).toBe(
      "Rev Z started from Rev R2."
    );
  });
});

describe("an issue's history", () => {
  const ISSUE = "issue-1";
  const onIssue = (action: string, details: Record<string, unknown> | null) =>
    row(action, details, { entityType: "issue", entityId: ISSUE });
  const ctx = () => context("issue", ISSUE);
  const text = (r: AuditRow, c: HistoryContext) => describeHistoryRow(r, c)?.text;

  it("says who it came from when the report names a customer", () => {
    expect(text(onIssue("issue.report", { number: 42, title: "Cracked bracket" }), ctx())).toBe(
      "Reported."
    );
    expect(text(onIssue("issue.report", { number: 42, customer: "Acme" }), ctx())).toBe(
      "Reported, from Acme."
    );
  });

  it("says who it was given to when that is not the person who picked it up", () => {
    expect(text(onIssue("issue.acknowledge", { ownerId: "u-ana" }), ctx())).toBe("Picked up.");
    expect(text(onIssue("issue.acknowledge", { ownerId: "u-ben" }), ctx())).toBe(
      "Picked up, and given to Ben Okafor."
    );
    expect(text(onIssue("issue.triage", { ownerId: "u-ben" }), ctx())).toBe(
      "Owner changed to Ben Okafor."
    );
    expect(text(onIssue("issue.triage", { changed: ["severity", "customer"] }), ctx())).toBe(
      "Changed the severity and customer."
    );
  });

  it("quotes the resolution, and the reason it was reopened", () => {
    expect(
      describeHistoryRow(onIssue("issue.resolve", { resolution: "Fixed in Rev C." }), ctx())
    ).toMatchObject({ text: "Resolved.", detail: "Fixed in Rev C." });
    expect(
      describeHistoryRow(onIssue("issue.wont_fix", { resolution: "Out of warranty." }), ctx())
    ).toMatchObject({ text: "Closed: won't fix.", detail: "Out of warranty." });
    expect(
      describeHistoryRow(onIssue("issue.reopen", { reason: "Still cracking." }), ctx())
    ).toMatchObject({ text: "Reopened.", detail: "Still cracking." });
  });

  it("links a linked ECO, and never names a linked project", () => {
    expect(
      describeHistoryRow(onIssue("issue.link", { ecoId: ECO, ecoNumber: "ECO-0011" }), ctx())
    ).toMatchObject({
      text: "Linked to ECO-0011.",
      link: { href: `/ecos/${ECO}`, label: "ECO-0011" },
    });
    expect(describeHistoryRow(onIssue("issue.link", { projectId: "p-1" }), ctx())).toMatchObject({
      text: "Linked to a project.",
      link: null,
    });
    expect(text(onIssue("issue.unlink", { projectId: "p-1" }), ctx())).toBe(
      "Unlinked from a project."
    );
  });

  it("leaves replies to the thread, and names an attached file", () => {
    expect(describeHistoryRow(onIssue("issue.comment", { commentId: "c-1" }), ctx())).toBeNull();
    expect(text(onIssue("issue.attach", { fileName: "crack.jpg" }), ctx())).toBe(
      "Attached crack.jpg."
    );
  });
});
