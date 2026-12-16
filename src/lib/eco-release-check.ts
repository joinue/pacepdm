// What implementing an ECO will release, and what would stop it releasing
// what the reviewers approved.
//
// `implement_eco` (migration 049) releases each file the ECO lists, and each
// file linked to a part it lists, but only a file it finds in WIP and not
// checked out. Anything else it skipped without a word — while still stamping
// the file's version with the ECO and, for a listed file, writing an audit row
// that said it had transitioned. It also released files and parts sitting in
// the trash. The ECO went to IMPLEMENTED regardless (AUD-003 CHG-2).
//
// It also bumped each listed part's revision itself when the item named none,
// with `chr(ascii + 1)`: R3, 01 and Z made it raise, and the letters it landed
// on included the reserved I, O, Q, S and X. An explicit revision was never
// checked. Once approved, an ECO that failed there could not be implemented,
// edited or deleted (AUD-003 CHG-3). The revision a part becomes is now worked
// out here, with the rules in `revision.ts`, and written onto the item at
// submission so the approvers see it; the function only applies it.
//
// This runs the same selection in advance and names every file or part the
// function would mishandle. It is checked when an ECO is submitted — the
// cheapest moment to fix any of it, and from then on the content lock in
// `eco-content-lock.ts` keeps it that way — and again before implementing, for
// ECOs submitted before that lock existed. With nothing blocking, what the
// function does and what it reports agree.

import { getServiceClient } from "@/lib/db";
import { serverError } from "@/lib/api-route";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { nextRevision, revisionTargetProblem } from "@/lib/revision";
import { isReleasedState } from "@/lib/lifecycle-states";
import { ecoCapabilities } from "@/lib/eco-capabilities";
import { isObsoleteState } from "@/lib/lifecycle-states";
import { readPartChanges, type PartChanges } from "@/lib/eco-part-changes";
import { bomCanBeReleasedByEco } from "@/lib/status-flows";

export interface EcoReleasePlan {
  /** Files implement will move from WIP to Released. */
  filesToRelease: { id: string; name: string; createdById: string | null }[];
  /** Parts implement will release at a new revision. */
  partsToRelease: {
    id: string;
    partNumber: string;
    toRevision: string;
    /** The design fields this release changes, when the item carries any. */
    changes?: PartChanges;
  }[];
  /** BOMs implement will release. One already Released is not among them. */
  bomsToRelease: { id: string; name: string }[];
  /**
   * Files on the ECO that are Released and unchanged. Implement leaves them
   * exactly as they are: nothing about them is this ECO's doing.
   */
  filesUnchanged: { id: string; name: string }[];
  /**
   * What an item added as Remove makes Obsolete instead of releasing
   * (migration 083). A record that is already Obsolete is left out: nothing
   * happens to it.
   */
  toObsolete: {
    parts: { id: string; partNumber: string }[];
    files: { id: string; name: string }[];
    boms: { id: string; name: string }[];
  };
  /** Each thing that would stop implement doing what was approved, as a sentence. */
  blockers: string[];
  /**
   * Part items with no "To revision", and the revision each will become. The
   * caller writes these onto the items (`fillPartRevisions`) before the ECO
   * moves on, so what is approved and what is released are the same letter.
   */
  revisionsToFill: { itemId: string; partNumber: string; toRevision: string }[];
}

interface ItemRow {
  id: string;
  fileId: string | null;
  partId: string | null;
  bomId: string | null;
  toRevision: string | null;
  changeType: string | null;
  proposedChanges?: unknown;
}
interface BomRow {
  id: string;
  name: string;
  status: string;
  deletedAt: string | null;
}
interface PartRow {
  id: string;
  partNumber: string;
  revision: string | null;
  lifecycleState: string | null;
  deletedAt: string | null;
}
interface LinkRow {
  id: string;
  partId: string;
  fileId: string;
}
interface FileRow {
  id: string;
  name: string;
  lifecycleState: string;
  isCheckedOut: boolean;
  deletedAt: string | null;
  createdById: string | null;
  // A to-one join, which the client's types describe as an array.
  checkedOutBy: { fullName: string | null } | { fullName: string | null }[] | null;
}

/**
 * @param moment "submit" or "implement" — only changes what the messages tell
 *   the user to do, since a submitted ECO's files can no longer be checked in.
 */
