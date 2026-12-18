import { auditActionLabel } from "@/lib/audit-labels";
import { describeChanges } from "@/lib/audit-changes";
import { describePartChanges, readPartChanges } from "@/lib/eco-part-changes";
import { fileRoleLabel, plainWords } from "@/lib/file-roles";
import { isObsoleteState, isReleasedState, isReopenTransition } from "@/lib/lifecycle-states";
import { BOM_STATUS_LABELS, ECO_STATUS_LABELS } from "@/lib/status-flows";

/**
 * One audit row as one line of a record's history, in plain words.
 *
 * The audit log stores what happened as an action key and a bag of details
 * ("file.transition", `{ from: "Released", to: "WIP" }`). A record's own
 * history says it the way a person would: "Reopened to start Rev C." This
 * module is that translation, and nothing else: no database, no React, so
 * every sentence is a unit test.
 *
 * Rows are rendered from the row's own entity and from names looked up by id
 * (`HistoryContext.names`), not from `details` alone: older rows often lack
 * the record's name or number.
 *
 * Returning null leaves a row out. Downloads and thumbnail changes are in the
 * audit log; they are not part of how the record came to be what it is.
 */

export type HistoryRecordType = "file" | "part" | "eco" | "bom" | "issue";

export interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  userId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface FileVersionFact {
  version: number;
  /** The letter the version was checked in under. */
  revision: string | null;
  comment: string | null;
  createdAt: string;
}

export interface HistoryContext {
  /** The record whose history this is. A row about another record is prefixed with that record's name. */
  subject: { type: HistoryRecordType; id: string };
  names: {
    /** tenant_users id → name. */
    people: Map<string, string>;
    files: Map<string, string>;
    parts: Map<string, string>;
    /** ECO id → its number. */
    ecos: Map<string, string>;
    boms: Map<string, string>;
    /** ECO id → the release it produced, when it has one. */
    releases: Map<string, string>;
  };
  /** A file's versions, by file id: which revision a release was, and check-in comments. */
  versions: Map<string, FileVersionFact[]>;
  /** Every row being rendered together, so a release can name who asked for it. */
  rows: AuditRow[];
}

export interface HistoryLine {
  text: string;
  /** A comment or a reason, shown quoted under the line. */
  detail: string | null;
  /** The ECO, approval or release involved. */
  link: { href: string; label: string } | null;
}

/** Actions that are in the audit log and not in a record's history. */
const NOT_HISTORY = new Set([
  "file.download",
  "file.bulk_download",
  "file.thumbnail.manual_upload",
  "file.thumbnail.regenerated",
  "file.purge",
  "part.thumbnail.update",
  "part.thumbnail.delete",
  "bom.thumbnail.update",
  "bom.thumbnail.delete",
  // An issue's replies are in its thread, on the same page as its history.
  "issue.comment",
  "issue.comment_edit",
  "issue.comment_withdraw",
]);

/** How close a release row and its "approval completed" twin are written. */
const SAME_MOMENT_MS = 10_000;

const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value : null;
const num = (value: unknown): number | null => (typeof value === "number" ? value : null);
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const at = (row: AuditRow) => new Date(row.createdAt).getTime();

function line(text: string, extra: Partial<HistoryLine> = {}): HistoryLine {
  return { text, detail: extra.detail ?? null, link: extra.link ?? null };
}

export function describeHistoryRow(row: AuditRow, ctx: HistoryContext): HistoryLine | null {
  if (NOT_HISTORY.has(row.action)) return null;
  const described = describe(row, ctx);
  if (!described) return null;
  const prefix = aboutAnotherRecord(row, ctx);
  return prefix ? { ...described, text: `${prefix}: ${described.text}` } : described;
}

/** "RVW-1001-bracket-drawing.pdf" or "ECO-0011" when the row is about a related record. */
function aboutAnotherRecord(row: AuditRow, ctx: HistoryContext): string | null {
  if (row.entityType === ctx.subject.type && row.entityId === ctx.subject.id) return null;
  const d = row.details ?? {};
  if (row.entityType === "file")
    return ctx.names.files.get(row.entityId) ?? str(d.name) ?? "A file";
  if (row.entityType === "eco") {
    return ctx.names.ecos.get(row.entityId) ?? str(d.ecoNumber) ?? "An ECO";
  }
  if (row.entityType === "part") {
    return ctx.names.parts.get(row.entityId) ?? str(d.partNumber) ?? "A part";
  }
  if (row.entityType === "bom") return ctx.names.boms.get(row.entityId) ?? str(d.name) ?? "A BOM";
  return null;
}

