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

import type { RecordRef } from "@/lib/record-refs";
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

// ─── Starting work from an issue ────────────────────────────────────────────

/**
 * `?issue=<id>` beside `?new=1` on the ECO page and the project board: the
 * issue the new record is being started from. The page opens its own create
 * form, filled in from the issue, and its own create route writes the link.
 */
export const ISSUE_PARAM = "issue";
export const startEcoFromIssueHref = (issueId: string) => `/ecos?new=1&${ISSUE_PARAM}=${issueId}`;
export const startProjectFromIssueHref = (issueId: string) =>
  `/projects?new=1&${ISSUE_PARAM}=${issueId}`;

/** As much of an issue as an ECO or a project started from it needs. */
export interface IssueSeed {
  id: string;
  number: number;
  title: string;
  body: string;
  customer: string | null;
  about?: RecordRef[];
  /** The issue fields it has values in, named ("Serial number"). */
  fields?: NamedIssueField[];
}

/**
 * The description an ECO or project started from an issue opens with: what
 * the reporter wrote, then the issue fields it holds, one per line, so the
 * serial number travels with the work.
 */
export function issueSeedDescription(seed: Pick<IssueSeed, "body" | "fields">): string {
  const lines = (seed.fields ?? []).map((field) => `${field.label}: ${field.value}`);
  return lines.length > 0 ? `${seed.body}\n\n${lines.join("\n")}` : seed.body;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The issue named in the address, taken out of it so a reload does not start
 * the same record again. Browser only; null when there is none.
 */
export function takeIssueParam(): string | null {
  const url = new URL(window.location.href);
  const id = url.searchParams.get(ISSUE_PARAM);
  if (id === null) return null;
  url.searchParams.delete(ISSUE_PARAM);
  // Null, as `useOpenOnQuery` passes, and not the current state: Next takes a
  // call carrying its own state object for one of its own and does not note
  // the new address, then puts the old one back on its next update.
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  return UUID.test(id) ? id : null;
}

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

/** At most this many severities, each at most this long: a short ranked list. */
export const ISSUE_SEVERITIES_MAX = 10;
export const ISSUE_SEVERITY_MAX = 40;

/**
 * Whether the report and triage forms ask which customer an issue came from.
 * On unless a workspace has switched it off: a team whose issues all come from
 * its own shop floor has no customer to name. Switching it off hides the field
 * for new reports only; a customer already given is still shown.
 */
export function issueCustomerFieldOf(settings: unknown): boolean {
  const stored = (settings && typeof settings === "object" ? settings : {}) as {
    issueCustomerField?: unknown;
  };
  return stored.issueCustomerField !== false;
}

/**
 * A workspace's own fields on an issue: up to two, each a label it chooses
 * ("Serial number", "Lot", "Order number") and a line of free text per issue.
 * The label is a setting (`tenants.settings.issueField1` / `issueField2`); the
 * value is a column on the issue (`customField1` / `customField2`). Kept by
 * slot, so renaming a label keeps every value, and clearing it hides the
 * field without deleting anything: giving the slot a label again brings the
 * values back.
 */
export const ISSUE_CUSTOM_FIELDS = [
  { key: "customField1", setting: "issueField1" },
  { key: "customField2", setting: "issueField2" },
] as const;

export type IssueCustomFieldKey = (typeof ISSUE_CUSTOM_FIELDS)[number]["key"];

export interface IssueCustomField {
  key: IssueCustomFieldKey;
  label: string;
}

/** A label at most this long; a value at most this long. */
export const ISSUE_FIELD_LABEL_MAX = 40;
export const ISSUE_FIELD_VALUE_MAX = 120;

/** The fields a workspace has named, in slot order. None by default. */
export function issueCustomFieldsOf(settings: unknown): IssueCustomField[] {
  const stored = (settings && typeof settings === "object" ? settings : {}) as Record<
    string,
    unknown
  >;
  return ISSUE_CUSTOM_FIELDS.flatMap(({ key, setting }) => {
    const label = typeof stored[setting] === "string" ? stored[setting].trim() : "";
    return label ? [{ key, label }] : [];
  });
}

export interface NamedIssueField {
  label: string;
  value: string;
}

/** An issue's values in the fields the workspace has named, in slot order. Empty ones left out. */
export function namedIssueFields(
  settings: unknown,
  issue: Partial<Record<IssueCustomFieldKey, string | null>>
): NamedIssueField[] {
  return issueCustomFieldsOf(settings).flatMap((field) => {
    const value = issue[field.key]?.trim();
    return value ? [{ label: field.label, value }] : [];
  });
}

/** A search term at most this long. */
export const ISSUE_SEARCH_MAX = 100;

/**
 * The issue number a search term names, if it names one: "ISS-0042",
 * "iss42", "#42" and "42" all mean 42. Null for anything else.
 */
export function issueNumberIn(term: string): number | null {
  const match = /^(?:iss-?|#)?0*(\d{1,9})$/i.exec(term.trim());
  return match ? Number(match[1]) : null;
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
