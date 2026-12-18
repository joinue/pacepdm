import { describe, it, expect } from "vitest";
import { shareFindings, unacknowledged, type ShareCheckFacts } from "./share-check";

/**
 * What the sender of a share link is warned of. The rules worth pinning are
 * which things ask for a tick and which are only said, because a warning on
 * every link is one nobody reads: a part on an approved change order and a
 * PDF older than its drawing are warnings; a draft change order and a
 * SOLIDWORKS drawing with no PDF are not.
 */

const facts = (over: Partial<ShareCheckFacts> = {}): ShareCheckFacts => ({
  resourceType: "part",
  includeWip: false,
  standing: "shown",
  changes: [],
  documents: [],
  sources: [],
  ...over,
});

const doc = (fileId: string, fileName: string, checkedInAt: string | null = null) => ({
  fileId,
  fileName,
  fileType: null,
  checkedInAt,
});

describe("shareFindings", () => {
  it("says nothing about a released part with nothing in the way", () => {
    expect(shareFindings(facts({ documents: [doc("f-1", "Bracket.pdf")] }))).toEqual([]);
  });

  it("warns that a link would open on nothing", () => {
    const [part] = shareFindings(facts({ standing: "empty" }));
    expect(part).toMatchObject({ code: "nothing-to-show", level: "confirm" });
    expect(part.message).toMatch(/no released documents/);

    const [file] = shareFindings(facts({ resourceType: "file", standing: "nothing-released" }));
    expect(file.message).toMatch(/never been released/);

    const [bom] = shareFindings(facts({ resourceType: "bom", standing: "nothing-released" }));
    expect(bom.message).toMatch(/No revision of this BOM is released/);
  });

  it("warns about an obsolete record", () => {
    const [finding] = shareFindings(facts({ resourceType: "file", standing: "obsolete" }));
    expect(finding).toMatchObject({ code: "obsolete", level: "confirm" });
  });

  it("warns about a change order that is approved or in review, and only notes a draft", () => {
    const findings = shareFindings(
      facts({
        changes: [
          { ecoId: "e-3", ecoNumber: "ECO-0003", status: "DRAFT" },
          { ecoId: "e-1", ecoNumber: "ECO-0001", status: "APPROVED" },
          { ecoId: "e-2", ecoNumber: "ECO-0002", status: "SUBMITTED" },
        ],
      })
    );
    expect(findings.map((f) => [f.code, f.level])).toEqual([
      ["change-approved", "confirm"],
      ["change-in-review", "confirm"],
      ["change-drafted", "note"],
    ]);
    expect(findings[0].message).toMatch(/ECO-0001 is approved and waiting to be released/);
    expect(findings[0].message).toMatch(/this part/);
  });

  /** A tick given while it was in review does not cover it once it is approved. */
  it("gives a change order a new key when its status moves on", () => {
    const key = (status: string) =>
      shareFindings(facts({ changes: [{ ecoId: "e-1", ecoNumber: "ECO-0001", status }] }))[0].key;
    expect(key("IN_REVIEW")).toBe(key("SUBMITTED"));
    expect(key("APPROVED")).not.toBe(key("IN_REVIEW"));
  });

  it("warns when a PDF going out is older than the drawing it was exported from", () => {
    const findings = shareFindings(
      facts({
        documents: [doc("pdf", "Bracket.pdf", "2026-11-01T00:00:00.000Z")],
        sources: [
          {
            copyFileId: "pdf",
            sourceName: "Bracket.SLDDRW",
            sourceCheckedInAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      })
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ code: "stale-copy", level: "confirm" });
    expect(findings[0].message).toMatch(/Bracket\.pdf was checked in before Bracket\.SLDDRW/);
    expect(findings[0].message).toMatch(/older drawing/);
  });

  it("does not call a PDF stale when it was checked in with its drawing", () => {
    const findings = shareFindings(
      facts({
        // Ten minutes before the drawing: the two are checked in together.
        documents: [doc("pdf", "Bracket.pdf", "2026-12-01T00:00:00.000Z")],
        sources: [
          {
            copyFileId: "pdf",
            sourceName: "Bracket.SLDDRW",
            sourceCheckedInAt: "2026-12-01T00:10:00.000Z",
          },
        ],
      })
    );
    expect(findings).toEqual([]);
  });

  /** A STEP named like a part and an assembly is not stale because one moved on. */
  it("calls a copy stale only when it is older than every document it could be from", () => {
    const findings = shareFindings(
      facts({
        documents: [doc("step", "Arm.step", "2026-12-01T00:00:00.000Z")],
        sources: [
          {
            copyFileId: "step",
            sourceName: "Arm.SLDPRT",
            sourceCheckedInAt: "2026-11-30T23:55:00.000Z",
          },
          {
            copyFileId: "step",
            sourceName: "Arm.SLDASM",
            sourceCheckedInAt: "2026-12-10T00:00:00.000Z",
          },
        ],
      })
    );
    expect(findings).toEqual([]);
  });

  it("notes a SOLIDWORKS drawing going out with no PDF, without asking for a tick", () => {
    const findings = shareFindings(facts({ documents: [doc("d", "Bracket.SLDDRW")] }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ code: "no-viewable-copy", level: "note" });
  });

  it("counts a drawing as covered by its own PDF, or by one that is no other drawing's", () => {
    expect(
      shareFindings(facts({ documents: [doc("d", "Bracket.SLDDRW"), doc("p", "bracket.PDF")] }))
    ).toEqual([]);
    expect(
      shareFindings(
        facts({ documents: [doc("d", "Bracket.SLDDRW"), doc("p", "RVW-1001 drawing.pdf")] })
      )
    ).toEqual([]);
    // Two drawings, one PDF, and it is the other drawing's.
    const findings = shareFindings(
      facts({
        documents: [doc("a", "Arm.SLDDRW"), doc("b", "Bracket.SLDDRW"), doc("p", "Arm.pdf")],
      })
    );
    expect(findings.map((f) => f.key)).toEqual(["no-viewable-copy:b"]);
  });

  it("has nothing to say about a release, which never moves", () => {
    expect(
      shareFindings(
        facts({
          resourceType: "release",
          changes: [{ ecoId: "e-1", ecoNumber: "ECO-0001", status: "APPROVED" }],
        })
      )
    ).toEqual([]);
  });
});

describe("unacknowledged", () => {
  const findings = shareFindings(
    facts({
      changes: [
        { ecoId: "e-1", ecoNumber: "ECO-0001", status: "APPROVED" },
        { ecoId: "e-2", ecoNumber: "ECO-0002", status: "DRAFT" },
      ],
    })
  );

  it("holds a warning until its own key is acknowledged", () => {
    expect(unacknowledged(findings, []).map((f) => f.code)).toEqual(["change-approved"]);
    expect(unacknowledged(findings, ["change:e-9:APPROVED"])).toHaveLength(1);
    expect(unacknowledged(findings, ["change:e-1:APPROVED"])).toEqual([]);
  });

  it("never asks for a note to be acknowledged", () => {
    expect(unacknowledged(findings, ["change:e-1:APPROVED"])).toEqual([]);
  });
});
