/**
 * What the person about to send a share link is told first.
 *
 * A link already shows released work only, and follows later revisions
 * (docs/decisions/supplier-access.md). That keeps the page honest. It does
 * not tell the sender that the part is on a change order approved yesterday,
 * that the PDF going out was exported from the last revision of the drawing,
 * or that the link will open on nothing at all. Those are the ways a supplier
 * quotes, or builds, from the wrong thing, and the sender is the only person
 * placed to stop it.
 *
 * Two levels, and deliberately few findings: a warning shown on every link is
 * one nobody reads.
 *
 *   confirm  what is being sent is wrong, or is about to be. The sender has
 *            to say they have seen it, and the route that makes the link
 *            checks that they did.
 *   note     worth knowing. Nothing is asked.
 *
 * The rules here are pure; `share-check-server.ts` reads the facts they run
 * on. No server imports: safe in client components.
 */
import { extensionOf, neutralCopyExtensions } from "@/lib/file-preview";
import { baseName, isStale } from "@/lib/neutral-copies";
import { ecoAwaitsApproval } from "@/lib/status-flows";

export type ShareFindingLevel = "confirm" | "note";

export type ShareFindingCode =
  /** The link would open on nothing: never released, or an empty package. */
  | "nothing-to-show"
  | "obsolete"
  | "change-approved"
  | "change-in-review"
  | "change-drafted"
  | "stale-copy"
  | "no-viewable-copy";

export interface ShareFinding {
  /**
   * Names this finding for as long as its cause stands. An acknowledgement
   * lists the keys it covers, so one that appears between the dialog loading
   * and the click is not waved through by a tick made before it existed.
   */
  key: string;
  code: ShareFindingCode;
  level: ShareFindingLevel;
  /** One sentence or two, for the sender. Never shown to a recipient. */
  message: string;
}

export type ShareCheckResource = "part" | "file" | "bom" | "release";

/** A change order that has not released yet and carries what is being shared. */
export interface OpenChange {
  ecoId: string;
  ecoNumber: string;
  /** DRAFT, SUBMITTED, IN_REVIEW or APPROVED. */
  status: string;
}

/** A document the link would hand over, at the version it would hand over. */
export interface HandedDocument {
  fileId: string;
  fileName: string;
  fileType: string | null;
  /** When that version was checked in. */
  checkedInAt: string | null;
}

/** The SOLIDWORKS document a handed-over PDF or STEP was exported from. */
export interface CopySource {
  /** The handed-over copy. */
  copyFileId: string;
  sourceName: string;
  /** When the version of the source the copy should match was checked in. */
  sourceCheckedInAt: string | null;
}

export interface ShareCheckFacts {
  resourceType: ShareCheckResource;
  includeWip: boolean;
  /**
   * What a recipient would find:
   *   shown             something to look at
   *   nothing-released  a file or BOM with no released version to show
   *   empty             a part whose package has no documents in it
   *   obsolete          withdrawn
   */
  standing: "shown" | "nothing-released" | "empty" | "obsolete";
  changes: OpenChange[];
  documents: HandedDocument[];
  sources: CopySource[];
}

const SUBJECT: Record<ShareCheckResource, string> = {
  part: "this part",
  file: "this file",
  bom: "this BOM",
  release: "this release",
};

function standingFinding(facts: ShareCheckFacts): ShareFinding | null {
  const { resourceType, standing, includeWip } = facts;
  if (standing === "shown") return null;
  if (standing === "obsolete") {
    return {
      key: "obsolete",
      code: "obsolete",
      level: "confirm",
      message:
        resourceType === "part"
          ? "This part is Obsolete. The link still opens, and shows the part as Obsolete."
          : resourceType === "bom"
            ? "This BOM is Obsolete and nothing has replaced it. The link will show the recipient nothing."
            : "This file is Obsolete. The link will show the recipient nothing.",
    };
  }
  return {
    key: "nothing-to-show",
    code: "nothing-to-show",
    level: "confirm",
    message:
      resourceType === "part"
        ? includeWip
          ? "This part has no documents the link can show. The recipient would see an empty package."
          : "This part has no released documents. The recipient would see an empty package."
        : resourceType === "bom"
          ? "No revision of this BOM is released. The recipient is told it isn't available yet."
          : "This file has never been released. The recipient is told it isn't available yet.",
  };
}

