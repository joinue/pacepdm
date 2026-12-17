import { closeSync, existsSync, openSync, readSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HELP_CATEGORIES, helpArticleRef } from "./index";
import { helpShotSize, helpShotSrc } from "./shots";
import shots from "./shots.json";

// A help picture names a file `npm run help:shots` took. A name with no file
// renders nothing, and a size that does not match the file draws it squashed.
// Both are silent until somebody opens the article, so both fail here.

const DIR = path.join(process.cwd(), "public", "images", "help");

/** A PNG's pixel size, from its header. Null when the file is missing or is
 * not a PNG. */
function pngSize(file: string): { width: number; height: number } | null {
  if (!existsSync(file)) return null;
  const header = Buffer.alloc(24);
  const fd = openSync(file, "r");
  try {
    readSync(fd, header, 0, 24, 0);
  } finally {
    closeSync(fd);
  }
  if (header.toString("latin1", 1, 4) !== "PNG") return null;
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

/** Why a shot cannot be shown, or null when it can. */
function shotProblem(shot: string): string | null {
  const recorded = helpShotSize(shot);
  if (!recorded) return `"${shot}" is not in shots.json; run \`npm run help:shots\``;
  const actual = pngSize(path.join(process.cwd(), "public", helpShotSrc(shot)));
  if (!actual) return `no picture file for "${shot}"`;
  if (actual.width !== recorded.width || actual.height !== recorded.height)
    return `"${shot}" is ${actual.width}x${actual.height}, but shots.json says ${recorded.width}x${recorded.height}`;
  return null;
}

const pictures = HELP_CATEGORIES.flatMap((category) =>
  category.articles.flatMap((article) =>
    article.body.flatMap((block) =>
      block.type === "image" ? [{ ref: helpArticleRef(category, article), ...block }] : []
    )
  )
);

describe("help pictures", () => {
  it("finds the pictures it is meant to guard", () => {
    expect(pictures.length).toBeGreaterThan(0);
  });

  it("points every one at a picture that exists, at the size recorded", () => {
    const broken = pictures.flatMap((p) => {
      const problem = shotProblem(p.shot);
      return problem ? [`${p.ref}: ${problem}`] : [];
    });
    expect(broken).toEqual([]);
  });

  it("says what each one shows, in a sentence", () => {
    for (const p of pictures) {
      expect(p.alt.length, `${p.ref} alt`).toBeGreaterThan(30);
      expect(p.alt.trim().endsWith("."), `${p.ref} alt ends a sentence`).toBe(true);
    }
  });

  // A picture no article shows is weight in every deploy, and a stale one
  // the next person may reuse without looking.
  it("keeps no picture that no article shows", () => {
    const used = new Set(pictures.map((p) => p.shot));
    const files = existsSync(DIR)
      ? readdirSync(DIR)
          .filter((f) => f.endsWith(".png"))
          .map((f) => f.slice(0, -4))
      : [];
    const unused = [...new Set([...files, ...Object.keys(shots)])].filter((s) => !used.has(s));
    expect(
      unused,
      "Remove the file and its shots.json entry, and its shot in scripts/help-shots.mjs"
    ).toEqual([]);
  });
});

// The failing half: a missing picture is reported.
describe("shotProblem", () => {
  it("reports a name with no picture", () => {
    expect(shotProblem("no-such-screen")).toBe(
      '"no-such-screen" is not in shots.json; run `npm run help:shots`'
    );
  });
});
