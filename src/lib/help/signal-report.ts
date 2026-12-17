import { resolveHelpRef } from "./index";

// What the operator page shows from `help_signals`: per article, how many
// readers said it helped and how many said it did not, with their notes; and
// the searches that found nothing, most asked first. Pure, so it is tested
// without a database.

export interface HelpSignalRow {
  kind: "helpful" | "not_helpful" | "no_results";
  articleRef: string | null;
  searchText: string | null;
  note: string | null;
  createdAt: string;
}

export interface HelpArticleReport {
  ref: string;
  /** The article's title now, or the ref if it has since been removed. */
  title: string;
  href: string | null;
  helpful: number;
  notHelpful: number;
  /** Notes sent with a No, newest first. */
  notes: { text: string; createdAt: string }[];
}

export interface HelpSearchReport {
  text: string;
  count: number;
  lastAskedAt: string;
}

export function buildHelpSignalReport(rows: HelpSignalRow[]): {
  articles: HelpArticleReport[];
  searches: HelpSearchReport[];
} {
  const newestFirst = [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const articles = new Map<string, HelpArticleReport>();
  const searches = new Map<string, HelpSearchReport>();

  for (const row of newestFirst) {
    if (row.kind === "no_results") {
      if (!row.searchText) continue;
      const key = row.searchText.trim().toLowerCase();
      const found = searches.get(key);
      if (found) found.count += 1;
      else searches.set(key, { text: key, count: 1, lastAskedAt: row.createdAt });
      continue;
    }
    if (!row.articleRef) continue;
    let report = articles.get(row.articleRef);
    if (!report) {
      const resolved = resolveHelpRef(row.articleRef);
      report = {
        ref: row.articleRef,
        title: resolved?.article.title ?? row.articleRef,
        href: resolved ? `/help/${row.articleRef}` : null,
        helpful: 0,
        notHelpful: 0,
        notes: [],
      };
      articles.set(row.articleRef, report);
    }
    if (row.kind === "helpful") report.helpful += 1;
    else {
      report.notHelpful += 1;
      if (row.note) report.notes.push({ text: row.note, createdAt: row.createdAt });
    }
  }

  return {
    // The articles failing most readers first; ties by how many answered.
    articles: [...articles.values()].sort(
      (a, b) =>
        b.notHelpful - a.notHelpful ||
        b.notHelpful + b.helpful - (a.notHelpful + a.helpful) ||
        a.title.localeCompare(b.title)
    ),
    searches: [...searches.values()].sort(
      (a, b) => b.count - a.count || b.lastAskedAt.localeCompare(a.lastAskedAt)
    ),
  };
}
