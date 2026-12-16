import { describe, it, expect } from "vitest";
import { createFakeSupabase } from "@/lib/__mocks__/fake-supabase";
import {
  assemblyBomsForParts,
  currentRevisionsOf,
  repointDraftParents,
} from "./bom-revision-links";
import type { ScopedDb } from "@/lib/tenant-db";

const T = "tenant-1";
const bom = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  tenantId: T,
  name: id,
  revision: "A",
  status: "RELEASED",
  partId: null,
  previousRevisionId: null,
  supersededById: null,
  deletedAt: null,
  ...over,
});

describe("currentRevisionsOf", () => {
  it("follows a supersede chain to its end", async () => {
    const fake = createFakeSupabase({
      boms: [
        bom("a", { supersededById: "b" }),
        bom("b", { revision: "B", supersededById: "c" }),
        bom("c", { revision: "C" }),
      ],
    });
    const map = await currentRevisionsOf(fake.client as never, ["a", "b", "c"]);
    expect(map.get("a")).toMatchObject({ id: "c", revision: "C" });
    expect(map.get("b")).toMatchObject({ id: "c" });
    expect(map.has("c")).toBe(false);
  });
});

describe("assemblyBomsForParts", () => {
  it("finds the BOM that builds a part, ignoring a pending draft revision", async () => {
    const fake = createFakeSupabase({
      boms: [
        bom("frame-a", { partId: "frame" }),
        bom("frame-b", { partId: "frame", status: "DRAFT", previousRevisionId: "frame-a" }),
      ],
    });
    const map = await assemblyBomsForParts(fake.client as never, ["frame", "screw"]);
    expect(map.get("frame")).toBe("frame-a");
    expect(map.has("screw")).toBe(false);
  });

  it("leaves a part with two unrelated BOMs unlinked rather than guessing", async () => {
    const fake = createFakeSupabase({
      boms: [bom("x", { partId: "p" }), bom("y", { partId: "p" })],
    });
    expect((await assemblyBomsForParts(fake.client as never, ["p"])).size).toBe(0);
  });
});

describe("repointDraftParents", () => {
  it("moves draft parents onto the released revision and leaves released parents pinned", async () => {
    const fake = createFakeSupabase({
      boms: [
        bom("child-a", { supersededById: "child-b" }),
        bom("child-b", { revision: "B" }),
        bom("draft-parent", { status: "DRAFT" }),
        bom("released-parent", { status: "RELEASED" }),
      ],
      bom_items: [
        { id: "l1", bomId: "draft-parent", linkedBomId: "child-a" },
        { id: "l2", bomId: "released-parent", linkedBomId: "child-a" },
      ],
      eco_items: [],
      ecos: [],
    });
    const moved = await repointDraftParents(
      fake.client as unknown as ScopedDb,
      T,
      "child-a",
      "child-b"
    );
    expect(moved.map((p) => p.id)).toEqual(["draft-parent"]);
    const lines = fake.tables["bom_items"];
    expect(lines.find((l) => l.id === "l1")?.linkedBomId).toBe("child-b");
    expect(lines.find((l) => l.id === "l2")?.linkedBomId).toBe("child-a");
  });

  it("does not move a draft parent that an in-flight ECO carries", async () => {
    const fake = createFakeSupabase({
      boms: [bom("child-a"), bom("child-b"), bom("draft-parent", { status: "DRAFT" })],
      bom_items: [{ id: "l1", bomId: "draft-parent", linkedBomId: "child-a" }],
      eco_items: [{ id: "e1", bomId: "draft-parent", ecoId: "eco-1" }],
      ecos: [
        { id: "eco-1", tenantId: T, ecoNumber: "ECO-1", status: "IN_REVIEW", deletedAt: null },
      ],
    });
    const moved = await repointDraftParents(
      fake.client as unknown as ScopedDb,
      T,
      "child-a",
      "child-b"
    );
    expect(moved).toEqual([]);
    expect(fake.tables["bom_items"][0].linkedBomId).toBe("child-a");
  });
});
