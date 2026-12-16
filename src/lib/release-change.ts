import { ECO_REASON_LABELS } from "@/lib/status-flows";

/**
 * Why a release was made: the reason its ECO gave.
 *
 * Only the ECO's title used to leave the ECO. The reason category and the
 * description stayed inside it, so someone holding a release package (the
 * page, its ZIP, a shared link) could see what changed and not why. This is
 * the part of the ECO that travels with the release, captured when the release
 * is, so it reads the same after the ECO is closed.
 *
 * No server imports: safe in client components.
 */
export interface ReleaseChange {
  /** The ECO's title. */
  title: string;
  /** The reason category as stored (`DEFECT_FIX`). */
  reason: string | null;
  /** That category as a person reads it ("Defect / Failure Fix"). */
  reasonLabel: string | null;
  /** The ECO's description, whole. */
  description: string | null;
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

export function releaseChangeFromEco(eco: {
  title?: unknown;
  reason?: unknown;
  description?: unknown;
}): ReleaseChange {
  const reason = text(eco.reason);
  return {
    title: text(eco.title) ?? "",
    reason,
    reasonLabel: reason ? (ECO_REASON_LABELS[reason] ?? reason) : null,
    description: text(eco.description),
  };
}

/**
 * The release's note, filled from the ECO: "Defect / Failure Fix: the hole was
 * 6.5 mm and the bolt is M7." Null when the ECO gave neither a reason nor a
 * description.
 */
export function releaseNote(change: ReleaseChange): string | null {
  const parts = [change.reasonLabel, change.description].filter(Boolean);
  return parts.length > 0 ? parts.join(": ") : null;
}

/** The start of a long description, cut at a word, for a row with little room. */
export function startOf(value: string, max = 160): string {
  const flat = value.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
