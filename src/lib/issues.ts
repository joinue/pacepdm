// Issues: a problem reported to engineering, followed through to the fix.
//
// Updates carries what engineering changed out to everyone else. An issue
// carries a problem in: a customer complaint, a field failure, a drawing that
// is wrong. It has an owner and a status, and it points at the ECO or project
// that answers it. It never changes a part, file or BOM itself.
//
// Client-safe: plain data and pure functions. The list, the page, the routes
// and the notifications all read what an issue is from here. The database
// side is in `issue-store.ts`.

import { ISSUE_STATUS_LABELS, issueIsClosed } from "@/lib/status-flows";

export const ISSUES_PATH = "/issues";
export const issueHref = (issueId: string) => `${ISSUES_PATH}/${issueId}`;

/** Long enough to say what is wrong, short enough to read in a list. */
export const ISSUE_TITLE_MAX = 140;
export const ISSUE_BODY_MAX = 5000;
/** The sentence the reporter is told. A sentence, not a report. */
export const ISSUE_RESOLUTION_MAX = 1000;
export const ISSUE_CUSTOMER_MAX = 120;
/** A reply is a clarification, the same length as one on an update. */
export const ISSUE_COMMENT_MAX = 2000;
/** More evidence than a post carries: photos from more than one person. */
export const ATTACHMENTS_PER_ISSUE = 10;

/** ISS-0042. Numbered per workspace, the way ECOs are. */
export function formatIssueNumber(number: number): string {
  return `ISS-${String(number).padStart(4, "0")}`;
}

// ─── The list's tabs ────────────────────────────────────────────────────────

/**
 * Each tab filters on a stored column, so its count is a count and not a
 * list measured in the browser.
 */
export const ISSUE_TABS = [
  { value: "new", label: "New", empty: "Nothing is waiting to be picked up." },
  { value: "handled", label: "Being handled", empty: "Nothing is being handled right now." },
  { value: "closed", label: "Closed", empty: "No issue has been closed yet." },
  { value: "reported", label: "Reported by me", empty: "You have not reported an issue." },
  { value: "assigned", label: "Assigned to me", empty: "No open issue is assigned to you." },
] as const;

export type IssueTab = (typeof ISSUE_TABS)[number]["value"];

export const DEFAULT_ISSUE_TAB: IssueTab = "new";

export function isIssueTab(value: unknown): value is IssueTab {
  return ISSUE_TABS.some((tab) => tab.value === value);
}

export const ISSUES_PAGE_SIZE = 50;

// ─── Linked work ────────────────────────────────────────────────────────────

/**
 * Where a piece of linked work stands, as far as the issue is concerned.
 *
 *   live      someone is working on it
 *   finished  it is done, so the issue's owner should look at closing it
 *   stopped   it will not happen as it stands: there is no work behind the
 *             issue any more
 */
export type LinkState = "live" | "finished" | "stopped";

const ECO_FINISHED = new Set(["IMPLEMENTED", "CLOSED"]);

export function ecoLinkState(eco: { status: string; deletedAt?: string | null }): LinkState {
  if (eco.deletedAt || eco.status === "REJECTED") return "stopped";
  return ECO_FINISHED.has(eco.status) ? "finished" : "live";
}

export function projectLinkState(project: {
  archivedAt?: string | null;
  stageIsDone: boolean;
}): LinkState {
  if (project.archivedAt) return "stopped";
  return project.stageIsDone ? "finished" : "live";
}

export const LINK_STATE_LABELS: Record<LinkState, string> = {
  live: "In progress",
  finished: "Finished",
  stopped: "Stopped",
};

/**
 * What an issue reads as. The stored status, except that an issue still open
 * with live work linked to it reads "In progress".
 *
 * Worked out and never stored, so it cannot outlive the work: unlink the ECO,
 * reject it or archive the project, and the issue stops saying so.
 */
export type IssueDisplayStatus = "OPEN" | "ACKNOWLEDGED" | "IN_PROGRESS" | "RESOLVED" | "WONT_FIX";

export function displayStatus(
  status: string,
  linkStates: readonly LinkState[]
): IssueDisplayStatus {
  if (!issueIsClosed(status) && linkStates.includes("live")) return "IN_PROGRESS";
  return status as IssueDisplayStatus;
}

export const ISSUE_DISPLAY_LABELS: Record<IssueDisplayStatus, string> = {
  OPEN: ISSUE_STATUS_LABELS.OPEN,
  ACKNOWLEDGED: ISSUE_STATUS_LABELS.ACKNOWLEDGED,
  IN_PROGRESS: "In progress",
  RESOLVED: ISSUE_STATUS_LABELS.RESOLVED,
  WONT_FIX: ISSUE_STATUS_LABELS.WONT_FIX,
};

// ─── What an issue is about ─────────────────────────────────────────────────

/**
 * The records an issue can name. An ECO is not one of them: an ECO answers
 * an issue, and is linked as work.
 */
export const ISSUE_RECORD_KINDS = ["part", "file", "release"] as const;

// ─── Attachments ────────────────────────────────────────────────────────────

/** Where an attachment is downloaded from, as it was uploaded. */
export const issueAttachmentHref = (attachmentId: string) =>
  `/api/issues/attachments/${attachmentId}`;

/** Where a picture is shown from. See `attachmentPreviewHref` in change-log.ts. */
export const issueAttachmentPreviewHref = (attachmentId: string, size: "thumb" | "full") =>
  `/api/issues/attachments/${attachmentId}/preview?size=${size}`;

// ─── Workspace settings ─────────────────────────────────────────────────────

/**
 * The severities a workspace has chosen to use, from `tenants.settings`. None
 * by default, and with none the field is not shown: a small team that does
 * not rank its complaints should not be asked to.
 */
export function issueSeveritiesOf(settings: unknown): string[] {
  const stored = (settings && typeof settings === "object" ? settings : {}) as {
    issueSeverities?: unknown;
  };
  if (!Array.isArray(stored.issueSeverities)) return [];
  return stored.issueSeverities
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

/** How long ago, in whole days, for "waiting 3 days" on the New tab. */
export function daysWaiting(createdAt: string, now: Date): number {
  const ms = now.getTime() - new Date(createdAt).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

export function waitingLabel(createdAt: string, now: Date): string {
  const days = daysWaiting(createdAt, now);
  if (days === 0) return "Reported today";
  return `Waiting ${days} ${days === 1 ? "day" : "days"}`;
}
