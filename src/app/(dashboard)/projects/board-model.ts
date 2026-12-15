// What the board works out from the data it is given: the order of cards in
// a column, who shows in a card's avatar row, how a date and "updated N days
// ago" read, and how one card is patched or put back.
//
// Pure, so the rules can be tested without rendering a board.

import type { ProjectHealth } from "@/lib/projects";

/** A card as GET /api/projects returns it. */
export interface BoardProject {
  id: string;
  name: string;
  description: string | null;
  productLineId: string;
  stageId: string;
  leadId: string | null;
  health: ProjectHealth;
  sourcing: string | null;
  isAccessory: boolean;
  customerName: string | null;
  targetDate: string;
  baselineTargetDate: string;
  lastUpdateAt: string | null;
  createdAt: string;
  archivedAt: string | null;
  memberIds: string[];
  /** Worked out on the server with the reminder job's own rule. */
  updateOverdue: boolean;
}

export interface BoardPerson {
  id: string;
  fullName: string | null;
  /** Absent on the people-picker list, which only holds active people. */
  isActive?: boolean;
}

export interface BoardData {
  projects: BoardProject[];
  people: BoardPerson[];
}

/** A product line or a stage. */
export interface BoardListEntry {
  id: string;
  name: string;
  tone: string;
  sortOrder: number;
  archivedAt: string | null;
  exitCriteria?: string | null;
  isDone?: boolean;
}

/**
 * Cards in a column: by stage, then by target date, then by name. There is no
 * manual order in v1, so this is the whole rule, and it puts the work nearest
 * its date at the top of each stage.
 */
export function sortCards<T extends Pick<BoardProject, "stageId" | "targetDate" | "name">>(
  projects: readonly T[],
  stages: readonly BoardListEntry[]
): T[] {
  const position = new Map(stages.map((stage, index) => [stage.id, index]));
  // A stage the board no longer lists sorts last rather than first.
  const at = (id: string) => position.get(id) ?? stages.length;
  return [...projects].sort(
    (a, b) =>
      at(a.stageId) - at(b.stageId) ||
      a.targetDate.localeCompare(b.targetDate) ||
      a.name.localeCompare(b.name)
  );
}

/** Each line's cards, in order. A line with no cards gets an empty list; see `boardColumns`. */
export function cardsByLine(
  projects: readonly BoardProject[],
  lines: readonly BoardListEntry[],
  stages: readonly BoardListEntry[]
): Map<string, BoardProject[]> {
  const columns = new Map<string, BoardProject[]>(lines.map((line) => [line.id, []]));
  for (const project of sortCards(projects, stages)) {
    columns.get(project.productLineId)?.push(project);
  }
  return columns;
}

/**
 * The columns the board draws: the lines that have a card, in the lines'
 * own order. A line with nothing in it takes no room; a card is put in one
 * from the new-project form or a card's "Move to…" menu, which list every
 * line.
 */
export function boardColumns<T extends { id: string }>(
  lines: readonly T[],
  columns: ReadonlyMap<string, readonly BoardProject[]>
): T[] {
  return lines.filter((line) => (columns.get(line.id)?.length ?? 0) > 0);
}

/** "Raul Gomez" → "RG", "Cristian" → "CR", nobody → "?". */
export function initials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/**
 * Who shows in a card's avatar row: the lead first, then contributors, at
 * most `max` faces and a count of the rest.
 */
export function avatarRow(
  leadId: string | null,
  memberIds: readonly string[],
  max = 4
): { shown: string[]; extra: number } {
  const everyone = [...new Set([...(leadId ? [leadId] : []), ...memberIds])];
  return { shown: everyone.slice(0, max), extra: Math.max(0, everyone.length - max) };
}

/**
 * A stored calendar date ("2027-03-15") as "Mar 15", with the year when it is
 * not this one. Read as a calendar date, never as an instant: parsed as local
 * midnight it would show the day before to anyone west of UTC.
 */
export function formatDay(date: string, now: Date, locale?: string): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(year === now.getFullYear() ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** Whether the target date has moved since the card started reporting. */
export function dateMoved(project: Pick<BoardProject, "targetDate" | "baselineTargetDate">) {
  return project.targetDate !== project.baselineTargetDate;
}

/** "Updated 3 days ago", from the last weekly update. */
export function updatedLabel(lastUpdateAt: string | null, now: Date): string {
  if (!lastUpdateAt) return "No update yet";
  const days = Math.floor((now.getTime() - new Date(lastUpdateAt).getTime()) / 86_400_000);
  if (days <= 0) return "Updated today";
  if (days === 1) return "Updated yesterday";
  return `Updated ${days} days ago`;
}

/**
 * One card changed, every other card left exactly as it is.
 *
 * Used both to apply a change before the server confirms it and to put it
 * back when the server refuses. Putting back means patching with the old
 * values of only the fields that were touched: the list may have been
 * refreshed in between, and a whole-list snapshot would undo that refresh.
 */
export function patchProject(
  projects: readonly BoardProject[],
  id: string,
  patch: Partial<BoardProject>
): BoardProject[] {
  return projects.map((project) => (project.id === id ? { ...project, ...patch } : project));
}

/** The current values of the fields a patch is about to change, for putting them back. */
export function fieldsBefore(
  project: BoardProject,
  patch: Partial<BoardProject>
): Partial<BoardProject> {
  const before: Record<string, unknown> = {};
  for (const key of Object.keys(patch) as Array<keyof BoardProject>) before[key] = project[key];
  return before as Partial<BoardProject>;
}

/** A name for an id, from whichever list knows it. */
export function nameIn(people: readonly BoardPerson[], id: string | null | undefined): string {
  if (!id) return "Nobody";
  return people.find((person) => person.id === id)?.fullName ?? "Someone";
}
