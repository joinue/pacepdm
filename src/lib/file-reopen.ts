import type { SupabaseClient } from "@supabase/supabase-js";
import type { ScopedDb } from "@/lib/tenant-db";
import { isObsoleteState, isReleasedState, isReopenTransition } from "@/lib/lifecycle-states";
import { nextRevision } from "@/lib/revision";

/**
 * Taking a released file out of the released state: reopening it for its next
 * revision, or making it obsolete.
 *
 * Both used to run the moment the menu item was clicked, with no confirmation
 * and no reason, and told one person (the file's creator). A released drawing
 * is what the shop and the suppliers build from, so the act now says what it
 * will do before it does it, records why, and tells everyone who can see the
 * file.
 *
 * The rules here apply wherever a file changes state, and there are three
 * places: `files/[fileId]/transition`, `files/bulk-transition`, and
 * `lib/approvals/completion.ts` when the transition went through approval.
 * `docs/plans/change-control.md` records what happened the last time one of
 * the three was missed. A fourth path means a fourth caller of this file.
 */

/** Tenant setting: a released file is reopened only on behalf of an ECO. Off by default. */
export const REOPEN_REQUIRES_ECO_KEY = "reopenRequiresEco";

/** Leaving the released state, or entering Obsolete: the two that need a reason. */
export function transitionNeedsReason(fromState: string, toState: string): boolean {
  return isReleasedState(fromState) || isObsoleteState(toState);
}

export function missingReasonMessage(fromState: string, toState: string): string {
  if (isObsoleteState(toState)) {
    return "Say why this file is being made obsolete. The reason is recorded and sent to everyone who can see the file.";
  }
  if (isReopenTransition(fromState, toState)) {
    return "Say why this released file is being reopened. The reason is recorded and sent to everyone who can see the file.";
  }
  return "Say why this released file is changing state. The reason is recorded and sent to everyone who can see the file.";
}

/**
 * Read the tenant's "reopen only from an ECO" setting. False on a missing
 * row, a missing key or a failed read, like `blocksSelfApproval`: it is a
 * process preference a workspace turns on, and a database blip should not
 * stop an engineer starting a revision.
 */
export async function reopenRequiresEco(db: SupabaseClient, tenantId: string): Promise<boolean> {
  const { data } = await db.from("tenants").select("settings").eq("id", tenantId).maybeSingle();
  const settings = (data?.settings as Record<string, unknown> | null) ?? {};
  return settings[REOPEN_REQUIRES_ECO_KEY] === true;
}

/** Why the vault will not reopen the file, naming the way that works. */
export function ecoOnlyRefusal(fileName: string): string {
  return (
    `This workspace reopens released files only from an ECO. Open the ECO that changes ` +
    `"${fileName}", add the file to it, and use Start revision there. An admin can change ` +
    `this under Admin → Settings ("Released files can only be reopened from an ECO").`
  );
}

// ─── The reason, carried through an approval request ───────────────────────
//
// A reopen that needs approval is applied days later by the approval engine,
// which has only the request row. The reason given when it was asked for
// travels in the request's description, on a line of its own, so the
// approvers read it and the audit row gets it when the transition lands.

const REASON_PREFIX = "Reason: ";

export function withReason(description: string, reason: string | null): string {
  return reason ? `${description}\n${REASON_PREFIX}${reason}` : description;
}

export function reasonFrom(description: string | null | undefined): string | null {
  if (!description) return null;
  const at = description.lastIndexOf(`\n${REASON_PREFIX}`);
  if (at === -1) return null;
  return description.slice(at + 1 + REASON_PREFIX.length).trim() || null;
}

// ─── What the confirmation says ────────────────────────────────────────────

export interface ReopenFacts {
  fileName: string;
  /** The letter the file is released at now. */
  releasedRevision: string | null;
  /** The letter a reopen moves it to. Null when it cannot be worked out. */
  nextRevision: string | null;
  linkedParts: { id: string; partNumber: string }[];
  /** Live share links that hand this file to someone outside: its own, and its parts'. */
  activeShareLinks: number;
  /** The workspace reopens released files only from an ECO. */
  requiresEco: boolean;
}

const MAX_LINKED_PARTS = 25;