export async function checkEcoRelease(
  tenantId: string,
  ecoId: string,
  moment: "submit" | "implement"
): Promise<EcoReleasePlan> {
  const db = getServiceClient();
  const blockers: string[] = [];
  const capabilities = await ecoCapabilities(db);
  // `proposedChanges` exists only once migration 083 is applied; asking for
  // it before then fails the whole read.
  const itemColumns: string = capabilities.itemCarriesChanges
    ? "id, fileId, partId, bomId, toRevision, changeType, proposedChanges"
    : "id, fileId, partId, bomId, toRevision, changeType";

  // lint-conventions-allow: child-table-direct-query — this module uses the
  // service client, and every child read below is keyed by ids that came from
  // an ECO the caller loaded through the scoped client; parts, files and
  // requests are additionally filtered by tenant.
  const items = (await selectAll((from, to) =>
    db.from("eco_items").select(itemColumns).eq("ecoId", ecoId).order("id").range(from, to)
  )) as unknown as ItemRow[];

  // An item added as Remove is made Obsolete, not released. The choice was
  // never read: "Remove" released the part like any other.
  const isRemove = (item: ItemRow) => item.changeType === "REMOVE";
  const removing = items.filter(isRemove);
  if (removing.length > 0 && !capabilities.removeMakesObsolete) {
    blockers.push(
      `This ECO removes ${removing.length === 1 ? "an item" : `${removing.length} items`}. ` +
        `Making an item obsolete needs a database update that has not been applied yet ` +
        `(migration 083); until it is, the item would be released instead. ` +
        (moment === "submit"
          ? "Take the Remove items off the ECO, or apply the update first."
          : "Apply the update, or have an approver reject the ECO so the Remove items can be taken off.")
    );
  }

  const partIds = [...new Set(items.map((i) => i.partId).filter((x): x is string => !!x))];
  // Only a part being released takes its linked files with it. A removed
  // part's drawing may document other parts, so it is left as it is.
  const releasingPartIds = [
    ...new Set(
      items
        .filter((i) => !isRemove(i))
        .map((i) => i.partId)
        .filter((x): x is string => !!x)
    ),
  ];
  const removeFileIds = new Set(removing.map((i) => i.fileId).filter((x): x is string => !!x));
  const removeBomIds = new Set(removing.map((i) => i.bomId).filter((x): x is string => !!x));
  const directFileIds = new Set(
    items
      .filter((i) => !isRemove(i))
      .map((i) => i.fileId)
      .filter((x): x is string => !!x)
  );
  const toObsolete: EcoReleasePlan["toObsolete"] = { parts: [], files: [], boms: [] };

  const keepsRevision = capabilities.firstReleaseKeepsRevision;

  const [parts, links] = await Promise.all([
    selectAllIn<PartRow>(partIds, (chunk, from, to) =>
      db
        .from("parts")
        .select("id, partNumber, revision, lifecycleState, deletedAt")
        .eq("tenantId", tenantId)
        .in("id", chunk)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<LinkRow>(releasingPartIds, (chunk, from, to) =>
      db
        .from("part_files")
        .select("id, partId, fileId")
        .in("partId", chunk)
        .order("id")
        .range(from, to)
    ),
  ]);

  const partNumberById = new Map(parts.map((p) => [p.id, p.partNumber]));
  const partById = new Map(parts.map((p) => [p.id, p]));
  const revisionsToFill: EcoReleasePlan["revisionsToFill"] = [];
  const partsToRelease: EcoReleasePlan["partsToRelease"] = [];
  // Once submitted, an item can only be changed by taking the ECO back to draft.
  const reopen =
    moment === "submit"
      ? "Remove the part from the ECO and add it again"
      : "Have an approver reject the ECO, reopen it as a draft, and add the part again";

  for (const part of parts) {
    if (part.deletedAt) {
      blockers.push(
        `Part ${part.partNumber} is in the trash. Restore it, or remove it from the ECO.`
      );
    }
  }

  for (const item of items) {
    const part = item.partId ? partById.get(item.partId) : undefined;
    if (!part || part.deletedAt) continue;

    if (isRemove(item)) {
      if (!isObsoleteState(part.lifecycleState)) {
        toObsolete.parts.push({ id: part.id, partNumber: part.partNumber });
      }
      continue;
    }

    const current = (part.revision ?? "").trim();
    const explicit = (item.toRevision ?? "").trim();
    // A part that has never been released keeps the revision it was created
    // with: its first release is not a change to it
    // (docs/decisions/revisions.md). Only where the database's function
    // agrees, or an approved ECO would be refused at the last step.
    const firstRelease = keepsRevision && !!current && !isReleasedState(part.lifecycleState ?? "");
    const target = explicit || (firstRelease ? current : nextRevision(current)?.next);

    if (!target) {
      blockers.push(
        (current
          ? `Part ${part.partNumber} is at revision ${current}, which cannot be followed on from automatically. `
          : `Part ${part.partNumber} has no revision to follow on from. `) +
          `${reopen} with the revision it should become.`
      );
      continue;
    }

    const sameAsNow = revisionTargetProblem(current, target) === "same";
    const problem = firstRelease && sameAsNow ? null : revisionTargetProblem(current, target);
    if (problem) {
      blockers.push(
        `Part ${part.partNumber} is at revision ${current}, so it cannot be released as ` +
          `${problem === "same" ? "the same revision" : `revision ${target}, which comes before it`}. ` +
          `${reopen} with a later revision.`
      );
      continue;
    }

    if (!explicit) {
      revisionsToFill.push({ itemId: item.id, partNumber: part.partNumber, toRevision: target });
    }
    const changes = capabilities.itemCarriesChanges ? readPartChanges(item.proposedChanges) : {};
    partsToRelease.push({
      id: part.id,
      partNumber: part.partNumber,
      toRevision: target,
      ...(Object.keys(changes).length > 0 ? { changes } : {}),
    });
  }

  /** For a file reached only through a part, which part — for the message. */
  const viaPart = new Map<string, string>();
  for (const link of links) {
    if (!directFileIds.has(link.fileId) && !viaPart.has(link.fileId)) {
      viaPart.set(link.fileId, partNumberById.get(link.partId) ?? "a part on this ECO");
    }
  }
  const fileIds = [...new Set([...directFileIds, ...removeFileIds, ...links.map((l) => l.fileId)])];

  const [files, pendingRequests] = await Promise.all([
    selectAllIn<FileRow>(fileIds, (chunk, from, to) =>
      db
        .from("files")
        .select(
          "id, name, lifecycleState, isCheckedOut, deletedAt, createdById, checkedOutBy:tenant_users!files_checkedOutById_fkey(fullName)"
        )
        .eq("tenantId", tenantId)
        .in("id", chunk)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<{ id: string; entityId: string }>(fileIds, (chunk, from, to) =>
      db
        .from("approval_requests")
        .select("id, entityId")
        .eq("tenantId", tenantId)
        .eq("entityType", "file")
        .in("entityId", chunk)
        .eq("status", "PENDING")
        .order("id")
        .range(from, to)
    ),
  ]);

  const awaitingApproval = new Set(pendingRequests.map((r) => r.entityId));
  const filesToRelease: EcoReleasePlan["filesToRelease"] = [];
  const filesUnchanged: EcoReleasePlan["filesUnchanged"] = [];

  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    const part = viaPart.get(file.id);
    const label = part ? `${file.name} (linked to ${part})` : file.name;
    const detach = part ? `unlink it from ${part}` : "remove it from the ECO";

    if (removeFileIds.has(file.id)) {
      // Made Obsolete, whatever state it is in. The function refuses one
      // that is checked out; saying so here beats a refusal after approval.
      if (file.deletedAt) {
        blockers.push(`${file.name} is in the trash. Restore it, or remove it from the ECO.`);
      } else if (isObsoleteState(file.lifecycleState)) {
        // Already obsolete: nothing to do.
      } else if (file.isCheckedOut) {
        const holder = Array.isArray(file.checkedOutBy) ? file.checkedOutBy[0] : file.checkedOutBy;
        blockers.push(
          `${file.name} is checked out by ${holder?.fullName ?? "someone"}, so it cannot be made obsolete. Undo the checkout first.`
        );
      } else if (awaitingApproval.has(file.id)) {
        blockers.push(
          `${file.name} has a lifecycle change awaiting approval. Have it decided or recalled first.`
        );
      } else {
        toObsolete.files.push({ id: file.id, name: file.name });
      }
      continue;
    }

    if (file.deletedAt) {
      blockers.push(`${label} is in the trash. Restore it, or ${detach}.`);
    } else if (file.isCheckedOut) {
      const holder = Array.isArray(file.checkedOutBy) ? file.checkedOutBy[0] : file.checkedOutBy;
      const who = holder?.fullName ?? "someone";
      blockers.push(
        moment === "submit"
          ? `${label} is checked out by ${who}. Check it in first — once the ECO is submitted, its files are locked.`
          : `${label} is checked out by ${who}. Undo the checkout, or, if it holds changes the ECO needs, have an approver reject the ECO so it can be reopened.`
      );
    } else if (awaitingApproval.has(file.id)) {
      blockers.push(
        `${label} has a lifecycle change awaiting approval. Have it decided or recalled first.`
      );
    } else if (file.lifecycleState === "WIP") {
      filesToRelease.push({ id: file.id, name: file.name, createdById: file.createdById });
    } else if (isReleasedState(file.lifecycleState)) {
      // Already Released is fine where something else on the ECO changes: a
      // part carries several documents and one of them was revised. It is the
      // whole of the ECO being like this that is refused, below.
      filesUnchanged.push({ id: file.id, name: file.name });
    } else {
      // `implement_eco` releases from WIP only and leaves any other state
      // untouched.
      blockers.push(
        `${label} is ${file.lifecycleState}. Implementing releases files from WIP and leaves ` +
          `any other state as it is, so ` +
          (moment === "submit"
            ? `move it back to WIP, or ${detach}.`
            : `have an approver reject the ECO so it can be reopened, then move it back to WIP or ${detach}.`)
      );
    }
  }

  // BOMs the ECO carries. One in a state implement releases from counts as a
  // change; one already Released is left as it is.
  const bomIds = [...new Set(items.map((i) => i.bomId).filter((x): x is string => !!x))];
  const boms = await selectAllIn<BomRow>(bomIds, (chunk, from, to) =>
    db
      .from("boms")
      .select("id, name, status, deletedAt")
      .eq("tenantId", tenantId)
      .in("id", chunk)
      .order("id")
      .range(from, to)
  );
  const bomsToRelease = boms
    .filter((b) => !removeBomIds.has(b.id) && !b.deletedAt && bomCanBeReleasedByEco(b.status))
    .map((b) => ({ id: b.id, name: b.name }));
  for (const bom of boms.filter((b) => removeBomIds.has(b.id) && !b.deletedAt)) {
    if (bom.status === "RELEASED") {
      toObsolete.boms.push({ id: bom.id, name: bom.name });
    } else if (bom.status !== "OBSOLETE") {
      // The function refuses this; a draft has nothing to withdraw.
      blockers.push(
        `BOM ${bom.name} is on this ECO to be removed, but it has not been released. Delete the draft, or take it off the ECO.`
      );
    }
  }

  // An ECO that would change nothing. It used to go all the way through:
  // Submit, Approve, Mark Implemented, "ECO implemented", a Release, and the
  // untouched drawing's only version stamped "Released by ECO-…". Refused only
  // when nothing else is wrong, so the list a person reads is the list of
  // things to fix, not this on top of them.
  if (
    blockers.length === 0 &&
    filesToRelease.length === 0 &&
    partsToRelease.length === 0 &&
    bomsToRelease.length === 0 &&
    toObsolete.parts.length + toObsolete.files.length + toObsolete.boms.length === 0
  ) {
    blockers.push(nothingChangesBlocker(moment, items.length, filesUnchanged));
  }

  return {
    filesToRelease,
    partsToRelease,
    bomsToRelease,
    filesUnchanged,
    toObsolete,
    blockers,
    revisionsToFill,
  };
}

/** Why an ECO with nothing to release is refused, and what to do instead. */
function nothingChangesBlocker(
  moment: "submit" | "implement",
  itemCount: number,
  unchanged: { name: string }[]
): string {
  if (itemCount === 0) {
    return moment === "submit"
      ? "This ECO has no items. Add the part, file or BOM it changes, then submit."
      : "This ECO has no items, so implementing it would release nothing. Have an approver reject it so it can be reopened and given the items it changes.";
  }
  const names = unchanged.slice(0, 3).map((f) => f.name);
  const which =
    names.length === 0
      ? "what it changes"
      : names.length === unchanged.length
        ? names.join(", ")
        : `${names.join(", ")} and ${unchanged.length - names.length} more`;
  return moment === "submit"
    ? `Nothing on this ECO has changed since it was last released. Start the next revision of ${which}, check in the change, then submit.`
    : `Nothing on this ECO has changed since it was last released, so implementing it would release nothing. Have an approver reject it so it can be reopened, then start the next revision of ${which}, check in the change, and submit again.`;
}

/**
 * Record the revisions `checkEcoRelease` worked out on the items that named
 * none. Keyed by the ECO as well as the item, so a stray item id cannot reach
 * another ECO's rows.
 *
 * Throws on a failed write: the database function refuses a part item with no
 * revision, so carrying on would only fail later with a vaguer message.
 */
export async function fillPartRevisions(
  ecoId: string,
  fills: EcoReleasePlan["revisionsToFill"]
): Promise<void> {
  const db = getServiceClient();
  for (const fill of fills) {
    const { error } = await db
      .from("eco_items")
      .update({ toRevision: fill.toRevision })
      .eq("id", fill.itemId)
      .eq("ecoId", ecoId);
    if (error) {
      throw serverError(
        `Could not record revision ${fill.toRevision} for part ${fill.partNumber}.`,
        error
      );
    }
  }
}

/** One message naming the first few blockers, for an error the user reads. */
export function describeBlockers(subject: string, blockers: string[]): string {
  const shown = blockers.slice(0, 4);
  const more = blockers.length - shown.length;
  return (
    `${subject}: ${shown.join(" ")}` + (more > 0 ? ` And ${more} more — see the details.` : "")
  );
}
