import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { articleHeadings } from "./blocks";
import { getHelpArticle } from "./index";

// Every help link written OUTSIDE the help center lands on a real article, and
// on a real heading when it names one. In the app these open in the help
// panel, which can only say the article did not load for one that was
// renamed, so a rename has to fail here instead. Links inside articles have
// their own check in index.test.ts.

const SRC = path.join(process.cwd(), "src");
const HELP = path.join(SRC, "lib", "help");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return full === HELP ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

interface Found {
  where: string;
  article: string;
  section: string | null;
}

/** `"/help/<category>/<slug>"` with an optional `#section`, as a link. */
const HREF_RE = /["'`]\/help\/([a-z0-9-]+)\/([a-z0-9-]+)(?:#([a-z0-9-]+))?["'`]/g;
/** `<HelpArticleLink article="<category>/<slug>" section="...">`. */
const PROP_RE =
  /article=\{?\s*["']([a-z0-9-]+)\/([a-z0-9-]+)["']\}?(?:[\s\S]{0,80}?section=\{?\s*["']([a-z0-9-]+)["'])?/g;

/** `{ article: "<category>/<slug>" }` in data, such as the Home checklist's steps. */
const KEY_RE =
  /\barticle:\s*["']([a-z0-9-]+)\/([a-z0-9-]+)["'](?:[^}]{0,80}?section:\s*["']([a-z0-9-]+)["'])?/g;

function helpLinksIn(text: string, where: string): Found[] {
  const found: Found[] = [];
  for (const re of [HREF_RE, PROP_RE, KEY_RE]) {
    for (const match of text.matchAll(re)) {
      found.push({ where, article: `${match[1]}/${match[2]}`, section: match[3] ?? null });
    }
  }
  return found;
}

function problemWith({ article, section }: Found): string | null {
  const [category, slug] = article.split("/");
  const hit = getHelpArticle(category, slug);
  if (!hit) return `no article "${article}"`;
  if (section && !articleHeadings(hit.article).some((h) => h.id === section)) {
    return `"${article}" has no section "#${section}"`;
  }
  return null;
}

describe("help links in the app", () => {
  const links = sourceFiles(SRC).flatMap((file) =>
    helpLinksIn(readFileSync(file, "utf8"), path.relative(SRC, file))
  );

  it("finds the links it is meant to guard", () => {
    // If the scan ever comes back empty, the check below passes vacuously.
    expect(links.length).toBeGreaterThanOrEqual(50);
  });

  it("points every one at a real article, and a real section", () => {
    const broken = links.flatMap((link) => {
      const problem = problemWith(link);
      return problem ? [`${link.where}: ${problem}`] : [];
    });
    expect(broken).toEqual([]);
  });
});

describe("helpLinksIn", () => {
  it("reads an article named in data", () => {
    expect(helpLinksIn(`help: { article: "vault/folder-access", label: "x" }`, "a.tsx")).toEqual([
      { where: "a.tsx", article: "vault/folder-access", section: null },
    ]);
  });

  it("reads an href, with its section", () => {
    expect(helpLinksIn(`<Link href="/help/vault/folder-access#x">`, "a.tsx")).toEqual([
      { where: "a.tsx", article: "vault/folder-access", section: "x" },
    ]);
  });

  it("reads HelpArticleLink's props", () => {
    expect(
      helpLinksIn(`<HelpArticleLink article="vault/lifecycle-states" section="y">`, "b.tsx")
    ).toEqual([{ where: "b.tsx", article: "vault/lifecycle-states", section: "y" }]);
  });

  it("reports an article that does not exist, and a section that does not", () => {
    expect(problemWith({ where: "x", article: "vault/no-such-article", section: null })).toBe(
      'no article "vault/no-such-article"'
    );
    expect(
      problemWith({ where: "x", article: "vault/folder-access", section: "no-such-heading" })
    ).toBe('"vault/folder-access" has no section "#no-such-heading"');
  });
});
