import { listSome } from "@/lib/eco-release-notices";
import { selectAllIn } from "@/lib/paged-query";
import { shareLinkStatus } from "@/lib/share-link-status";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * Who is told when something they shared outside the company is released at
 * a new revision, or made obsolete.
 *
 * A share link is live: a supplier who opens it after the release sees the
 * new revision (docs/decisions/supplier-access.md). The one who downloaded
 * the drawing last week and has not looked since is working from the old
 * one, and nothing told the person who sent it. This does: one notice per
 * person, naming what changed, how many of their links carry it, and how
 * many of those had already been opened.
 *
 * Only links that still work count. A link is "opened" when it has ever been
 * resolved; at the moment of a release every earlier open was of the old
 * revision.
 */

export interface ChangedRecords {
  /** `toRevision` is left out for a part made obsolete: it has none. */
  parts: { id: string; partNumber: string; toRevision?: string }[];
  files: { id: string; name: string }[];
  boms: { id: string; name: string }[];
}

export interface ShareLinkNotice {
  /** The person who made the links. */
  creatorId: string;
  /** What changed among the things they shared, as it is named to them. */
  what: string[];
  /** How many of their active links carry it, and how many had been opened. */
  links: number;
  opened: number;
}

/**
 * Where the notice opens: the sender's links that need a look, this one among
 * them. Not the record: what to do next is on the link (send it again, revoke
 * it), and the Shared page lists every link it reaches.
 */
export const SHARED_ATTENTION_HREF = "/shared?view=attention";

interface LinkRow {
  id: string;
  resourceType: string;
  resourceId: string;
  createdById: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  accessCount: number;
}

/** How far back a BOM's revisions are followed. A link is made for one of them. */
const MAX_BOM_REVISIONS = 50;

/**
 * Each changed BOM with every earlier revision of it: a BOM link follows the
 * BOM (lib/shared-bom.ts), so one made for Rev A carries Rev C's release.
 */
async function withEarlierRevisions(
  db: ScopedDb,
  boms: { id: string; name: string }[]
): Promise<Map<string, string>> {
  const nameById = new Map<string, string>();
  const previousOf = async (id: string): Promise<string | null> => {
    const { data } = await db
      .from("boms")
      .select("id, previousRevisionId")
      .eq("id", id)
      .maybeSingle();
    return (data as { previousRevisionId: string | null } | null)?.previousRevisionId ?? null;
  };
  for (const bom of boms) {
    let id: string | null = bom.id;
    for (let i = 0; id && !nameById.has(id) && i < MAX_BOM_REVISIONS; i++) {
      nameById.set(id, bom.name);
      id = await previousOf(id);
    }
  }
  return nameById;
}

/**
 * For each person with an active share link that carries one of these
 * records: what changed, and how many of their links it reaches.
 *
 * A part link carries the part's documents, so a released file reaches the
 * links of every part it is a document of. It is named by the part there,
 * never by the file: the link's creator may not be able to open the folder
 * the file is in, and a part number is the whole workspace's to see.
 */
