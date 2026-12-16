import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  MAX_RECENTS,
  TermCache,
  browserScore,
  buildRows,
  excerpt,
  fullSearchHref,
  scopeForSection,
  groupRows,
  matchPages,
  matchScore,
  mergeRecent,
  readRecents,
  recentsKey,
  writeRecents,
  type PaletteResults,
  type RecentRow,
} from "./palette";

describe("matchScore", () => {
  it("ranks exact over prefix over word-start over anywhere", () => {
    expect(matchScore("brk-100", "BRK-100")).toBe(4);
    expect(matchScore("brk", "BRK-100")).toBe(3);
    expect(matchScore("plate", "Base plate")).toBe(2);
    expect(matchScore("late", "Base plate")).toBe(1);
    expect(matchScore("zzz", "Base plate")).toBe(0);
  });

  it("takes the best of several fields and skips empty ones", () => {
    expect(matchScore("p-1", null, "Bracket", "P-1")).toBe(4);
    expect(matchScore("  ", "anything")).toBe(0);
  });
});

describe("buildRows", () => {
  const data = {
    files: [
      {
        id: "f1",
        name: "Bracket drawing",
        partNumber: "P-200",
        category: "DRAWING",
        lifecycleState: "WIP",
        folderId: "fo1",
        folder: { path: "/Mech" },
      },
    ],
    parts: [
      {
        id: "p1",
        name: "Side bracket",
        partNumber: "P-200",
        category: "PART",
        lifecycleState: "Released",
      },
    ],
    ecos: [{ id: "e1", ecoNumber: "ECO-7", title: "Bracket fix", status: "DRAFT" }],
    boms: [],
    folders: [{ id: "fo2", name: "P-200 archive", path: "/Mech/P-200 archive" }],
  };

  it("leads with the group whose best row matches best", () => {
    // An exact part number: Parts (exact on partNumber) and Files (also
    // exact) tie at the top, and the default order breaks the tie.
    const sections = groupRows(buildRows(data, "P-200")).map((s) => s.section);
    expect(sections[0]).toBe("Files");
    expect(sections[1]).toBe("Parts");
    // A folder name that only the folder starts with puts Folders above
    // ECOs, which do not match at all.
    expect(sections.indexOf("Folders")).toBeLessThan(sections.indexOf("ECOs"));
  });

  it("links each row to where the old palette sent it", () => {
    const rows = buildRows(data, "bracket");
    const href = (key: string) => rows.find((r) => r.key === key)?.href;
    expect(href("file:f1")).toBe("/vault?folderId=fo1&fileId=f1");
    expect(href("part:p1")).toBe("/parts?partId=p1");
    expect(href("eco:e1")).toBe("/ecos/e1");
    expect(href("folder:fo2")).toBe("/vault?folderId=fo2");
  });

  it("keeps the server's order within a group when scores tie", () => {
    const rows = buildRows(
      {
        ecos: [
          { id: "a", ecoNumber: "ECO-1", title: "Motor mount", status: "DRAFT" },
          { id: "b", ecoNumber: "ECO-2", title: "Motor cover", status: "DRAFT" },
        ],
      },
      "motor"
    );
    expect(rows.map((r) => r.key)).toEqual(["eco:a", "eco:b"]);
  });

  it("puts matching pages in with the results", () => {
    const pages = matchPages("bo", [{ name: "BOMs", href: "/boms" }]);
    const rows = buildRows(null, "bo", pages);
    expect(rows[0]).toMatchObject({ section: "Go to", href: "/boms" });
  });
});

describe("matchPages", () => {
  const pages = [
    { name: "Vault", href: "/vault" },
    { name: "Audit Log", href: "/audit-log", group: "Admin" },
    { name: "Approvals", href: "/approvals" },
  ];

  it("answers from the first letter, on word starts only", () => {
    expect(matchPages("a", pages).map((p) => p.href)).toEqual(["/audit-log", "/approvals"]);
    expect(matchPages("log", pages).map((p) => p.href)).toEqual(["/audit-log"]);
    // Inside a word is not a match: "ul" is in "Vault".
    expect(matchPages("ul", pages)).toEqual([]);
  });

  it("returns nothing for an empty term", () => {
    expect(matchPages("", pages)).toEqual([]);
  });
});

