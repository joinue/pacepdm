/**
 * The sections of Home, in their default order, and how a person's own
 * choices (hidden, moved) arrange them (docs/plans/home-page.md, check 3).
 *
 * Client-safe: plain data, no server imports. The page renders from it and
 * the Customize Home panel edits it, so the two cannot disagree.
 */

export const HOME_SECTIONS = [
  // A row of actions above the sections. It can be hidden, not moved.
  { id: "start-something", label: "Start something", pinned: true },
  { id: "needs-you", label: "Needs you", pinned: false },
  { id: "team-queues", label: "Team queues", pinned: false },
  { id: "your-reports", label: "Your reports and requests", pinned: false },
  { id: "pick-up", label: "Pick up where you left off", pinned: false },
  { id: "your-projects", label: "Your projects", pinned: false },
  { id: "change-pipeline", label: "Change pipeline", pinned: false },
  { id: "whats-new", label: "What's new", pinned: false },
  { id: "activity", label: "Recent activity", pinned: false },
] as const;

export type HomeSectionId = (typeof HOME_SECTIONS)[number]["id"];

export const HOME_SECTION_IDS = HOME_SECTIONS.map((s) => s.id) as [
  HomeSectionId,
  ...HomeSectionId[],
];

const PINNED = new Set<string>(HOME_SECTIONS.filter((s) => s.pinned).map((s) => s.id));

export function isHomeSectionId(value: unknown): value is HomeSectionId {
  return typeof value === "string" && (HOME_SECTION_IDS as string[]).includes(value);
}

export function homeSectionLabel(id: HomeSectionId): string {
  return HOME_SECTIONS.find((s) => s.id === id)!.label;
}

/** Whether a section stays where it is (it can only be hidden). */
export function isPinnedHomeSection(id: HomeSectionId): boolean {
  return PINNED.has(id);
}

/**
 * Every section in the order this person sees them. Pinned ones first, then
 * the ones they placed, in their order, then any they never placed (one added
 * after they last saved) at the end, in the default order.
 */
export function arrangeHomeSections(order: readonly HomeSectionId[]): HomeSectionId[] {
  const placed = order.filter((id, i) => !PINNED.has(id) && order.indexOf(id) === i);
  const rest = HOME_SECTION_IDS.filter((id) => !PINNED.has(id) && !placed.includes(id));
  return [...HOME_SECTION_IDS.filter((id) => PINNED.has(id)), ...placed, ...rest];
}

/**
 * The full order to save after someone rearranged the sections they can see.
 * Sections they cannot see (an area switched off, a permission they lack)
 * keep their places, so turning one back on finds it where it was.
 *
 * An order that comes out as the default is saved as none at all. Saving
 * without moving anything must not pin today's order: a section added later
 * would land at the end for that person instead of where it belongs.
 */
export function withRearranged(
  fullOrder: readonly HomeSectionId[],
  shownOrder: readonly HomeSectionId[]
): HomeSectionId[] {
  const shown = new Set(shownOrder);
  const next = [...shownOrder];
  const order = arrangeHomeSections(fullOrder)
    .filter((id) => !PINNED.has(id))
    .map((id) => (shown.has(id) ? next.shift()! : id));
  const isDefault = order.every((id, i) => id === DEFAULT_MOVABLE[i]);
  return isDefault ? [] : order;
}

const DEFAULT_MOVABLE = HOME_SECTION_IDS.filter((id) => !PINNED.has(id));
