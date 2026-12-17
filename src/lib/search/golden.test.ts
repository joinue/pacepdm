import { describe, expect, it } from "vitest";
import { createFakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { createScopedDb } from "@/lib/tenant-db";
import { searchIssues } from "@/lib/issue-store";
import { buildRows, groupRows, keepBestGroups, matchPages, type PaletteResults } from "./palette";
import { orderKinds } from "./rank";
import { searchProjects, searchVendors } from "./record-search";

/**
 * Golden searches: a term, what the workspace holds, and what must come
 * first. They hold the ranking rules in place as kinds are added to search,
 * so a new kind cannot quietly push the right answer down:
 *
 * 1. An exact identifier wins: ISS-0042, a part number, a whole serial number.
 * 2. Issues match on number, title, customer and named issue fields, never on
 *    what happened (long text would crowd out better matches).
 * 3. A weak match cannot lead a strong one.
 * 4. Open work leads finished work when they match equally.
 * 5. Equal groups fall back to a fixed order (lib/search/rank.ts).
 *
 * Issues go through the real query and scoring (`searchIssues`, against the
 * fake database). The other kinds are scored by the database
 * (`search_ranked`), so their rows carry the score it gives for that match:
 * 100 an exact code, 95 an exact name, 80 a code's start, 75 a name's start,
 * 60 a word's start, 40 anywhere, 15 the description (migration 075).
 */

const TENANT = "tenant-1";
const SETTINGS = { issueField1: "Serial number" };

function anIssue(id: string, number: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    tenantId: TENANT,
    number,
    title: "Fan rattles at full speed",
    body: "Reported by the line.",
    status: "OPEN",
    resolution: null,
    severity: null,
    customer: null,
    customField1: null,
    customField2: null,
    reporterId: null,
    ownerId: null,
    createdAt: `2026-12-${String(10 + (number % 10)).padStart(2, "0")}T10:00:00Z`,
    updatedAt: "2026-12-10T10:00:00Z",
    editedAt: null,
    closedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

/** The palette's rows for `term`, issues found for real, the rest as given. */
const aProject = (id: string, name: string, overrides: Record<string, unknown> = {}) => ({
  id,
  tenantId: TENANT,
  name,
  customerName: null,
  stageId: "stage-1",
  archivedAt: null,
  updatedAt: "2026-12-10T10:00:00Z",
  ...overrides,
});

const aVendor = (id: string, name: string, contactName: string | null = null) => ({
  id,
  tenantId: TENANT,
  name,
  contactName,
  website: null,
  updatedAt: "2026-12-10T10:00:00Z",
});

/**
 * The palette's rows for `term`: issues, projects and vendors found for real,
 * the database's kinds as given.
 */
async function palette(
  term: string,
  issues: ReturnType<typeof anIssue>[],
  ranked: Omit<PaletteResults, "issues" | "projects" | "vendors"> = {},
  {
    projects = [],
    vendors = [],
  }: { projects?: ReturnType<typeof aProject>[]; vendors?: ReturnType<typeof aVendor>[] } = {}
) {
  const fake = createFakeSupabase({
    issues,
    issue_links: [],
    projects,
    vendors,
    project_stages: [
      {
        id: "stage-1",
        tenantId: TENANT,
        name: "Prototype",
        exitCriteria: null,
        tone: null,
        sortOrder: 1,
        isDone: false,
        projectTypeId: null,
        archivedAt: null,
      },
    ],
  });
  const db = createScopedDb(TENANT, fake.client as never);
  const [foundIssues, foundProjects, foundVendors] = await Promise.all([
    searchIssues(db, [], SETTINGS, term, 6),
    searchProjects(db, term, 6),
    searchVendors(db, term, 6),
  ]);
  const data = {
    ...ranked,
    issues: foundIssues,
    projects: foundProjects,
    vendors: foundVendors,
  } as PaletteResults;
  return { rows: buildRows(data, term), data };
}

const part = (id: string, partNumber: string, name: string, searchScore: number) => ({
  id,
  partNumber,
  name,
  category: "MANUFACTURED",
  lifecycleState: "WIP",
  searchScore,
});

describe("golden searches", () => {
  it("ISS-0042 is that issue, first", async () => {
    const { rows } = await palette(
      "ISS-0042",
      [anIssue("i-42", 42), anIssue("i-420", 420), anIssue("i-7", 7, { title: "ISS-0042 again" })],
      { parts: [part("p-1", "PN-0042", "Spacer", 60)] }
    );
    expect(rows[0].key).toBe("issue:i-42");
  });

  it("a whole serial number puts its issue first, named by the field it matched", async () => {
    const { rows } = await palette(
      "SN-0042",
      [
        anIssue("i-serial", 9, { customField1: "SN-0042" }),
        anIssue("i-other", 8, { customField1: "SN-0042-B" }),
      ],
      {
        files: [
          {
            id: "f-1",
            name: "SN-0042 inspection.pdf",
            partNumber: null,
            category: "DOCUMENT",
            lifecycleState: "WIP",
            folderId: "fo-1",
            searchScore: 75,
          },
        ],
        parts: [part("p-1", "PN-7", "Fan", 15)],
      }
    );
    expect(rows[0].key).toBe("issue:i-serial");
    expect(rows[0].subtitle).toBe("ISS-0009 · Serial number: SN-0042");
    expect(rows[1].key).toBe("issue:i-other");
  });

  it("an exact part number beats an issue that mentions it", async () => {
    const { rows } = await palette("PN-100", [anIssue("i-1", 1, { title: "PN-100 cracks" })], {
      parts: [part("p-100", "PN-100", "Bracket", 100)],
    });
    expect(rows[0].key).toBe("part:p-100");
  });

  it("a bare number is ambiguous: a part number starting with it leads the issue", async () => {
    const { rows } = await palette("42", [anIssue("i-42", 42)], {
      parts: [part("p-42", "42-100", "Hinge", 80)],
    });
    expect(rows.map((row) => row.key)).toEqual(["part:p-42", "issue:i-42"]);
  });

  it("an open issue leads a closed one that matches as well", async () => {
    const { rows } = await palette("door seal", [
      // The closed one is newer, so only the rule can put the open one first.
      anIssue("i-closed", 2, { title: "Door seal leaks", status: "RESOLVED" }),
      anIssue("i-open", 1, { title: "Door seal leaks" }),
    ]);
    expect(rows.map((row) => row.key)).toEqual(["issue:i-open", "issue:i-closed"]);
  });

  it("a closed issue that matches better still leads", async () => {
    const { rows } = await palette("bracket", [
      anIssue("i-open", 1, { title: "Brackets loose on the frame" }),
      anIssue("i-closed", 2, { title: "Bracket", status: "WONT_FIX" }),
    ]);
    expect(rows[0].key).toBe("issue:i-closed");
  });

  it("a customer alone is a weak match: a part named for it leads", async () => {
    const { rows } = await palette("acme", [anIssue("i-1", 1, { customer: "Acme" })], {
      parts: [part("p-1", "PN-1", "Acme bracket", 75)],
    });
    expect(groupRows(rows).map((group) => group.section)).toEqual(["Parts", "Issues"]);
  });

  it("does not match what happened, or a field with no name", async () => {
    const { rows } = await palette("torque", [
      anIssue("i-body", 1, { body: "The torque is wrong." }),
      anIssue("i-unnamed", 2, { customField2: "torque" }),
    ]);
    expect(rows).toEqual([]);
  });

  it("finds words apart, every one of them", async () => {
    const { rows } = await palette("rattles acme", [
      anIssue("i-both", 1, { customer: "Acme" }),
      anIssue("i-one", 2, { customer: "Globex" }),
    ]);
    expect(rows.map((row) => row.key)).toEqual(["issue:i-both"]);
  });

  it("the search page orders its kinds as the palette orders its groups", async () => {
    const { rows, data } = await palette(
      "SN-0042",
      [anIssue("i-1", 1, { customField1: "SN-0042" })],
      {
        parts: [part("p-1", "PN-7", "Fan", 15)],
        files: [
          {
            id: "f-1",
            name: "SN-0042 inspection.pdf",
            partNumber: null,
            category: "DOCUMENT",
            lifecycleState: "WIP",
            folderId: "fo-1",
            searchScore: 75,
          },
        ],
      }
    );
    const paletteOrder = groupRows(rows).map((group) => group.section);
    expect(paletteOrder).toEqual(["Issues", "Files", "Parts"]);
    expect(orderKinds(data)).toEqual(["issues", "files", "parts"]);
  });

  it("a project named like a part does not push the part down", async () => {
    const { rows } = await palette(
      "acme bracket",
      [],
      {
        parts: [part("p-1", "PN-1", "Acme bracket", 95)],
      },
      { projects: [aProject("pr-1", "Acme bracket")] }
    );
    expect(rows.map((row) => row.key)).toEqual(["part:p-1", "project:pr-1"]);
  });

  it("a customer's projects come up under its name, with stage and customer on the row", async () => {
    const { rows } = await palette(
      "globex",
      [],
      {},
      {
        projects: [aProject("pr-1", "Door kit", { customerName: "Globex" })],
      }
    );
    expect(rows[0]).toMatchObject({ key: "project:pr-1", subtitle: "Prototype · Globex" });
  });

  it("a live project leads an archived one that matches as well", async () => {
    const { rows } = await palette(
      "door kit",
      [],
      {},
      {
        projects: [
          aProject("pr-old", "Door kit", {
            archivedAt: "2026-11-01T00:00:00Z",
            updatedAt: "2026-12-12T00:00:00Z",
          }),
          aProject("pr-live", "Door kit"),
        ],
      }
    );
    expect(rows.map((row) => row.key)).toEqual(["project:pr-live", "project:pr-old"]);
  });

  it("a vendor's name finds it first, above parts that only mention it", async () => {
    const { rows } = await palette(
      "misumi",
      [],
      {
        parts: [part("p-1", "PN-1", "Shaft", 15)],
      },
      { vendors: [aVendor("v-1", "Misumi"), aVendor("v-2", "Acme", "Misumi rep")] }
    );
    expect(rows.map((row) => row.key)).toEqual(["vendor:v-1", "vendor:v-2", "part:p-1"]);
    expect(rows[0].href).toBe("/vendors?vendor=v-1");
  });

  it("shows the four best-matching groups on All, whatever else matched", async () => {
    const weak = 15;
    const { rows } = await palette(
      "bracket",
      [anIssue("i-1", 1, { title: "Bracket" })],
      {
        parts: [part("p-1", "BRK-1", "Bracket", 95)],
        files: [
          {
            id: "f-1",
            name: "bracket.step",
            partNumber: null,
            category: "PART",
            lifecycleState: "WIP",
            folderId: "fo-1",
            searchScore: 75,
          },
        ],
        boms: [{ id: "b-1", name: "Frame", status: "DRAFT", searchScore: weak }],
        folders: [{ id: "fo-2", name: "Old", path: "/Old/bracket", searchScore: weak }],
      },
      { projects: [aProject("pr-1", "Bracket redesign")] }
    );
    const shown = groupRows(keepBestGroups(rows)).map((group) => group.section);
    expect(shown).toEqual(["Parts", "Issues", "Files", "Projects"]);
  });

  it("equal groups fall back to files, parts, ECOs, issues, BOMs, folders", () => {
    const row = { searchScore: 60 };
    expect(orderKinds({ folders: [row], issues: [row], parts: [row], boms: [row] })).toEqual([
      "parts",
      "issues",
      "boms",
      "folders",
    ]);
  });
});

describe("golden searches: pages", () => {
  const pages = [
    { name: "Issues", href: "/issues" },
    { name: "Metadata", href: "/admin/metadata" },
    { name: "Settings", href: "/admin/settings" },
    { name: "Parts", href: "/parts" },
  ];
  const hrefs = (term: string) => matchPages(term, pages).map((row) => row.href);

  it("finds Issues by the words people use for them", () => {
    for (const term of ["complaint", "defect", "problem", "bug"]) {
      expect(hrefs(term), term).toEqual(["/issues"]);
    }
  });

  it("sends issue fields to Settings, and custom fields to Settings and Metadata", () => {
    expect(hrefs("issue fields")).toEqual(["/admin/settings"]);
    expect(hrefs("custom fields").sort()).toEqual(["/admin/metadata", "/admin/settings"]);
  });
});