/** The facts a reopen or obsolete confirmation is built from. */
export async function loadReopenFacts(
  db: ScopedDb,
  file: { id: string; name: string; revision: string | null }
): Promise<ReopenFacts> {
  // lint-conventions-allow: child-table-direct-query — keyed on a file the
  // route resolved through the scoped client (loadFile) before calling this.
  const { data: links } = await db
    .from("part_files")
    .select("part:parts!part_files_partId_fkey(id, partNumber, deletedAt)")
    .eq("fileId", file.id)
    .limit(MAX_LINKED_PARTS);
  const linkedParts = (
    (links ?? []) as unknown as {
      part: { id: string; partNumber: string; deletedAt: string | null } | null;
    }[]
  )
    .map((l) => l.part)
    .filter((p): p is NonNullable<typeof p> => !!p && !p.deletedAt)
    .map((p) => ({ id: p.id, partNumber: p.partNumber }));

  const now = new Date().toISOString();
  const liveLinks = (resourceType: string, ids: string[]) =>
    ids.length === 0
      ? Promise.resolve({ count: 0 })
      : db
          .from("share_tokens")
          .select("id", { count: "exact", head: true })
          .eq("resourceType", resourceType)
          .in("resourceId", ids)
          .is("revokedAt", null)
          .or(`expiresAt.is.null,expiresAt.gt.${now}`);
  const [fileLinks, partLinks, requiresEco] = await Promise.all([
    liveLinks("file", [file.id]),
    liveLinks(
      "part",
      linkedParts.map((p) => p.id)
    ),
    reopenRequiresEco(
      db.unscoped("tenant settings are read by tenant id, which is the caller's own"),
      db.tenantId
    ),
  ]);

  return {
    fileName: file.name,
    releasedRevision: file.revision,
    nextRevision: file.revision ? (nextRevision(file.revision)?.next ?? null) : null,
    linkedParts,
    activeShareLinks: (fileLinks.count ?? 0) + (partLinks.count ?? 0),
    requiresEco,
  };
}

function partList(parts: { partNumber: string }[]): string {
  const numbers = parts.map((p) => p.partNumber);
  if (numbers.length <= 3) return numbers.join(", ");
  return `${numbers.slice(0, 3).join(", ")} and ${numbers.length - 3} more`;
}

const linkCount = (n: number) => `${n} share link${n === 1 ? "" : "s"}`;

/**
 * What the act will do, in a sentence or two, from the facts. Shown above the
 * reason box, so the person confirming has read the consequence.
 */
export function reopenConsequence(facts: ReopenFacts, toState: string): string {
  const released = facts.releasedRevision
    ? `Rev ${facts.releasedRevision}`
    : "The released version";
  const onParts = facts.linkedParts.length > 0 ? ` on ${partList(facts.linkedParts)}` : "";

  if (isObsoleteState(toState)) {
    const parts =
      facts.linkedParts.length > 0
        ? ` It drops out of the document package for ${partList(facts.linkedParts)}.`
        : "";
    const links =
      facts.activeShareLinks > 0
        ? ` ${linkCount(facts.activeShareLinks)} will stop serving it and tell the supplier to ask for the current document.`
        : "";
    return `Withdraws this file: ${released} is no longer one to build from.${parts}${links} The seeded lifecycle has no way back from Obsolete.`;
  }

  // The letter moves when the first new version is checked in, not now: until
  // then the file holds exactly what was released (lib/file-revision.ts).
  const starts = facts.nextRevision
    ? `Reopens it for revision ${facts.nextRevision}, which starts at the first check-in.`
    : "Reopens it for its next revision, which starts at the first check-in.";
  const until = facts.nextRevision
    ? `${facts.nextRevision} is released`
    : "the next one is released";
  const links = facts.activeShareLinks > 0 ? ` (${linkCount(facts.activeShareLinks)})` : "";
  // "…on RVW-1001, and for suppliers (2 share links), until…" with parts;
  // "…, for suppliers too, until…" without.
  const forWhom = onParts
    ? `${onParts}, and for suppliers${links},`
    : `, for suppliers too${links},`;
  return `${starts} ${released} stays the released version${forWhom} until ${until}. Until something is checked in, the reopen can be cancelled.`;
}

/** The notification everyone who can see the file gets when it is reopened. */
export function reopenNotice(input: {
  actor: string;
  fileName: string;
  releasedRevision: string | null;
  nextRevision: string | null;
  reason: string | null;
}): { title: string; message: string } {
  const at = input.releasedRevision ? `, released at Rev ${input.releasedRevision},` : "";
  const to = input.nextRevision
    ? ` to start Rev ${input.nextRevision}`
    : " to start its next revision";
  return {
    title: "Released file reopened",
    message: `${input.actor} reopened "${input.fileName}"${at}${to}${input.reason ? `: ${input.reason}` : ""}`,
  };
}