export async function shareLinkCreatorsToTell(
  db: ScopedDb,
  changed: ChangedRecords,
  nowMs: number = Date.now()
): Promise<ShareLinkNotice[]> {
  const partName = new Map(
    changed.parts.map((p) => [
      p.id,
      p.toRevision ? `${p.partNumber} at Rev ${p.toRevision}` : p.partNumber,
    ])
  );
  const fileName = new Map(changed.files.map((f) => [f.id, f.name]));
  const bomName = await withEarlierRevisions(db, changed.boms);

  // The parts these files are documents of, when the part itself did not change.
  const links = await selectAllIn<{ partId: string; fileId: string }>(
    [...fileName.keys()],
    (chunk, from, to) =>
      // lint-conventions-allow: child-table-direct-query — `part_files` has no
      // tenantId; the parts these rows name are read through the scoped
      // client just below, which drops any outside the tenant.
      db
        .from("part_files")
        .select("id, partId, fileId")
        .in("fileId", chunk)
        .order("id")
        .range(from, to)
  );
  const viaFile = [...new Set(links.map((l) => l.partId))].filter((id) => !partName.has(id));
  const carriers = await selectAllIn<{ id: string; partNumber: string }>(
    viaFile,
    (chunk, from, to) =>
      db
        .from("parts")
        .select("id, partNumber")
        .in("id", chunk)
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
  );
  for (const part of carriers) partName.set(part.id, `a document of ${part.partNumber}`);

  const named: Record<string, Map<string, string>> = {
    part: partName,
    file: fileName,
    bom: bomName,
  };

  const byCreator = new Map<string, ShareLinkNotice & { seen: Set<string> }>();
  const count = (row: LinkRow, what: string[]) => {
    if (!row.createdById || shareLinkStatus(row, nowMs) !== "active") return;
    const entry = byCreator.get(row.createdById) ?? {
      creatorId: row.createdById,
      what: [],
      links: 0,
      opened: 0,
      seen: new Set<string>(),
    };
    entry.links += 1;
    if (row.accessCount > 0) entry.opened += 1;
    for (const name of what) {
      if (entry.seen.has(name)) continue;
      entry.seen.add(name);
      entry.what.push(name);
    }
    byCreator.set(row.createdById, entry);
  };

  // A package carries what changed when one of its items is the record
  // itself, or (for a file) a part the file is a document of.
  const packagesCarrying = new Map<string, string[]>();
  for (const [resourceType, names] of Object.entries(named)) {
    const rows = await selectAllIn<LinkRow>([...names.keys()], (chunk, from, to) =>
      db
        .from("share_tokens")
        .select("id, resourceType, resourceId, createdById, expiresAt, revokedAt, accessCount")
        .eq("resourceType", resourceType)
        .in("resourceId", chunk)
        .is("revokedAt", null)
        .order("id")
        .range(from, to)
    );
    for (const row of rows) count(row, [names.get(row.resourceId)!]);

    const items = await selectAllIn<{ packageId: string; itemId: string }>(
      [...names.keys()],
      (chunk, from, to) =>
        db
          .from("share_package_items")
          .select("id, packageId, itemId")
          .eq("itemType", resourceType)
          .in("itemId", chunk)
          .order("id")
          .range(from, to)
    );
    for (const item of items) {
      const list = packagesCarrying.get(item.packageId) ?? [];
      list.push(names.get(item.itemId)!);
      packagesCarrying.set(item.packageId, list);
    }
  }
  if (packagesCarrying.size > 0) {
    const live = await selectAllIn<{ id: string }>(
      [...packagesCarrying.keys()],
      (chunk, from, to) =>
        db
          .from("share_packages")
          .select("id")
          .in("id", chunk)
          .is("deletedAt", null)
          .order("id")
          .range(from, to)
    );
    const rows = await selectAllIn<LinkRow>(
      live.map((p) => p.id),
      (chunk, from, to) =>
        db
          .from("share_tokens")
          .select("id, resourceType, resourceId, createdById, expiresAt, revokedAt, accessCount")
          .eq("resourceType", "package")
          .in("resourceId", chunk)
          .is("revokedAt", null)
          .order("id")
          .range(from, to)
    );
    for (const row of rows) count(row, packagesCarrying.get(row.resourceId) ?? []);
  }

  return [...byCreator.values()].map((entry) => ({
    creatorId: entry.creatorId,
    what: entry.what,
    links: entry.links,
    opened: entry.opened,
  }));
}

/**
 * "ECO-0011 released RVW-1001 at Rev C. 2 share links you made now show the
 * new version. 1 had already been opened, so whoever has it may be working
 * from the old one."
 */
export function shareLinkReleasedMessage(notice: ShareLinkNotice, ecoNumber: string): string {
  const one = notice.links === 1;
  const links = one
    ? "A share link you made now shows the new version."
    : `${notice.links} share links you made now show the new version.`;
  const opened =
    notice.opened === 0
      ? ` Nobody has opened ${one ? "it" : "them"} yet.`
      : one
        ? " It had already been opened, so whoever has it may be working from the old one."
        : ` ${notice.opened} had already been opened, so whoever has ${notice.opened === 1 ? "it" : "them"} may be working from the old one.`;
  return `${ecoNumber} released ${listSome(notice.what)}. ${links}${opened}`;
}

/**
 * "ECO-0011 made RVW-1001 obsolete. 2 share links you made carry it, and 1
 * has been opened. Whoever has a copy should stop working from it."
 */
export function shareLinkObsoleteMessage(notice: ShareLinkNotice, ecoNumber: string): string {
  const one = notice.links === 1;
  const it = notice.what.length === 1 ? "it" : "them";
  const links = one
    ? `A share link you made carries ${it}`
    : `${notice.links} share links you made carry ${it}`;
  const opened =
    notice.opened === 0
      ? `. Nobody has opened ${one ? "it" : "them"} yet.`
      : `, and ${one ? "it" : notice.opened} ${one || notice.opened === 1 ? "has" : "have"} been opened. Whoever has a copy should stop working from it.`;
  return `${ecoNumber} made ${listSome(notice.what)} obsolete. ${links}${opened}`;
}