function describe(row: AuditRow, ctx: HistoryContext): HistoryLine | null {
  const d = row.details ?? {};
  const ecoLink = () => {
    const ecoId = str(d.ecoId);
    const label = str(d.ecoNumber) ?? (ecoId ? ctx.names.ecos.get(ecoId) : null) ?? "the ECO";
    return { label, link: ecoId ? { href: `/ecos/${ecoId}`, label } : null };
  };

  switch (row.action) {
    // ── Files ────────────────────────────────────────────────────────────
    case "file.upload": {
      const initial = str(d.initialState);
      // A drawing brought in at the revision it already had elsewhere.
      const startedAt = str(d.startingRevision) ? `, at Rev ${str(d.startingRevision)}` : "";
      return line(
        initial && initial !== "WIP"
          ? `Uploaded as version 1${startedAt}, loaded straight in as ${initial} without approval.`
          : `Uploaded as version 1${startedAt}.`
      );
    }
    case "file.upload_version":
      return line(`Uploaded version ${num(d.version) ?? "?"}.`);
    case "file.checkout":
      return line("Checked out.");
    case "file.checkin": {
      const version = num(d.version);
      const fact = versionFact(ctx, row.entityId, version);
      // The first check-in after a release is where the next revision starts.
      const started = str(d.startedRevision);
      return line(
        `Checked in version ${version ?? "?"}${started ? `, the first of Rev ${started}` : ""}.`,
        { detail: str(d.comment) ?? usefulComment(fact?.comment) }
      );
    }
    case "file.undo_checkout": {
      const reason = str(d.reason);
      return line(
        reason === "user_deactivated" || reason === "user_removed"
          ? "Checkout undone: the person holding it left the workspace. Nothing was checked in."
          : "Checkout undone. Nothing was checked in."
      );
    }
    case "file.transition":
    case "file.bulk_transition": {
      const from = str(d.from) ?? "";
      const to = str(d.to) ?? "";
      const reason = str(d.reason);
      if (isReleasedState(to)) {
        return line(`Released${revisionPhrase(revisionAt(ctx, row))}.`, { detail: reason });
      }
      if (isReopenTransition(from, to)) {
        const next = revisionAfter(ctx, row);
        return line(`Reopened to start ${next ? `Rev ${next}` : "the next revision"}.`, {
          detail: reason,
        });
      }
      if (isObsoleteState(to)) return line("Made obsolete.", { detail: reason });
      return line(from && to ? `Moved from ${from} to ${to}.` : "State changed.", {
        detail: reason,
      });
    }
    case "file.approval.requested":
    case "eco.approval.requested":
    case "bom.approval.requested":
    case "part.approval.requested": {
      const what = transitionName(str(d.title));
      return line(what ? `Sent for approval (${what}).` : "Sent for approval.");
    }
    case "file.transition.approved": {
      const to = str(d.newState) ?? "";
      const people = requestedAndApproved(row, ctx);
      const what = isReleasedState(to)
        ? `Released${revisionPhrase(revisionAt(ctx, row))}`
        : `Moved to ${to || "its next state"} after approval`;
      return line(`${what}.${people ? ` ${people}` : ""}`);
    }
    case "file.eco_implemented": {
      const { label, link } = ecoLink();
      if (d.transitioned === true) {
        return line(`Released${revisionPhrase(str(d.revision))} by ${label}.`, { link });
      }
      return line(`Listed on ${label}. It was already released, so the ECO did not change it.`, {
        link,
      });
    }
    case "file.eco_obsoleted": {
      const { label, link } = ecoLink();
      return line(`Made obsolete by ${label}.`, { link });
    }
    case "file.rename": {
      const from = str(d.oldName);
      const to = str(d.newName);
      return line(from && to ? `Renamed from “${from}” to “${to}”.` : "Renamed.");
    }
    case "file.move":
      return line(str(d.toFolder) ? `Moved to ${str(d.toFolder)}.` : "Moved to another folder.");
    case "file.metadata_update":
      return line(describeChanges(d.changes) ?? "Properties edited.");
    case "file.reopen_cancelled":
      return line(
        `Reopen cancelled: nothing had been checked in.${str(d.revision) ? ` Rev ${str(d.revision)} is the released version, as before.` : ""}`
      );
    case "file.revision_corrected": {
      const from = str(d.fromRevision);
      const to = str(d.toRevision);
      return line(
        from && to
          ? `Revision corrected from Rev ${from} to Rev ${to}, before any release.`
          : "Revision corrected."
      );
    }
    case "file.restore":
      return line(
        `Version ${num(d.fromVersion) ?? "?"} restored as version ${num(d.newVersion) ?? "?"}.`
      );
    case "file.delete":
    case "part.delete":
    case "bom.delete":
    case "eco.delete":
      return line("Moved to the trash.");
    case "file.undelete":
      return line("Restored from the trash.");

    // ── Approvals, logged against the record they decide ─────────────────
    case "approval.completed": {
      if (hasTwin(row, ctx, "file.transition.approved")) return null;
      return line(`Approval complete${signedAs(d)}.`, { detail: str(d.comment) });
    }
    case "approval.approved":
      return line(`Approved${signedAs(d)}.`, { detail: str(d.comment) });
    case "approval.step.approved":
      return line(`Approved step ${num(d.step) ?? "?"}${signedAs(d)}.`, {
        detail: str(d.comment),
      });
    case "approval.rejected":
      return line("Rejected.", { detail: str(d.comment) });
    case "approval.rework_requested":
      return line("Sent back for rework.", { detail: str(d.comment) });
    case "approval.cancelled":
      return line("Approval request withdrawn.", { detail: str(d.comment) });

    // ── Share links ──────────────────────────────────────────────────────
    case "share.create":
      return line(
        d.includeWip === true
          ? "Share link created, including work in progress."
          : "Share link created."
      );
    case "share.revoke":
      return line("Share link revoked.");

    // ── Parts ────────────────────────────────────────────────────────────
    case "part.create":
      return line("Part created.");
    case "part.update": {
      const fields = Object.keys((d.changes as Record<string, unknown> | undefined) ?? {});
      return line(fields.length > 0 ? `Changed ${listOf(fields.map(fieldLabel))}.` : "Edited.");
    }
    case "part.file_link": {
      const name = str(d.fileName) ?? nameOf(ctx.names.files, d.fileId) ?? "a file";
      const role = fileRoleLabel(str(d.role));
      return line(`Linked ${name}${role ? ` as its ${role.toLowerCase()}` : ""}.`);
    }
    case "part.file_unlink":
      return line(`Unlinked ${str(d.fileName) ?? nameOf(ctx.names.files, d.fileId) ?? "a file"}.`);
    case "part.vendor_add":
      return line(`Added vendor ${str(d.vendorName) ?? ""}.`.replace(" .", "."));
    case "part.vendor_remove":
      return line(`Removed vendor ${str(d.vendorName) ?? ""}.`.replace(" .", "."));
    case "part.eco_released": {
      const { label, link } = ecoLink();
      const from = str(d.fromRevision);
      const to = str(d.toRevision);
      const was = from && to && from !== to ? ` (was Rev ${from})` : "";
      // The design fields the ECO changed with this release, old to new.
      const changed = describePartChanges(
        readPartChanges(d.changes),
        (d.previous ?? {}) as Record<string, unknown>
      );
      return line(`Released${revisionPhrase(to, "at")} by ${label}${was}.`, {
        link,
        ...(changed.length > 0 ? { detail: changed.join("; ") } : {}),
      });
    }
    case "part.eco_obsoleted": {
      const { label, link } = ecoLink();
      return line(`Made obsolete by ${label}${revisionPhrase(str(d.revision), "at")}.`, { link });
    }

    // ── ECOs ─────────────────────────────────────────────────────────────
    case "eco.create":
      return line("ECO created.", { detail: str(d.title) });
    case "eco.status_change":
      return ecoStatusChange(d);
    case "eco.implemented": {
      const obsoleted = [
        num(d.partsObsoleted) ? plural(num(d.partsObsoleted)!, "part") : null,
        num(d.filesObsoleted) ? plural(num(d.filesObsoleted)!, "file") : null,
        num(d.bomsObsoleted) ? plural(num(d.bomsObsoleted)!, "BOM") : null,
      ].filter(Boolean) as string[];
      const alsoObsolete = obsoleted.length > 0 ? ` Made ${listOf(obsoleted)} obsolete.` : "";
      const released = [
        num(d.partsReleased) ? plural(num(d.partsReleased)!, "part") : null,
        num(d.filesTransitioned) ? plural(num(d.filesTransitioned)!, "file") : null,
        num(d.bomsReleased) ? plural(num(d.bomsReleased)!, "BOM") : null,
      ].filter(Boolean) as string[];
      const releaseId = ctx.names.releases.get(row.entityId);
      return line(
        released.length > 0
          ? `Implemented. Released ${listOf(released)}.${alsoObsolete}`
          : obsoleted.length > 0
            ? `Implemented.${alsoObsolete}`
            : "Implemented. Nothing was released: everything on it already was.",
        { link: releaseId ? { href: `/releases/${releaseId}`, label: "Release" } : null }
      );
    }
    case "release.create": {
      const releaseId = str(d.releaseId);
      const parts = [
        num(d.parts) ? plural(num(d.parts)!, "part") : null,
        num(d.files) ? plural(num(d.files)!, "file") : null,
        num(d.boms) ? plural(num(d.boms)!, "BOM") : null,
      ].filter(Boolean) as string[];
      const held = parts.length > 0 ? ` It holds ${listOf(parts)}.` : "";
      return line(`${d.rebuilt ? "Release rebuilt" : "Release recorded"}.${held}`, {
        link: releaseId ? { href: `/releases/${releaseId}`, label: "Release" } : null,
      });
    }
    case "release.failed":
      return line(
        "The release record could not be built. The changes were released; the record of what shipped is missing until it is rebuilt."
      );
    case "eco.item.added": {
      const target = str(d.target) ?? "item";
      const name =
        nameOf(ctx.names.parts, d.partId) ??
        nameOf(ctx.names.files, d.fileId) ??
        nameOf(ctx.names.boms, d.bomId);
      const to = str(d.toRevision);
      return line(
        `Added ${name ? `${target === "bom" ? "BOM" : target} ${name}` : `a ${target === "bom" ? "BOM" : target}`}${to ? `, to become Rev ${to}` : ""}.`
      );
    }
    case "eco.item.removed":
      return line("Removed an item.");
    case "eco.item.changed": {
      const part = str(d.partNumber) ?? nameOf(ctx.names.parts, d.partId);
      const changed = describePartChanges(readPartChanges(d.changes));
      return line(
        changed.length > 0
          ? `Set what changes on ${part ?? "a part"}.`
          : `Cleared the changes to ${part ?? "a part"}.`,
        changed.length > 0 ? { detail: changed.join("; ") } : {}
      );
    }

    // ── BOMs ─────────────────────────────────────────────────────────────
    case "bom.create":
      return line("BOM created.");
    case "bom.import":
      return line(`Imported with ${plural(num(d.itemCount) ?? 0, "line")}.`);
    case "bom.update":
      return bomUpdate(d, ctx);
    case "bom.released_with_unreleased_lines": {
      // An ECO released this BOM while some of its lines were not released.
      const { label, link } = ecoLink();
      const lines = Array.isArray(d.lines) ? (d.lines as string[]) : [];
      return line(
        `Released by ${label} with ${plural(lines.length, "line")} not released: ${listOf(lines)}.`,
        { link }
      );
    }
    case "bom.item.add":
      return line(`Added line ${lineName(d)}.`);
    case "bom.item.update": {
      const changed = Array.isArray(d.changed) ? (d.changed as string[]).map(fieldLabel) : [];
      return line(`Edited line ${lineName(d)}${changed.length > 0 ? `: ${listOf(changed)}` : ""}.`);
    }
    case "bom.item.delete":
      return line(`Removed line ${lineName(d)}.`);
    case "bom.item.bulk_add":
      return line(`Imported ${plural(num(d.count) ?? 0, "line")}.`);
    case "bom.baseline.create":
      return line(`Baseline captured (${plural(num(d.itemCount) ?? 0, "line")}).`, {
        detail: str(d.note),
      });
    case "bom.revise": {
      const from = str(d.fromRevision);
      const to = str(d.toRevision);
      return line(from && to ? `Rev ${to} started from Rev ${from}.` : "New revision started.");
    }
    case "bom.eco_released": {
      const { label, link } = ecoLink();
      return line(`Released${revisionPhrase(str(d.revision), "at")} by ${label}.`, { link });
    }
    case "bom.eco_obsoleted": {
      const { label, link } = ecoLink();
      return line(`Made obsolete by ${label}.`, { link });
    }
    case "bom.relink":
      return line(
        `Repaired ${plural(num(d.linesRepaired) ?? 0, "line")} that pointed at an older revision.`
      );

    // ── Issues ───────────────────────────────────────────────────────────
    case "issue.report": {
      const customer = str(d.customer);
      return line(customer ? `Reported, from ${customer}.` : "Reported.");
    }
    case "issue.edit":
      return line("Edited by the person who reported it.");
    case "issue.withdraw":
      return line("Withdrawn.");
    case "issue.acknowledge": {
      const owner = str(d.ownerId);
      // Picked up by the person who will own it, or handed to someone else.
      return line(
        owner && owner !== row.userId
          ? `Picked up, and given to ${nameOf(ctx.names.people, owner) ?? "someone else"}.`
          : "Picked up."
      );
    }
    case "issue.triage": {
      const owner = str(d.ownerId);
      if (owner) {
        return line(`Owner changed to ${nameOf(ctx.names.people, owner) ?? "someone else"}.`);
      }
      const changed = Array.isArray(d.changed) ? (d.changed as string[]).map(fieldLabel) : [];
      return line(changed.length > 0 ? `Changed the ${listOf(changed)}.` : "Updated.");
    }
    case "issue.resolve":
      return line("Resolved.", { detail: str(d.resolution) });
    case "issue.wont_fix":
      return line("Closed: won't fix.", { detail: str(d.resolution) });
    case "issue.reopen":
      return line("Reopened.", { detail: str(d.reason) });
    case "issue.link":
    case "issue.unlink": {
      const verb = row.action === "issue.link" ? "Linked to" : "Unlinked from";
      if (str(d.ecoId)) {
        const { label, link } = ecoLink();
        return line(`${verb} ${label}.`, { link });
      }
      // Never named: this history is open to everyone, and the board is not.
      return line(`${verb} a project.`);
    }
    case "issue.attach":
      return line(`Attached ${str(d.fileName) ?? "a file"}.`);
    case "issue.attachment_remove":
      return line(`Removed ${str(d.fileName) ?? "an attachment"}.`);
  }

  // An action nobody has written a sentence for still reads as words.
  return line(`${auditActionLabel(row.action)}.`);
}

