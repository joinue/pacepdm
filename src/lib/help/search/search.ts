import type { HelpSearchDoc } from "../types";

// In-memory search over the (small, fully static) article index. Token
// matching with field weights keeps "delete acc" finding "Delete your account"
// without a search dependency. Pure, so the hub's field and the header's sheet
// share it and the tests run it directly.

export interface HelpSearchHit {
  doc: HelpSearchDoc;
  /** Where the row opens: the article, or the section the match sits in. */
  href: string;
  /** The line that matched, when the title and summary do not show why this
   * article came back. */
  snippet: { heading: string | null; text: string } | null;
}

export interface HelpSearchResult {
  hits: HelpSearchHit[];
  /** The words actually searched, when a typo was read as a word the help
   * center uses ("notifcations" as "notifications"). Null otherwise. */
  corrected: string | null;
}

interface Prepared {
  doc: HelpSearchDoc;
  title: string;
  titleWords: string[];
  keywords: string;
  summary: string;
  sections: { id: string | null; heading: string | null; text: string }[];
  /** The section texts as the reader sees them, for quoting. */
  raw: HelpSearchDoc["sections"];
}

const WORD_RE = /[a-z0-9']+/g;

function words(text: string): string[] {
  return text.toLowerCase().match(WORD_RE) ?? [];
}

/** Lowercased once per index: the field runs this on every keystroke. */
const preparedCache = new WeakMap<HelpSearchDoc[], { docs: Prepared[]; vocabulary: string[] }>();

function prepare(docs: HelpSearchDoc[]) {
  const cached = preparedCache.get(docs);
  if (cached) return cached;
  const vocabulary = new Set<string>();
  const prepared = docs.map((doc): Prepared => {
    const title = doc.title.toLowerCase();
    const keywords = doc.keywords.toLowerCase();
    const titleWords = words(title);
    for (const w of [...titleWords, ...words(keywords)]) if (w.length >= 4) vocabulary.add(w);
    return {
      doc,
      title,
      titleWords,
      keywords,
      summary: `${doc.summary} ${doc.category}`.toLowerCase(),
      sections: doc.sections.map((s) => ({
        id: s.id,
        heading: s.heading?.toLowerCase() ?? null,
        text: s.text.toLowerCase(),
      })),
      raw: doc.sections,
    };
  });
  const built = { docs: prepared, vocabulary: [...vocabulary] };
  preparedCache.set(docs, built);
  return built;
}

/** Roughly this much of the line on each side of the match. */
const SNIPPET_RADIUS = 70;

/** The words around a match, cut at word edges. */
export function excerptAround(text: string, at: number, length: number) {
  let start = Math.max(0, at - SNIPPET_RADIUS);
  let end = Math.min(text.length, at + length + SNIPPET_RADIUS);
  if (start > 0) {
    const space = text.indexOf(" ", start);
    if (space !== -1 && space < at) start = space + 1;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end);
    if (space > at + length) end = space;
  }
  return (start > 0 ? "…" : "") + text.slice(start, end).trim() + (end < text.length ? "…" : "");
}

function scoreDoc(p: Prepared, tokens: string[]) {
  let score = 0;
  // The first token the row's own title and summary do not show, but a line of
  // the body does, decides which line is quoted. A keyword match counts here
  // too: keywords rank the article, and the reader never sees them.
  let bodyToken: string | null = null;
  for (const token of tokens) {
    const inBody = () =>
      p.sections.some((s) => s.text.includes(token) || s.heading?.includes(token));
    if (p.titleWords.some((w) => w.startsWith(token))) score += 4;
    else if (p.title.includes(token)) score += 3;
    else if (p.keywords.includes(token)) {
      score += 2;
      if (!p.summary.includes(token) && inBody()) bodyToken ??= token;
    } else if (p.summary.includes(token)) score += 1;
    else if (inBody()) {
      // Body prose is the last resort, weighted low so title/keyword hits win.
      score += 0.5;
      bodyToken ??= token;
    }
    // Every token must land somewhere, or the doc is out.
    else return null;
  }
  return { score, bodyToken };
}

function toHit(p: Prepared, bodyToken: string | null): HelpSearchHit {
  if (!bodyToken) return { doc: p.doc, href: p.doc.href, snippet: null };
  // A heading that says the word beats a line that mentions it.
  let index = p.sections.findIndex((s) => s.heading?.includes(bodyToken));
  if (index === -1) index = p.sections.findIndex((s) => s.text.includes(bodyToken));
  const section = p.sections[index];
  const raw = p.raw[index];
  const at = section.text.indexOf(bodyToken);
  return {
    doc: p.doc,
    href: section.id ? `${p.doc.href}#${section.id}` : p.doc.href,
    snippet: {
      heading: raw.heading,
      text: excerptAround(raw.text, Math.max(at, 0), bodyToken.length),
    },
  };
}

function run(prepared: Prepared[], tokens: string[], limit: number) {
  return prepared
    .flatMap((p) => {
      const scored = scoreDoc(p, tokens);
      return scored ? [{ p, ...scored }] : [];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ p, bodyToken }) => toHit(p, bodyToken));
}

/**
 * Edits between two words (insert, delete, swap a letter, or transpose two
 * neighbors), stopping once it passes `max`.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d = Math.min(d, prev2[j - 2] + 1);
      row.push(d);
      if (d < best) best = d;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}

/** The help center's own word nearest a mistyped one, or null. Short words are
 * left alone: one edit turns "cat" into a dozen other words. */
function nearestWord(token: string, vocabulary: string[]): string | null {
  if (token.length < 4) return null;
  const max = token.length >= 8 ? 2 : 1;
  let best: string | null = null;
  let bestDistance = max + 1;
  for (const word of vocabulary) {
    const d = editDistance(token, word, max);
    if (d < bestDistance) {
      best = word;
      bestDistance = d;
    }
  }
  return best;
}

export function searchHelp(docs: HelpSearchDoc[], query: string, limit = 8): HelpSearchResult {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { hits: [], corrected: null };

  const { docs: prepared, vocabulary } = prepare(docs);
  const hits = run(prepared, tokens, limit);
  if (hits.length > 0) return { hits, corrected: null };

  // Nothing matched as typed. Re-read only the words NO article contains, as
  // the nearest word a title or keyword uses, and search again. A word that
  // does appear somewhere is left as typed: the miss was the combination.
  let changed = false;
  const retried = tokens.map((token) => {
    if (prepared.some((p) => scoreDoc(p, [token]))) return token;
    const near = nearestWord(token, vocabulary);
    if (!near) return token;
    changed = true;
    return near;
  });
  if (!changed) return { hits: [], corrected: null };
  const second = run(prepared, retried, limit);
  return second.length > 0
    ? { hits: second, corrected: retried.join(" ") }
    : { hits: [], corrected: null };
}
