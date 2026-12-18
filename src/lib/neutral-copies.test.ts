import { describe, it, expect } from "vitest";
import { baseName, rankCopies, showsByDefault, type CopyCandidate } from "./neutral-copies";

const source = {
  id: "drw",
  name: "Bracket.SLDDRW",
  fileType: "slddrw",
  folderId: "f1",
  changedAt: "2026-12-10T12:00:00.000Z",
};
const pdf = (id: string, over: Partial<CopyCandidate> = {}): CopyCandidate => ({
  id,
  name: "Bracket.pdf",
  fileType: "pdf",
  folderId: "f1",
  changedAt: "2026-12-10T12:00:00.000Z",
  ...over,
});

describe("baseName", () => {
  it("drops the last extension and the case", () => {
    expect(baseName("Bracket.Rev-B.SLDDRW")).toBe("bracket.rev-b");
    expect(baseName("README")).toBe("readme");
  });
});

describe("rankCopies", () => {
  it("puts the same folder first, then the part's documents, then the workspace", () => {
    const ranked = rankCopies(
      source,
      [
        pdf("elsewhere", { folderId: "f9" }),
        pdf("on-part", { name: "Bracket drawing.pdf", folderId: "f2" }),
        pdf("beside"),
      ],
      new Set(["on-part"])
    );
    expect(ranked.map((c) => [c.id, c.place])).toEqual([
      ["beside", "folder"],
      ["on-part", "part"],
      ["elsewhere", "workspace"],
    ]);
  });

  it("drops another name that is not on the same part", () => {
    expect(rankCopies(source, [pdf("x", { name: "Bracket2.pdf" })], new Set())).toEqual([]);
  });

  it("has no copies for a file that is not SOLIDWORKS", () => {
    expect(
      rankCopies({ ...source, name: "a.pdf", fileType: "pdf" }, [pdf("x")], new Set())
    ).toEqual([]);
  });

  it("marks stale only past the grace window", () => {
    const [recent] = rankCopies(
      source,
      [pdf("a", { changedAt: "2026-12-10T11:45:00.000Z" })],
      new Set()
    );
    const [old] = rankCopies(
      source,
      [pdf("b", { changedAt: "2026-12-10T10:00:00.000Z" })],
      new Set()
    );
    expect(recent.stale).toBe(false);
    expect(old.stale).toBe(true);
  });
});

describe("showsByDefault", () => {
  it("shows a drawing's one PDF beside it", () => {
    expect(showsByDefault("A.slddrw", rankCopies(source, [pdf("a")], new Set()))).toBe(true);
  });

  it("offers rather than shows when there are two to choose between", () => {
    const two = rankCopies(source, [pdf("a"), pdf("b", { name: "BRACKET.PDF" })], new Set());
    expect(showsByDefault("A.slddrw", two)).toBe(false);
  });

  it("never shows a model's copy without being asked", () => {
    const part = { ...source, name: "Bracket.sldprt", fileType: "sldprt" };
    const copies = rankCopies(
      part,
      [pdf("s", { name: "Bracket.step", fileType: "step" })],
      new Set()
    );
    expect(showsByDefault("Bracket.sldprt", copies)).toBe(false);
  });
});