// ─── Pieces ────────────────────────────────────────────────────────────────

/** " as Rev B", or nothing when the letter is not known. */
function revisionPhrase(revision: string | null | undefined, word: "as" | "at" = "as"): string {
  return revision ? ` ${word} Rev ${revision}` : "";
}

function versionFact(
  ctx: HistoryContext,
  fileId: string,
  version: number | null
): FileVersionFact | undefined {
  if (version === null) return undefined;
  return ctx.versions.get(fileId)?.find((v) => v.version === version);
}

/**
 * The letter of the version that was current when the row was written: the
 * newest version checked in by then. A release row does not record it.
 */
function revisionAt(ctx: HistoryContext, row: AuditRow): string | null {
  const versions = ctx.versions.get(row.entityId) ?? [];
  const when = at(row);
  let current: FileVersionFact | undefined;
  for (const v of versions) {
    if (new Date(v.createdAt).getTime() > when) continue;
    if (!current || v.version > current.version) current = v;
  }
  return current?.revision ?? null;
}

/**
 * The letter the file moved to at a reopen: the one the next check-in after
 * it was made under. Null when nothing has been checked in since.
 */
function revisionAfter(ctx: HistoryContext, row: AuditRow): string | null {
  const versions = ctx.versions.get(row.entityId) ?? [];
  const when = at(row);
  let next: FileVersionFact | undefined;
  for (const v of versions) {
    if (new Date(v.createdAt).getTime() <= when) continue;
    if (!next || v.version < next.version) next = v;
  }
  return next?.revision ?? null;
}

