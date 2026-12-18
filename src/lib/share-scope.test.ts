import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase } from "@/lib/__mocks__/fake-supabase";
import type { FolderAccessScope } from "@/lib/folder-access";

/**
 * Whose folder access a share link is held to (AUD-003 ACL-2): the creator's,
 * while they are an active member; otherwise nobody's, which leaves only the
 * unrestricted folders.
 */

const asked: unknown[] = [];
vi.mock("@/lib/folder-access", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/folder-access")>();
  return {
    ...real,
    // Stands in for the resolver RPC: the creator may open "theirs"; nobody
    // may open "restricted"; everything else is unrestricted.
    getFolderAccessScope: vi.fn(async (user: { id: string }) => {
      asked.push(user);
      const scope: FolderAccessScope = {
        ...real.openScope(),
        restrictedAny: true,
        allowed: new Set(user.id === "u-creator" ? ["open", "theirs"] : ["open"]),
        restricted: new Set(["theirs", "restricted"]),
      };
      return scope;
    }),
  };
});

import { shareFolderFilter } from "./share-scope";

const T = "tenant-1";
const member = (patch: Record<string, unknown> = {}) => ({
  id: "u-creator",
  tenantId: T,
  roleId: "role-eng",
  isActive: true,
  removedAt: null,
  role: { permissions: ["file.view"] },
  ...patch,
});

beforeEach(() => {
  asked.length = 0;
});

describe("shareFolderFilter", () => {
  it("holds a link to what its creator can open", async () => {
    const fake = createFakeSupabase({ tenant_users: [member()] });
    const canView = await shareFolderFilter(fake.client as never, {
      tenantId: T,
      createdById: "u-creator",
    });
    expect(canView("theirs")).toBe(true);
    expect(canView("open")).toBe(true);
    expect(canView("restricted")).toBe(false);
    expect(asked).toEqual([
      expect.objectContaining({ id: "u-creator", roleId: "role-eng", tenantId: T }),
    ]);
  });

  it.each([
    ["deactivated", { isActive: false }],
    ["removed", { isActive: false, removedAt: "2026-12-17T10:00:00Z" }],
  ])("serves only unrestricted folders once the creator is %s", async (_label, patch) => {
    const fake = createFakeSupabase({ tenant_users: [member(patch)] });
    const canView = await shareFolderFilter(fake.client as never, {
      tenantId: T,
      createdById: "u-creator",
    });
    expect(canView("theirs")).toBe(false);
    expect(canView("open")).toBe(true);
    expect(asked).toEqual([expect.objectContaining({ id: "", roleId: "" })]);
  });

  it("serves only unrestricted folders when the creator is not known", async () => {
    const fake = createFakeSupabase({ tenant_users: [] });
    for (const createdById of [null, "u-gone"]) {
      const canView = await shareFolderFilter(fake.client as never, { tenantId: T, createdById });
      expect(canView("theirs")).toBe(false);
      expect(canView("open")).toBe(true);
    }
  });

  it("does not take a creator from another tenant", async () => {
    const fake = createFakeSupabase({ tenant_users: [member({ tenantId: "tenant-2" })] });
    const canView = await shareFolderFilter(fake.client as never, {
      tenantId: T,
      createdById: "u-creator",
    });
    expect(canView("theirs")).toBe(false);
  });

  it("does not widen the link when the creator cannot be read", async () => {
    const fake = createFakeSupabase({ tenant_users: [member()] });
    vi.spyOn(fake.client, "from").mockImplementation(
      () =>
        ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: { message: "connection reset" } }),
              }),
            }),
          }),
        }) as never
    );
    const canView = await shareFolderFilter(fake.client as never, {
      tenantId: T,
      createdById: "u-creator",
    });
    expect(canView("theirs")).toBe(false);
  });
});
