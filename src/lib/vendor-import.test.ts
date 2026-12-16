import { describe, it, expect } from "vitest";
import type { ScopedDb } from "@/lib/tenant-db";
import { parseCsvRecords } from "@/lib/csv";
import { importVendors } from "./vendor-import";

type Vendor = Record<string, string | null>;

/** The vendors table in memory, answering the calls importVendors makes. */
function fakeDb(initial: Vendor[] = [], failInsertFor?: string) {
  const table: Vendor[] = initial.map((v) => ({ ...v }));
  const db = {
    tenantId: "t-1",
    from(name: string) {
      if (name !== "vendors") throw new Error(`unexpected table ${name}`);
      return {
        select: () => ({
          order: () => ({
            range: async (from: number, to: number) => ({
              data: table.slice(from, to + 1),
              error: null,
            }),
          }),
        }),
        insert: async (row: Vendor) => {
          if (row.name === failInsertFor) return { error: { message: "boom" } };
          table.push({ ...row });
          return { error: null };
        },
        update: (values: Vendor) => ({
          eq: async (_col: string, id: string) => {
            Object.assign(
              table.find((v) => v.id === id)!,
              values
            );
            return { error: null };
          },
        }),
      };
    },
  };
  return { db: db as unknown as ScopedDb, table };
}

const csv = (text: string) => parseCsvRecords(text);

describe("importVendors", () => {
  it("creates new vendors with every field the file has", async () => {
    const { db, table } = fakeDb();
    const { headers, rows } = csv(
      "name,website,contactName,contactEmail,contactPhone,notes\n" +
        "Cratex Manufacturing,https://cratex.com,Ann Lee,ann@cratex.com,555-0100,Type: Supplier.\n"
    );
    const r = await importVendors(db, headers, rows);
    expect(r.created).toBe(1);
    expect(table[0]).toMatchObject({
      name: "Cratex Manufacturing",
      website: "https://cratex.com",
      contactName: "Ann Lee",
      contactEmail: "ann@cratex.com",
      contactPhone: "555-0100",
      notes: "Type: Supplier.",
    });
  });

  it("matches an existing vendor ignoring case and spacing, and only fills what is empty", async () => {
    const { db, table } = fakeDb([
      {
        id: "v1",
        name: "Trojan",
        website: null,
        contactName: "Kept As Typed",
        contactEmail: null,
        contactPhone: null,
        notes: null,
      },
    ]);
    const { headers, rows } = csv(
      "name,website,contactName\n  TROJAN ,https://trojan.example,Someone Else\n"
    );
    const r = await importVendors(db, headers, rows);
    expect(r.filled).toBe(1);
    expect(r.rows[0].detail).toBe("website");
    expect(table).toHaveLength(1);
    expect(table[0]).toMatchObject({
      name: "Trojan",
      website: "https://trojan.example",
      contactName: "Kept As Typed",
    });
  });

  it("changes nothing when the same file is imported twice", async () => {
    const { db, table } = fakeDb();
    const { headers, rows } = csv("name,website\nUline,https://uline.com\nRemet,\n");
    await importVendors(db, headers, rows);
    const again = await importVendors(db, headers, rows);
    expect(again).toMatchObject({ created: 0, filled: 0, unchanged: 2 });
    expect(table).toHaveLength(2);
  });

  it("skips a blank name and a second row for the same vendor, saying which", async () => {
    const { db } = fakeDb();
    const { headers, rows } = csv("name\nUline\n,\nULINE\n");
    const r = await importVendors(db, headers, rows);
    expect(r.created).toBe(1);
    expect(r.rows.filter((x) => x.outcome === "skipped").map((x) => [x.row, x.detail])).toEqual([
      [3, "No name"],
      [4, "Same vendor as row 2"],
    ]);
  });

  it("reports a row that failed and carries on with the rest", async () => {
    const { db, table } = fakeDb([], "Broken Co");
    const { headers, rows } = csv("name\nBroken Co\nWorking Co\n");
    const r = await importVendors(db, headers, rows);
    expect(r.failed).toBe(1);
    expect(r.rows[0]).toMatchObject({ outcome: "failed", detail: "boom" });
    expect(table.map((v) => v.name)).toEqual(["Working Co"]);
  });

  it("names columns it ignores, and refuses a file with no name column", async () => {
    const { db } = fakeDb();
    const ok = csv("name,fax\nUline,555\n");
    expect((await importVendors(db, ok.headers, ok.rows)).ignoredColumns).toEqual(["fax"]);
    const bad = csv("vendor\nUline\n");
    await expect(importVendors(db, bad.headers, bad.rows)).rejects.toThrow(/"name" column/);
  });
});