/** "Requested by A, approved by B." from the request row before this one. */
function requestedAndApproved(row: AuditRow, ctx: HistoryContext): string | null {
  const approver = row.userId ? ctx.names.people.get(row.userId) : null;
  let request: AuditRow | undefined;
  for (const other of ctx.rows) {
    if (other.entityId !== row.entityId || !other.action.endsWith(".approval.requested")) continue;
    if (at(other) > at(row)) continue;
    if (!request || at(other) > at(request)) request = other;
  }
  const requester = request?.userId ? ctx.names.people.get(request.userId) : null;
  if (requester && approver) return `Requested by ${requester}, approved by ${approver}.`;
  if (approver) return `Approved by ${approver}.`;
  if (requester) return `Requested by ${requester}.`;
  return null;
}

/** Is there a row of `action` for the same record written at the same moment? */
function hasTwin(row: AuditRow, ctx: HistoryContext, action: string): boolean {
  return ctx.rows.some(
    (other) =>
      other.action === action &&
      other.entityId === row.entityId &&
      Math.abs(at(other) - at(row)) <= SAME_MOMENT_MS
  );
}

function signedAs(d: Record<string, unknown>): string {
  const label = str(d.signatureLabel);
  return label ? `, signed as “${label}”` : "";
}

/** "Approve & Release" from "Approve & Release: drawing.pdf". */
function transitionName(title: string | null): string | null {
  if (!title) return null;
  const cut = title.indexOf(": ");
  return cut > 0 ? title.slice(0, cut) : null;
}