function changeFinding(change: OpenChange, subject: string): ShareFinding {
  if (change.status === "APPROVED") {
    return {
      key: `change:${change.ecoId}:APPROVED`,
      code: "change-approved",
      level: "confirm",
      message: `${change.ecoNumber} is approved and waiting to be released. It changes ${subject}, so what this link shows is about to change.`,
    };
  }
  if (ecoAwaitsApproval(change.status)) {
    return {
      key: `change:${change.ecoId}:IN_REVIEW`,
      code: "change-in-review",
      level: "confirm",
      message: `${change.ecoNumber} is in review and changes ${subject}. If it is approved and released, what this link shows will change.`,
    };
  }
  return {
    key: `change:${change.ecoId}:DRAFT`,
    code: "change-drafted",
    level: "note",
    message: `${change.ecoNumber} is a draft change order that lists ${subject}.`,
  };
}

const ext = (d: { fileName: string; fileType: string | null }) =>
  (d.fileType || extensionOf(d.fileName)).toLowerCase();

/**
 * A copy is called stale only when it is older than every SOLIDWORKS document
 * it could have come from: a STEP named like both a part and an assembly is
 * not out of date because one of the two moved on.
 */
function staleFindings(facts: ShareCheckFacts): ShareFinding[] {
  const findings: ShareFinding[] = [];
  for (const doc of facts.documents) {
    const sources = facts.sources.filter((s) => s.copyFileId === doc.fileId);
    if (sources.length === 0) continue;
    if (!sources.every((s) => isStale(doc.checkedInAt, s.sourceCheckedInAt))) continue;
    const source = sources[0];
    const what = extensionOf(source.sourceName) === "slddrw" ? "drawing" : "model";
    findings.push({
      key: `stale-copy:${doc.fileId}`,
      code: "stale-copy",
      level: "confirm",
      message: `${doc.fileName} was checked in before ${source.sourceName} last changed. It may be an export of an older ${what}.`,
    });
  }
  return findings;
}

/**
 * SOLIDWORKS drawings going out with no PDF. A note, not a warning: plenty of
 * suppliers run SOLIDWORKS, and a team that sends them native files would be
 * asked to tick a box on every link.
 *
 * On a part, a drawing counts as covered by a PDF of its own name, or failing
 * that by any PDF that is not another drawing's.
 */
function unviewableFindings(facts: ShareCheckFacts): ShareFinding[] {
  const drawings = facts.documents.filter((d) => ext(d) === "slddrw");
  if (drawings.length === 0) return [];
  const wanted = new Set(neutralCopyExtensions("slddrw"));
  const copies = facts.documents.filter((d) => wanted.has(ext(d)));
  const drawingNames = new Set(drawings.map((d) => baseName(d.fileName)));
  const spare = copies.some((c) => !drawingNames.has(baseName(c.fileName)));

  const findings: ShareFinding[] = [];
  for (const drawing of drawings) {
    const own = copies.some((c) => baseName(c.fileName) === baseName(drawing.fileName));
    if (own || spare) continue;
    findings.push({
      key: `no-viewable-copy:${drawing.fileId}`,
      code: "no-viewable-copy",
      level: "note",
      message:
        facts.resourceType === "file"
          ? "This is a SOLIDWORKS drawing. A recipient without SOLIDWORKS cannot open it: share its PDF, or the part, instead."
          : `${drawing.fileName} is a SOLIDWORKS drawing and no PDF of it is going out. A recipient without SOLIDWORKS cannot open it.`,
    });
  }
  return findings;
}

/** Everything the sender should be told, warnings first. */
export function shareFindings(facts: ShareCheckFacts): ShareFinding[] {
  // A release is history: it shows what one change order released and never
  // moves, so there is nothing about it that can be out of date.
  if (facts.resourceType === "release") return [];

  const subject = SUBJECT[facts.resourceType];
  const standing = standingFinding(facts);
  const changes = [...facts.changes]
    .sort((a, b) => a.ecoNumber.localeCompare(b.ecoNumber))
    .map((c) => changeFinding(c, subject));
  const all = [
    ...(standing ? [standing] : []),
    ...changes,
    ...staleFindings(facts),
    ...unviewableFindings(facts),
  ];
  return [...all.filter((f) => f.level === "confirm"), ...all.filter((f) => f.level === "note")];
}

/** The warnings the sender has not said they have seen. */
export function unacknowledged(
  findings: readonly ShareFinding[],
  acknowledged: readonly string[]
): ShareFinding[] {
  const seen = new Set(acknowledged);
  return findings.filter((f) => f.level === "confirm" && !seen.has(f.key));
}
