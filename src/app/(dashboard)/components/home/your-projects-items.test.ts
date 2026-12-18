import { describe, expect, it } from "vitest";
import type { TenantUserForAccess } from "@/lib/folder-access";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { canSeeProjects, loadYourProjects, YOUR_PROJECTS_LIMIT } from "./your-projects-items";
import { eqValue, fakeScopedDb } from "./fake-scoped-db";

const ON: SectionSwitches = { projects: true, changeLog: true, leadTimes: true, issues: true };
const caller = (permissions: string[]) =>
  ({ id: "u1", role: { permissions } }) as unknown as TenantUserForAccess;

const STAGES = {
  data: [
    { id: "s-build", name: "Build", isDone: false },
    { id: "s-done", name: "Shipped", isDone: true },
  ],
};

function project(id: string, targetDate: string, leadId = "u1", stageId = "s-build") {
  return { id, name: `Project ${id}`, targetDate, stageId, leadId };
}

describe("canSeeProjects (check 1)", () => {
  it("needs Projects on and project.view, not a role's name", () => {
    expect(canSeeProjects(caller(["project.view"]), ON)).toBe(true);
    expect(canSeeProjects(caller(["*"]), ON)).toBe(true);
    expect(canSeeProjects(caller(["file.edit"]), ON)).toBe(false);
    expect(canSeeProjects(caller(["project.view"]), { ...ON, projects: false })).toBe(false);
  });
});

describe("loadYourProjects", () => {
  it("lists projects you lead or are on, soonest first, leaving out finished ones", async () => {
    const { db } = fakeScopedDb({
      projects: (calls) =>
        eqValue(calls, "leadId") === "u1"
          ? {
              data: [
                project("led", "2027-02-01"),
                project("led-done", "2026-12-01", "u1", "s-done"),
              ],
            }
          : { data: [project("joined", "2027-01-05", "u2")] },
      project_members: { data: [{ projectId: "joined" }, { projectId: "led" }] },
      project_stages: STAGES,
    });
    const { items, more } = await loadYourProjects(db, "u1");
    expect(items).toEqual([
      {
        id: "joined",
        name: "Project joined",
        stage: "Build",
        targetDate: "2027-01-05",
        youLead: false,
        href: "/projects?project=joined",
      },
      expect.objectContaining({ id: "led", youLead: true }),
    ]);
    expect(more).toBe(0);
  });

  it("does not read a project you lead twice because you are also a member", async () => {
    const { db, reads } = fakeScopedDb({
      projects: { data: [project("led", "2027-02-01")] },
      project_members: { data: [{ projectId: "led" }] },
      project_stages: STAGES,
    });
    await loadYourProjects(db, "u1");
    expect(reads.filter((r) => r.table === "projects")).toHaveLength(1);
  });

  it("caps the list and counts the rest", async () => {
    const many = Array.from({ length: YOUR_PROJECTS_LIMIT + 2 }, (_, i) =>
      project(`p${i}`, `2027-01-${String(10 + i).padStart(2, "0")}`)
    );
    const { db } = fakeScopedDb({
      projects: { data: many },
      project_members: { data: [] },
      project_stages: STAGES,
    });
    const { items, more } = await loadYourProjects(db, "u1");
    expect(items).toHaveLength(YOUR_PROJECTS_LIMIT);
    expect(more).toBe(2);
  });
});
