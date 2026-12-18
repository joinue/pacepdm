/**
 * Which share links need their sender's attention, and why.
 *
 * A link is live: it shows the current released revision, whenever it is
 * opened (docs/decisions/supplier-access.md). What it cannot do is reach the
 * supplier who saved a drawing last week and has not opened the link since.
 * The person who sent it can, so their list of links says which ones have
 * moved on since they were last opened.
 *
 * Measured against the last time the link was opened, not against when it was
 * made: the app cannot know when a link was sent, and a "mark as re-sent"
 * button is a step people forget.
 *
 * No server imports: safe in client components. What a link carries and when
 * it was last released is read by `share-link-standing.ts`.
 */
import { parseInstant } from "@/lib/timezone";

/** What a link carries, as it stands now. */
export interface LinkStanding {
  /**
   * When anything the link shows was last released: a file's release, a part's
   * change order or one of its documents, a BOM revision's release. Null when
   * nothing it shows has a recorded release date.
   */
  revisedAt: string | null;
  /** It, or the part it is for, has been made Obsolete. */
  obsolete: boolean;
}

export type AttentionReason = "revised" | "obsolete" | "never-opened" | "expiring";

export const ATTENTION_LABELS: Record<AttentionReason, string> = {
  revised: "Revised since last opened",
  obsolete: "Now obsolete",
  "never-opened": "Not opened yet",
  expiring: "Expires soon",
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** A link nobody has opened this long after it was made is worth a nudge. */
export const NEVER_OPENED_AFTER_MS = 7 * DAY_MS;
/** A link that stops working within this long is worth renewing in time. */
export const EXPIRING_WITHIN_MS = 7 * DAY_MS;

/** A stored time as milliseconds, or null. Columns without a zone are UTC. */
export function instantMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = parseInstant(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Released after it was last opened. A link never opened is not "revised":
 * whoever has it has not seen the old version either.
 */
export function revisedSinceOpened(
  revisedAt: string | null | undefined,
  lastAccessedAt: string | null | undefined
): boolean {
  const revised = instantMs(revisedAt);
  const opened = instantMs(lastAccessedAt);
  return revised !== null && opened !== null && revised > opened;
}

export interface AttentionLink {
  status: "active" | "expired" | "revoked";
  createdAt: string;
  expiresAt: string | null;
  accessCount: number;
  lastAccessedAt: string | null;
}

/** Why this link needs a look, most pressing first. Empty for one that has ended. */
export function attentionReasons(
  link: AttentionLink,
  standing: LinkStanding | undefined,
  nowMs: number = Date.now()
): AttentionReason[] {
  if (link.status !== "active") return [];
  const reasons: AttentionReason[] = [];
  if (standing && revisedSinceOpened(standing.revisedAt, link.lastAccessedAt)) {
    reasons.push("revised");
  }
  if (standing?.obsolete) reasons.push("obsolete");
  const created = instantMs(link.createdAt);
  if (link.accessCount === 0 && created !== null && nowMs - created >= NEVER_OPENED_AFTER_MS) {
    reasons.push("never-opened");
  }
  const expires = instantMs(link.expiresAt);
  if (expires !== null && expires > nowMs && expires - nowMs <= EXPIRING_WITHIN_MS) {
    reasons.push("expiring");
  }
  return reasons;
}
