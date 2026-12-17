import type { IssueTab } from "@/lib/issues";

/**
 * The URLs the issue pages fetch on mount. Each page preloads its own from
 * the document, and a preload only pairs with the hook's request when the two
 * strings are identical, so both build them here.
 */
export const ISSUE_COUNTS_URL = "/api/issues/count";

/** `?tab=`: which tab the list opens on, kept in the address so it can be linked to. */
export const TAB_PARAM = "tab";

export const issuesUrl = (tab: IssueTab, offset = 0) =>
  `/api/issues?tab=${tab}${offset > 0 ? `&offset=${offset}` : ""}`;

/** A search across every issue, whatever its tab. */
export const issueSearchUrl = (q: string, offset = 0) =>
  `/api/issues?q=${encodeURIComponent(q)}${offset > 0 ? `&offset=${offset}` : ""}`;

export const issueUrl = (issueId: string) => `/api/issues/${issueId}`;