describe("recents", () => {
  const row = (n: number): RecentRow => ({
    key: `file:${n}`,
    kind: "file",
    href: `/vault?fileId=${n}`,
    title: `File ${n}`,
  });

  // Unit tests run under node: an in-memory stand-in for the browser's store.
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    });
    return () => vi.unstubAllGlobals();
  });

  it("puts the latest first, once, and caps the list", () => {
    let list: RecentRow[] = [];
    for (let i = 0; i < MAX_RECENTS + 3; i++) list = mergeRecent(list, row(i));
    list = mergeRecent(list, row(5));
    expect(list).toHaveLength(MAX_RECENTS);
    expect(list[0].key).toBe("file:5");
    expect(list.filter((r) => r.key === "file:5")).toHaveLength(1);
  });

  it("round-trips through storage per tenant user", () => {
    writeRecents("tu-1", [row(1)]);
    expect(readRecents("tu-1")).toEqual([row(1)]);
    expect(readRecents("tu-2")).toEqual([]);
  });

  it("drops entries that are corrupt or point off the site", () => {
    window.localStorage.setItem(
      recentsKey("tu-1"),
      JSON.stringify([
        row(1),
        { key: "x", href: "https://evil.example", title: "x" },
        { key: "y", href: "//evil.example", title: "y" },
        { nope: true },
      ])
    );
    expect(readRecents("tu-1")).toEqual([row(1)]);
    window.localStorage.setItem(recentsKey("tu-1"), "{not json");
    expect(readRecents("tu-1")).toEqual([]);
  });

  it("reports a refused write instead of throwing", () => {
    vi.stubGlobal("window", {
      localStorage: {
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
    });
    expect(writeRecents("tu-1", [row(1)])).toBe(false);
  });

  it("clears storage when written empty", () => {
    writeRecents("tu-1", [row(1)]);
    expect(writeRecents("tu-1", [])).toBe(true);
    expect(window.localStorage.getItem(recentsKey("tu-1"))).toBeNull();
  });
});

describe("TermCache", () => {
  it("expires entries after the TTL", () => {
    let now = 0;
    const cache = new TermCache<number>(1000, 10, () => now);
    cache.set("a", 1);
    now = 999;
    expect(cache.get("a")).toBe(1);
    now = 1001;
    expect(cache.get("a")).toBeUndefined();
  });

  it("evicts the oldest entry past its size", () => {
    const cache = new TermCache<number>(60_000, 2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("c")).toBe(3);
  });
});

describe("matchPages synonyms", () => {
  const pages = [
    { name: "Vault", href: "/vault" },
    { name: "Vendors", href: "/vendors" },
    { name: "Audit Log", href: "/audit-log" },
  ];

  it("finds a page by a word people use for it", () => {
    expect(matchPages("drawings", pages).map((r) => r.href)).toEqual(["/vault"]);
    expect(matchPages("suppl", pages).map((r) => r.href)).toEqual(["/vendors"]);
  });

  it("ranks a synonym under a hit on the page's own name", () => {
    const rows = matchPages("ve", [...pages, { name: "Vents", href: "/x" }]);
    expect(rows[0].score).toBeGreaterThan(1.5);
    expect(rows.every((r) => r.href !== "/vault")).toBe(true);
  });

  it("needs two letters before a synonym counts", () => {
    expect(matchPages("d", pages)).toEqual([]);
  });

  it("matches every typed word, mixing name and synonyms", () => {
    expect(matchPages("audit history", pages).map((r) => r.href)).toEqual(["/audit-log"]);
    expect(matchPages("audit drawings", pages)).toEqual([]);
  });
});

describe("scopes", () => {
  it("maps a section to the scope that narrows to it", () => {
    expect(scopeForSection("Parts")?.value).toBe("parts");
    expect(scopeForSection("Go to")).toBeNull();
  });

  it("hands the scope on to the full search page", () => {
    expect(fullSearchHref("brk 100", "all")).toBe("/search?q=brk+100");
    expect(fullSearchHref("brk", "parts")).toBe("/search?q=brk&type=parts");
  });
});

