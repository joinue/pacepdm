import { describe, it, expect } from "vitest";
import { createFakeSupabase } from "@/lib/__mocks__/fake-supabase";
import type { ScopedDb } from "./tenant-db";
import {
  shareLinkCreatorsToTell,
  shareLinkObsoleteMessage,
  shareLinkReleasedMessage,
} from "./share-link-notices";

/**
 * Who hears that something they sent a supplier has moved on. The link itself
 * is live; the copy the supplier saved last week is not.
 */

const NOW = Date.parse("2026-12-18T00:00:00.000Z");

const link = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  tenantId: "t1",
  resourceType: "part",
  resourceId: "p1",
  createdById: "u-ana",
  expiresAt: null,
  revokedAt: null,
  accessCount: 0,
  ...over,
});

const setup = (tables: Record<string, Record<string, unknown>[]>) =>
  createFakeSupabase({
    share_tokens: [],
    part_files: [],
    parts: [],
    boms: [],
    share_packages: [],
    share_package_items: [],
    ...tables,
  }).client as unknown as ScopedDb;

const part = { id: "p1", partNumber: "RVW-1001", toRevision: "C" };
const none = { parts: [], files: [], boms: [] };

describe("shareLinkCreatorsToTell", () => {
  it("tells the person who shared a part, counting their links and the ones opened", async () => {
    const db = setup({
      share_tokens: [
        link("l1", { accessCount: 3 }),
        link("l2"),
        link("l3", { createdById: "u-bo" }),
      ],
    });
    const notices = await shareLinkCreatorsToTell(db, { ...none, parts: [part] }, NOW);
    expect(notices).toEqual([
      {
        creatorId: "u-ana",
        what: ["RVW-1001 at Rev C"],
        links: 2,
        opened: 1,
      },
      {
        creatorId: "u-bo",
        what: ["RVW-1001 at Rev C"],
        links: 1,
        opened: 0,
      },
    ]);
  });

  it("leaves out links that no longer open for anyone", async () => {
    const db = setup({
      share_tokens: [
        link("revoked", { revokedAt: "2026-12-01T00:00:00.000Z" }),
        link("expired", { expiresAt: "2026-12-10T00:00:00.000Z" }),
        link("nobody", { createdById: null }),
      ],
    });
    expect(await shareLinkCreatorsToTell(db, { ...none, parts: [part] }, NOW)).toEqual([]);
  });

  /** The file may be in a folder the link's creator cannot open: name the part. */
  it("reaches a part's links through a released file, and names the part", async () => {
    const db = setup({
      share_tokens: [link("l1", { resourceId: "p2" })],
      part_files: [{ id: "pf1", partId: "p2", fileId: "f1" }],
      parts: [{ id: "p2", tenantId: "t1", partNumber: "RVW-2000", deletedAt: null }],
    });
    const [notice] = await shareLinkCreatorsToTell(
      db,
      { ...none, files: [{ id: "f1", name: "secret-drawing.pdf" }] },
      NOW
    );
    expect(notice.what).toEqual(["a document of RVW-2000"]);
  });

  it("names a file to the person who shared that file", async () => {
    const db = setup({
      share_tokens: [link("l1", { resourceType: "file", resourceId: "f1" })],
    });
    const [notice] = await shareLinkCreatorsToTell(
      db,
      { ...none, files: [{ id: "f1", name: "bracket.pdf" }] },
      NOW
    );
    expect(notice).toMatchObject({ what: ["bracket.pdf"] });
  });

  /** A BOM link follows the BOM: one made for Rev A carries Rev C's release. */
  it("reaches a link made for an earlier revision of a released BOM", async () => {
    const db = setup({
      share_tokens: [link("l1", { resourceType: "bom", resourceId: "b-a" })],
      boms: [
        { id: "b-a", tenantId: "t1", previousRevisionId: null },
        { id: "b-b", tenantId: "t1", previousRevisionId: "b-a" },
        { id: "b-c", tenantId: "t1", previousRevisionId: "b-b" },
      ],
    });
    const [notice] = await shareLinkCreatorsToTell(
      db,
      { ...none, boms: [{ id: "b-c", name: "Frame" }] },
      NOW
    );
    expect(notice).toMatchObject({ what: ["Frame"], links: 1 });
  });

  /** A package carries the part: its links are told too. */
  it("reaches a link to a package that carries what changed", async () => {
    const db = setup({
      share_tokens: [link("l1", { resourceType: "package", resourceId: "pk", accessCount: 1 })],
      share_packages: [{ id: "pk", tenantId: "t1", deletedAt: null }],
      share_package_items: [
        { id: "i1", tenantId: "t1", packageId: "pk", itemType: "part", itemId: "p1" },
      ],
    });
    const [notice] = await shareLinkCreatorsToTell(db, { ...none, parts: [part] }, NOW);
    expect(notice).toMatchObject({ what: ["RVW-1001 at Rev C"], links: 1, opened: 1 });
  });

  it("does not reach a link to a deleted package", async () => {
    const db = setup({
      share_tokens: [link("l1", { resourceType: "package", resourceId: "pk" })],
      share_packages: [{ id: "pk", tenantId: "t1", deletedAt: "2026-12-01T00:00:00Z" }],
      share_package_items: [
        { id: "i1", tenantId: "t1", packageId: "pk", itemType: "part", itemId: "p1" },
      ],
    });
    expect(await shareLinkCreatorsToTell(db, { ...none, parts: [part] }, NOW)).toEqual([]);
  });

  it("names each thing once, however many links carry it", async () => {
    const db = setup({ share_tokens: [link("l1"), link("l2"), link("l3")] });
    const [notice] = await shareLinkCreatorsToTell(db, { ...none, parts: [part] }, NOW);
    expect(notice).toMatchObject({ what: ["RVW-1001 at Rev C"], links: 3 });
  });

  it("reads nothing when nothing changed", async () => {
    expect(await shareLinkCreatorsToTell(setup({ share_tokens: [link("l1")] }), none, NOW)).toEqual(
      []
    );
  });
});

describe("the messages", () => {
  const notice = { creatorId: "u", what: ["RVW-1001 at Rev C"], links: 1, opened: 0 };

  it("says a link nobody has opened is safe", () => {
    expect(shareLinkReleasedMessage(notice, "ECO-0011")).toBe(
      "ECO-0011 released RVW-1001 at Rev C. A share link you made now shows the new version. Nobody has opened it yet."
    );
  });

  it("says who may be working from the old one", () => {
    expect(shareLinkReleasedMessage({ ...notice, opened: 1 }, "ECO-0011")).toMatch(
      /It had already been opened, so whoever has it may be working from the old one\.$/
    );
    expect(shareLinkReleasedMessage({ ...notice, links: 3, opened: 2 }, "ECO-0011")).toBe(
      "ECO-0011 released RVW-1001 at Rev C. 3 share links you made now show the new version. 2 had already been opened, so whoever has them may be working from the old one."
    );
  });

  it("says an obsolete record should no longer be worked from", () => {
    expect(shareLinkObsoleteMessage({ ...notice, what: ["RVW-1001"], opened: 1 }, "ECO-0011")).toBe(
      "ECO-0011 made RVW-1001 obsolete. A share link you made carries it, and it has been opened. Whoever has a copy should stop working from it."
    );
    expect(
      shareLinkObsoleteMessage(
        { ...notice, what: ["RVW-1001", "RVW-1002"], links: 3, opened: 0 },
        "ECO-0011"
      )
    ).toBe(
      "ECO-0011 made RVW-1001 and RVW-1002 obsolete. 3 share links you made carry them. Nobody has opened them yet."
    );
  });
});
