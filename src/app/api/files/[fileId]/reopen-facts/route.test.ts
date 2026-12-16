import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * What the confirmation says before a released file is reopened or made
 * obsolete. The sentences are built in lib/file-reopen.ts (tested there);
 * this checks the route gates on the file and hands both back.
 */

const state: { visible: boolean; user: unknown; file: Record<string, unknown> | null } = {
  visible: true,
  user: null,
  file: null,
};
const reopen = vi.hoisted(() => ({ loadReopenFacts: vi.fn() }));

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({
    from: () => {
      const filters: Record<string, unknown> = {};
      const chain: Record<string, (...args: unknown[]) => unknown> = {};
      chain.select = () => chain;
      chain.is = () => chain;
      chain.eq = (col: unknown, val: unknown) => ((filters[col as string] = val), chain);
      chain.maybeSingle = () =>
        Promise.resolve({
          data: state.file && state.file.tenantId === filters.tenantId ? state.file : null,
          error: null,
        });
      return chain;
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () => actual.openScope()),
    canViewFolder: () => state.visible,
  };
});
vi.mock("@/lib/file-reopen", async () => {
  const actual = await vi.importActual<typeof import("@/lib/file-reopen")>("@/lib/file-reopen");
  return { ...actual, loadReopenFacts: reopen.loadReopenFacts };
});

import { GET } from "./route";

const FILE = "11111111-1111-4111-8111-111111111111";
const get = () =>
  GET(new NextRequest(`http://localhost/api/files/${FILE}/reopen-facts`), {
    params: Promise.resolve({ fileId: FILE }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  state.visible = true;
  state.user = { id: "u1", tenantId: "tenant-1", role: { permissions: ["file.view"] } };
  state.file = {
    id: FILE,
    tenantId: "tenant-1",
    folderId: "folder-1",
    name: "bracket-drawing.pdf",
    revision: "R2",
  };
  reopen.loadReopenFacts.mockResolvedValue({
    fileName: "bracket-drawing.pdf",
    releasedRevision: "R2",
    nextRevision: "R3",
    linkedParts: [{ id: "p1", partNumber: "RVW-1001" }],
    activeShareLinks: 1,
    requiresEco: false,
  });
});

describe("GET /api/files/[fileId]/reopen-facts", () => {
  it("states what a reopen and an obsolete will each do, from the facts", async () => {
    const body = await (await get()).json();
    expect(body.reopen).toBe(
      "Reopens it for revision R3, which starts at the first check-in. Rev R2 stays the released version on RVW-1001, and for suppliers (1 share link), until R3 is released. Until something is checked in, the reopen can be cancelled."
    );
    expect(body.obsolete).toMatch(/^Withdraws this file: Rev R2 is no longer one to build from/);
    expect(body).toMatchObject({ requiresEco: false, nextRevision: "R3" });
  });

  it("is a 404 for a file in a folder the caller cannot see", async () => {
    state.visible = false;
    expect((await get()).status).toBe(404);
    expect(reopen.loadReopenFacts).not.toHaveBeenCalled();
  });

  it("is a 404 for another tenant's file", async () => {
    state.file = { ...state.file!, tenantId: "tenant-OTHER" };
    expect((await get()).status).toBe(404);
  });
});
