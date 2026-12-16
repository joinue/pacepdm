import { describe, it, expect } from "vitest";
import {
  ecoOnlyRefusal,
  missingReasonMessage,
  reasonFrom,
  reopenConsequence,
  reopenNotice,
  transitionNeedsReason,
  withReason,
  type ReopenFacts,
} from "./file-reopen";

/**
 * Reopening or obsoleting a released file ran the moment the menu item was
 * clicked: no confirmation, no reason, and one person told. These are the
 * rules and the words; the three code paths that apply them have their own
 * tests.
 *
 * Revisions are R2 and its successor R3 (and Z, which has none): the next
 * letter comes from lib/revision.ts, never from arithmetic here.
 */

const facts = (over: Partial<ReopenFacts> = {}): ReopenFacts => ({
  fileName: "bracket-drawing.pdf",
  releasedRevision: "R2",
  nextRevision: "R3",
  linkedParts: [{ id: "p1", partNumber: "RVW-1001" }],
  activeShareLinks: 2,
  requiresEco: false,
  ...over,
});

describe("transitionNeedsReason", () => {
  it("asks for a reason whenever a file leaves the released state", () => {
    expect(transitionNeedsReason("Released", "WIP")).toBe(true);
    expect(transitionNeedsReason("Released", "Obsolete")).toBe(true);
    expect(transitionNeedsReason("Released", "In Review")).toBe(true);
  });

  it("asks for a reason whenever a file is made obsolete, from any state", () => {
    expect(transitionNeedsReason("WIP", "Obsolete")).toBe(true);
  });

  it("asks for none on the way to release", () => {
    expect(transitionNeedsReason("WIP", "In Review")).toBe(false);
    expect(transitionNeedsReason("In Review", "Released")).toBe(false);
  });

  it("words the request for the act being refused", () => {
    expect(missingReasonMessage("Released", "WIP")).toMatch(
      /why this released file is being reopened/
    );
    expect(missingReasonMessage("WIP", "Obsolete")).toMatch(/why this file is being made obsolete/);
  });
});

describe("reopenConsequence", () => {
  it("says which revision starts and which stays released, for whom", () => {
    expect(reopenConsequence(facts(), "WIP")).toBe(
      "Reopens it for revision R3, which starts at the first check-in. Rev R2 stays the released version on RVW-1001, and for suppliers (2 share links), until R3 is released. Until something is checked in, the reopen can be cancelled."
    );
  });

  it("does not invent a revision it cannot work out", () => {
    expect(
      reopenConsequence(
        facts({ releasedRevision: "Z", nextRevision: null, activeShareLinks: 0, linkedParts: [] }),
        "WIP"
      )
    ).toBe(
      "Reopens it for its next revision, which starts at the first check-in. Rev Z stays the released version, for suppliers too, until the next one is released. Until something is checked in, the reopen can be cancelled."
    );
  });

  it("lists a few parts and counts the rest", () => {
    const linkedParts = ["A-1", "A-2", "A-3", "A-4", "A-5"].map((partNumber, i) => ({
      id: `p${i}`,
      partNumber,
    }));
    expect(reopenConsequence(facts({ linkedParts }), "WIP")).toContain(
      "on A-1, A-2, A-3 and 2 more"
    );
  });

  it("says what obsoleting withdraws, and that there is no way back", () => {
    expect(reopenConsequence(facts({ activeShareLinks: 1 }), "Obsolete")).toBe(
      "Withdraws this file: Rev R2 is no longer one to build from. It drops out of the document " +
        "package for RVW-1001. 1 share link will stop serving it and tell the supplier to ask " +
        "for the current document. The seeded lifecycle has no way back from Obsolete."
    );
  });
});

describe("reopenNotice", () => {
  it("tells people what was reopened, from which revision to which, and why", () => {
    expect(
      reopenNotice({
        actor: "Ana Ruiz",
        fileName: "bracket-drawing.pdf",
        releasedRevision: "R2",
        nextRevision: "R3",
        reason: "Customer changed the hole pattern",
      })
    ).toEqual({
      title: "Released file reopened",
      message:
        'Ana Ruiz reopened "bracket-drawing.pdf", released at Rev R2, to start Rev R3: Customer changed the hole pattern',
    });
  });

  it("still reads as a sentence when a revision is not known", () => {
    expect(
      reopenNotice({
        actor: "Ana Ruiz",
        fileName: "x.pdf",
        releasedRevision: null,
        nextRevision: null,
        reason: null,
      }).message
    ).toBe('Ana Ruiz reopened "x.pdf" to start its next revision');
  });
});

describe("the reason, carried through an approval request", () => {
  it("rides on a line of its own in the description, and comes back out", () => {
    const description = withReason(
      'Transition "x.pdf" from Released to WIP',
      "Hole pattern changed"
    );
    expect(description).toBe(
      'Transition "x.pdf" from Released to WIP\nReason: Hole pattern changed'
    );
    expect(reasonFrom(description)).toBe("Hole pattern changed");
  });

  it("leaves a description alone when there is no reason", () => {
    expect(withReason("Transition", null)).toBe("Transition");
    expect(reasonFrom("Transition")).toBeNull();
    expect(reasonFrom(null)).toBeNull();
  });

  it("reads the last reason line, so a reason that mentions the word is intact", () => {
    expect(reasonFrom(withReason("Transition", "Reason: tolerance stack"))).toBe(
      "Reason: tolerance stack"
    );
  });
});

describe("ecoOnlyRefusal", () => {
  it("names the way that works, and where the setting is", () => {
    const message = ecoOnlyRefusal("bracket-drawing.pdf");
    expect(message).toMatch(/only from an ECO/);
    expect(message).toMatch(/Start revision/);
    expect(message).toMatch(/Admin → Settings/);
  });
});