describe("scores on the database's scale", () => {
  it("orders rows and groups by the database's score when it sends one", () => {
    const rows = buildRows(
      {
        files: [
          {
            id: "f1",
            name: "plate.step",
            partNumber: null,
            category: "CAD",
            lifecycleState: "WIP",
            folderId: "d",
            searchScore: 40,
          },
        ],
        parts: [
          {
            id: "p1",
            name: "Cover",
            partNumber: "PLT-1",
            category: "Mech",
            lifecycleState: "WIP",
            searchScore: 30,
          },
          // Matched apart ("bracket 3mm"): the browser cannot see that, the database can.
          {
            id: "p2",
            name: "Mounting bracket, steel, 3mm",
            partNumber: "BRK-100",
            category: "Mech",
            lifecycleState: "WIP",
            searchScore: 55,
          },
        ],
      },
      "bracket 3mm"
    );
    expect(rows.map((r) => r.key)).toEqual(["part:p2", "part:p1", "file:f1"]);
  });

  it("maps its own score onto the same scale when the database sent none", () => {
    expect(browserScore("brk-100", "BRK-100", "Bracket")).toBe(100);
    expect(browserScore("bracket", "BRK-100", "Bracket")).toBe(95);
    expect(browserScore("brk", "BRK-100", "x")).toBe(80);
    expect(browserScore("brac", null, "Bracket, L")).toBe(75);
    expect(browserScore("plate", null, "Base plate")).toBe(60);
    expect(browserScore("ase", null, "Base plate")).toBe(40);
    // Matched on text the palette does not see, such as a description.
    expect(browserScore("fatigue", "BRK-100", "Bracket")).toBe(15);
  });

  it("scores pages on that scale: exact, prefix, word start, synonym", () => {
    const pages = [
      { name: "Parts", href: "/parts" },
      { name: "Approval Groups", href: "/admin/approval-groups" },
      { name: "Vendors", href: "/vendors" },
    ];
    expect(matchPages("parts", pages)[0].score).toBe(95);
    expect(matchPages("par", pages)[0].score).toBe(75);
    expect(matchPages("groups", pages)[0].score).toBe(60);
    expect(matchPages("suppliers", pages)[0].score).toBe(30);
  });
});

describe("description excerpts", () => {
  const part = (description: string) => ({
    id: "p1",
    name: "Mounting bracket",
    partNumber: "BRK-100",
    category: "Mechanical",
    lifecycleState: "WIP",
    description,
  });

  it("shows the part of the description that matched, in place of the category", () => {
    const [row] = buildRows(
      { parts: [part("Replaced after fatigue failures in test")] },
      "fatigue"
    );
    expect(row.subtitle).toBe("BRK-100 · Replaced after fatigue failures in test");
  });

  it("keeps the usual line when the name or code already shows the match", () => {
    const [row] = buildRows({ parts: [part("Bracket for the fatigue rig")] }, "bracket");
    expect(row.subtitle).toBe("BRK-100 · Mechanical");
  });

  it("cuts a long description around the match, on a word", () => {
    const text =
      "This bracket holds the stepper motor to the chassis and was redesigned after the fatigue test showed cracks near the bend";
    const cut = excerpt(text, "fatigue", 40)!;
    expect(cut.startsWith("…")).toBe(true);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut).toContain("fatigue");
    expect(cut.length).toBeLessThanOrEqual(42);
    expect(excerpt(text, "absent")).toBeNull();
  });
});

/**
 * A palette row showed a state and no revision, so "bracket-drawing.pdf · WIP"
 * said nothing about the released version behind it.
 */
describe("buildRows — revision and version on a row", () => {
  const file = (over: Record<string, unknown> = {}) => ({
    id: "f1",
    name: "bracket-drawing.pdf",
    partNumber: "RVW-1001",
    category: "DRAWING",
    folderId: "fo1",
    revision: "R2",
    currentVersion: 3,
    lifecycleState: "Released",
    releasedVersion: 3,
    releasedRevision: null,
    ...over,
  });
  const detailOf = (results: PaletteResults) => buildRows(results, "bracket")[0].detail;

  it("gives a file its revision and version", () => {
    expect(detailOf({ files: [file()] })).toBe("Rev R2 · v3");
  });

  it("adds the released revision to a file that is back in work", () => {
    expect(
      detailOf({
        files: [
          file({ revision: "Z", currentVersion: 4, lifecycleState: "WIP", releasedRevision: "R2" }),
        ],
      })
    ).toBe("Rev Z · v4 · released R2");
  });

  it("falls back to the released version number when its letter is unknown", () => {
    expect(
      detailOf({ files: [file({ revision: "Z", currentVersion: 4, lifecycleState: "WIP" })] })
    ).toBe("Rev Z · v4 · released v3");
  });

  it("gives a part its revision", () => {
    expect(
      detailOf({
        parts: [
          {
            id: "p1",
            name: "Mounting bracket",
            partNumber: "RVW-1001",
            category: "MANUFACTURED",
            lifecycleState: "Released",
            revision: "R2",
          },
        ],
      })
    ).toBe("Rev R2");
  });

  it("leaves the detail off a row the server sent without a revision", () => {
    expect(
      detailOf({
        files: [
          {
            id: "f1",
            name: "bracket-drawing.pdf",
            partNumber: null,
            category: "DRAWING",
            folderId: "fo1",
            lifecycleState: "WIP",
          },
        ],
      })
    ).toBeUndefined();
  });
});