/** An initial upload's comment is boilerplate; a person's comment is worth quoting. */
function usefulComment(comment: string | null | undefined): string | null {
  const text = str(comment);
  return text && text !== "Initial upload" ? text : null;
}

function nameOf(names: Map<string, string>, id: unknown): string | null {
  return typeof id === "string" ? (names.get(id) ?? null) : null;
}

function listOf(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** `unitCost` → "unit cost". */
function fieldLabel(field: string): string {
  return field
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase();
}

function lineName(d: Record<string, unknown>): string {
  return [str(d.itemNumber), str(d.itemName)].filter(Boolean).join(" ") || "(unnamed)";
}

function ecoStatusChange(d: Record<string, unknown>): HistoryLine {
  const from = str(d.from);
  const to = str(d.to) ?? "";
  const reason = str(d.reason);
  const revisions = Array.isArray(d.revisionsSet)
    ? (d.revisionsSet as { partNumber?: string; toRevision?: string }[])
        .filter((r) => r.partNumber && r.toRevision)
        .map((r) => `${r.partNumber} to Rev ${r.toRevision}`)
    : [];
  const sets = revisions.length > 0 ? ` It will set ${listOf(revisions)}.` : "";
  switch (to) {
    case "SUBMITTED":
      return line(
        `${d.workflowTriggered === true ? "Submitted and sent for approval." : "Submitted for review."}${sets}`
      );
    case "IN_REVIEW":
      return line(
        d.workflowTriggered === true ? "Review started and sent for approval." : "Review started."
      );
    case "APPROVED":
      return line("Approved.", { detail: str(d.comment) });
    case "REJECTED":
      return line("Rejected.", { detail: str(d.comment) });
    case "CLOSED":
      return line("Closed.");
    case "DRAFT":
      if (reason === "approval_request_recalled") {
        return line("Approval request recalled. Back to Draft.");
      }
      if (reason === "rework_requested") return line("Sent back for rework. Back to Draft.");
      return line("Returned to Draft.");
  }
  const label = (s: string | null) => (s ? (ECO_STATUS_LABELS[s] ?? plainWords(s)) : null);
  return line(from ? `Moved from ${label(from)} to ${label(to)}.` : `Moved to ${label(to)}.`);
}

function bomUpdate(d: Record<string, unknown>, ctx: HistoryContext): HistoryLine {
  const parts: string[] = [];
  // Stored as "DRAFT → IN_REVIEW".
  const status = str(d.status);
  if (status) {
    const [from, to] = status.split("→").map((s) => s.trim());
    const label = (s: string) => BOM_STATUS_LABELS[s] ?? plainWords(s);
    parts.push(to ? `Moved from ${label(from)} to ${label(to)}` : `Status: ${status}`);
  }
  if (str(d.name)) parts.push(`Renamed to “${str(d.name)}”`);
  if (str(d.revision)) parts.push(`Revision set to ${str(d.revision)}`);
  if ("partId" in d) {
    // By number, never by id: an id here read as a fault.
    const partNumber = typeof d.partId === "string" ? ctx.names.parts.get(d.partId) : null;
    parts.push(
      d.partId
        ? `Linked to ${partNumber ? `part ${partNumber}` : "a part"}`
        : "Unlinked from its part"
    );
  }
  if (str(d.parentsMoved)) parts.push(`Parent assemblies moved to it: ${str(d.parentsMoved)}`);
  // Released knowing some lines were not (owner decision D6): the record says so.
  const unreleased = Array.isArray(d.releasedWithUnreleasedLines)
    ? (d.releasedWithUnreleasedLines as string[])
    : [];
  if (unreleased.length > 0) {
    parts.push(
      `Released with ${plural(unreleased.length, "line")} not released: ${listOf(unreleased)}`
    );
  }
  return line(parts.length > 0 ? `${parts.join(". ")}.` : "Edited.");
}
