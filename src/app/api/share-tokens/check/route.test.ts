import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * The pre-send check as the dialog asks for it. What it reads is tested in
 * lib/share-check-server.test.ts; here, who may ask and what is passed on.
 */

const state: { user: unknown } = { user: null };
const loadShareFindings = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ getServiceClient: () => ({}) }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/share-check-server", () => ({ loadShareFindings }));

import { GET } from "./route";
import { notFound } from "@/lib/api-route";

const T = "tenant-1";
const sharer = { id: "u-1", tenantId: T, role: { permissions: ["share.create", "file.view"] } };
const viewer = { id: "u-2", tenantId: T, role: { permissions: ["file.view"] } };

const check = (query: string) =>
  GET(new NextRequest(`http://localhost/api/share-tokens/check?${query}`));

beforeEach(() => {
  vi.clearAllMocks();
  state.user = sharer;
  loadShareFindings.mockResolvedValue([]);
});

describe("GET /api/share-tokens/check", () => {
  it("returns the findings for the link as it would be made", async () => {
    const finding = { key: "obsolete", code: "obsolete", level: "confirm", message: "Obsolete." };
    loadShareFindings.mockResolvedValue([finding]);
    const res = await check("resourceType=part&resourceId=p-1&includeWip=true");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ findings: [finding] });
    expect(loadShareFindings).toHaveBeenCalledWith(expect.anything(), sharer, {
      resourceType: "part",
      resourceId: "p-1",
      includeWip: true,
    });
  });

  it('reads "false" as released-only', async () => {
    await check("resourceType=file&resourceId=f-1&includeWip=false");
    expect(loadShareFindings.mock.calls[0][2]).toMatchObject({ includeWip: false });
  });

  it("403s a caller without share.create", async () => {
    state.user = viewer;
    const res = await check("resourceType=file&resourceId=f-1");
    expect(res.status).toBe(403);
    expect(loadShareFindings).not.toHaveBeenCalled();
  });

  /** A record in a folder the caller cannot open reads as one that is not there. */
  it("404s a record the caller cannot see", async () => {
    loadShareFindings.mockRejectedValue(notFound("File not found"));
    const res = await check("resourceType=file&resourceId=f-1");
    expect(res.status).toBe(404);
  });
});
