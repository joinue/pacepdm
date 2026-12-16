import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * POST /api/vendors/import, and GET /api/vendors returning every vendor (it
 * stopped at 200). One in-memory vendors table answers both, scoped to the
 * caller's tenant the way the real client is.
 */

const store = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const vendors: Row[] = [];

  function query(rows: () => Row[]) {
    let filtered = rows();
    const chain: Record<string, (...a: unknown[]) => unknown> = {};
    chain.select = () => chain;
    chain.eq = (col, val) => {
      filtered = filtered.filter((r) => r[col as string] === val);
      return chain;
    };
    chain.ilike = (col, pattern) => {
      const needle = String(pattern).replace(/%/g, "").toLowerCase();
      filtered = filtered.filter((r) =>
        String(r[col as string])
          .toLowerCase()
          .includes(needle)
      );
      return chain;
    };
    chain.order = () => chain;
    chain.in = () => chain;
    chain.range = async (from, to) => ({
      data: [...filtered]
        .sort((a, b) => String(a.name).localeCompare(String(b.name)))
        .slice(from as number, (to as number) + 1),
      error: null,
    });
    return chain;
  }

  return {
    vendors,
    client: {
      from(table: string) {
        if (table === "vendors") {
          return {
            select: () => query(() => vendors).select(),
            insert: async (row: Row) => {
              vendors.push({ ...row });
              return { error: null };
            },
            update: (values: Row) => ({
              eq: () => ({
                eq: async (_c: string, id: string) => {
                  Object.assign(
                    vendors.find((v) => v.id === id)!,
                    values
                  );
                  return { error: null };
                },
              }),
            }),
          };
        }
        // part_vendors (withCounts): nothing linked.
        return query(() => []);
      },
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
    },
  };
});

const mockUser = vi.hoisted(() => ({
  current: {
    id: "tu-1",
    tenantId: "tenant-1",
    fullName: "Pat",
    roleId: "r",
    role: { id: "r", name: "Engineer", permissions: ["file.edit"] as string[] },
  },
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => store.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(mockUser.current) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/log", () => ({ log: { error: vi.fn(), warn: vi.fn() } }));

import { POST } from "./route";
import { GET } from "../route";
import { logAudit } from "@/lib/audit";

function upload(csv: string) {
  const form = new FormData();
  form.set("file", new File([csv], "vendors.csv", { type: "text/csv" }));
  return POST(
    new NextRequest("http://localhost/api/vendors/import", { method: "POST", body: form }),
    {
      params: Promise.resolve({}),
    }
  );
}

beforeEach(() => {
  store.vendors.length = 0;
  mockUser.current.role.permissions = ["file.edit"];
  vi.mocked(logAudit).mockClear();
});

describe("POST /api/vendors/import", () => {
  it("imports into the caller's tenant and records it in the audit log", async () => {
    // A UTF-8 byte-order mark, as Excel and Python's utf-8-sig write it.
    const res = await upload("﻿name,website,notes\nUline,https://uline.com,Type: Supplier.\n");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ created: 1, failed: 0 });
    expect(store.vendors[0]).toMatchObject({ name: "Uline", tenantId: "tenant-1" });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "vendor.import",
        details: expect.objectContaining({ created: 1, createdNames: ["Uline"] }),
      })
    );
  });

  it("refuses a caller who cannot create vendors", async () => {
    mockUser.current.role.permissions = ["file.view"];
    const res = await upload("name\nUline\n");
    expect(res.status).toBe(403);
    expect(store.vendors).toHaveLength(0);
  });

  it("says what is wrong with a file it cannot use", async () => {
    const noName = await upload("vendor\nUline\n");
    expect(noName.status).toBe(400);
    expect((await noName.json()).error).toMatch(/"name" column/);

    const empty = await upload("name\n");
    expect(empty.status).toBe(400);
  });
});

describe("GET /api/vendors", () => {
  it("returns every vendor, not the first 200", async () => {
    for (let i = 0; i < 250; i++) {
      store.vendors.push({
        id: `v${i}`,
        tenantId: "tenant-1",
        name: `Vendor ${String(i).padStart(3, "0")}`,
      });
    }
    store.vendors.push({ id: "other", tenantId: "tenant-2", name: "Someone else's" });
    const res = await GET(new NextRequest("http://localhost/api/vendors"), {
      params: Promise.resolve({}),
    });
    const body = (await res.json()) as { name: string }[];
    expect(body).toHaveLength(250);
    expect(body.at(-1)!.name).toBe("Vendor 249");
  });
});
