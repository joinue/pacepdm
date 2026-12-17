import { describe, expect, it } from "vitest";
import { buildHelpSignalReport, type HelpSignalRow } from "./signal-report";

function row(partial: Partial<HelpSignalRow> & Pick<HelpSignalRow, "kind">): HelpSignalRow {
  return {
    articleRef: null,
    searchText: null,
    note: null,
    createdAt: "2026-12-17T10:00:00Z",
    ...partial,
  };
}

describe("buildHelpSignalReport", () => {
  const report = buildHelpSignalReport([
    row({ kind: "helpful", articleRef: "vault/check-out-and-check-in" }),
    row({ kind: "helpful", articleRef: "vault/check-out-and-check-in" }),
    row({
      kind: "not_helpful",
      articleRef: "vault/lifecycle-states",
      note: "Older note",
      createdAt: "2026-12-16T09:00:00Z",
    }),
    row({ kind: "not_helpful", articleRef: "vault/lifecycle-states", note: "Newer note" }),
    row({ kind: "not_helpful", articleRef: "vault/lifecycle-states" }),
    row({ kind: "not_helpful", articleRef: "vault/removed-article" }),
    row({ kind: "no_results", searchText: "ECO template" }),
    row({ kind: "no_results", searchText: "eco template " }),
    row({ kind: "no_results", searchText: "step file" }),
  ]);

  it("puts the article failing most readers first, with its current title", () => {
    expect(report.articles[0]).toMatchObject({
      ref: "vault/lifecycle-states",
      title: "Lifecycle states",
      href: "/help/vault/lifecycle-states",
      helpful: 0,
      notHelpful: 3,
    });
  });

  it("keeps the notes, newest first", () => {
    expect(report.articles[0].notes.map((n) => n.text)).toEqual(["Newer note", "Older note"]);
  });

  it("counts Yes answers", () => {
    const checkout = report.articles.find((a) => a.ref === "vault/check-out-and-check-in");
    expect(checkout).toMatchObject({ helpful: 2, notHelpful: 0 });
  });

  it("names an article that no longer exists by its ref, with no link", () => {
    const gone = report.articles.find((a) => a.ref === "vault/removed-article");
    expect(gone).toMatchObject({ title: "vault/removed-article", href: null });
  });

  it("counts the same search however it was typed, most asked first", () => {
    expect(report.searches).toEqual([
      { text: "eco template", count: 2, lastAskedAt: "2026-12-17T10:00:00Z" },
      { text: "step file", count: 1, lastAskedAt: "2026-12-17T10:00:00Z" },
    ]);
  });
});
