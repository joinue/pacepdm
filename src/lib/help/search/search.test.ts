import { describe, expect, it } from "vitest";
import { buildHelpSearchIndex } from "../index";
import type { HelpSearchDoc } from "../types";
import { editDistance, excerptAround, searchHelp } from "./search";

describe("searchHelp, over the real articles", () => {
  const docs = buildHelpSearchIndex();

  it("finds every article by its own title, first", () => {
    for (const doc of docs) {
      const { hits } = searchHelp(docs, doc.title);
      expect(hits[0]?.doc.href, doc.title).toBe(doc.href);
    }
  });

  it("returns nothing for an empty query", () => {
    expect(searchHelp(docs, "  ")).toEqual({ hits: [], corrected: null });
  });

  it("caps results at the limit", () => {
    expect(searchHelp(docs, "a", 3).hits.length).toBeLessThanOrEqual(3);
  });
});

describe("searchHelp, on a small index", () => {
  const docs: HelpSearchDoc[] = [
    {
      title: "Check out a file",
      summary: "Lock a file while you edit it.",
      href: "/help/vault/check-out",
      category: "Vault",
      keywords: "lock reserve gate",
      sections: [
        { id: null, heading: null, text: "Start from the file's menu." },
        {
          id: "undo",
          heading: "Undo",
          text: "Undo the check-out to release the lock. The gate on a released file, and its parking state, stay as they were.",
        },
      ],
    },
    {
      title: "Parking a revision",
      summary: "How a parked revision is kept.",
      href: "/help/vault/parking",
      category: "Revisions",
      keywords: "",
      sections: [{ id: null, heading: null, text: "Nothing else here." }],
    },
  ];

  it("ranks a title match above a line in a body", () => {
    const { hits } = searchHelp(docs, "parking");
    expect(hits.map((h) => h.doc.title)).toEqual(["Parking a revision", "Check out a file"]);
  });

  it("quotes the line that matched and opens on its heading", () => {
    const hit = searchHelp(docs, "parking").hits[1];
    expect(hit.href).toBe("/help/vault/check-out#undo");
    expect(hit.snippet?.heading).toBe("Undo");
    expect(hit.snippet?.text).toContain("its parking");
  });

  it("opens on the article when the match sits above the first heading", () => {
    const hit = searchHelp(docs, "file's menu").hits[0];
    expect(hit.href).toBe("/help/vault/check-out");
    expect(hit.snippet).toEqual({
      heading: null,
      text: "Start from the file's menu.",
    });
  });

  it("prefers a section whose heading says the word", () => {
    const hit = searchHelp(docs, "undo").hits[0];
    expect(hit.href).toBe("/help/vault/check-out#undo");
  });

  // Keywords rank an article, but the reader never sees them, so a row that
  // came back on one still quotes the line that answers it.
  it("quotes the body for a keyword match the title and summary do not show", () => {
    const hit = searchHelp(docs, "gate").hits[0];
    expect(hit.doc.title).toBe("Check out a file");
    expect(hit.href).toBe("/help/vault/check-out#undo");
    expect(hit.snippet?.text).toContain("The gate");
  });

  it("leaves a short word alone rather than guess at it", () => {
    expect(searchHelp(docs, "lok")).toEqual({ hits: [], corrected: null });
    expect(searchHelp(docs, "pakring").corrected).toBe("parking");
  });
});

describe("excerptAround", () => {
  const text =
    "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twenty-one twenty-two twenty-three twenty-four twenty-five";

  it("cuts at word edges and marks what it left out", () => {
    const at = text.indexOf("fourteen");
    const out = excerptAround(text, at, "fourteen".length);
    expect(out.startsWith("…")).toBe(true);
    expect(out.endsWith("…")).toBe(true);
    expect(out).toContain("fourteen");
    // No word is cut in half at either end.
    const words = out.replace(/…/g, "").split(" ");
    for (const word of words) expect(text.split(" ")).toContain(word);
  });

  it("returns a short line whole", () => {
    expect(excerptAround("Just this.", 5, 4)).toBe("Just this.");
  });
});

describe("editDistance", () => {
  it("counts a swap of neighbors as one edit", () => {
    expect(editDistance("pakring", "parking", 2)).toBe(1);
  });

  it("counts a missing letter as one edit", () => {
    expect(editDistance("notifcations", "notifications", 2)).toBe(1);
  });

  it("gives up past the limit", () => {
    expect(editDistance("calendar", "notifications", 2)).toBeGreaterThan(2);
  });
});
