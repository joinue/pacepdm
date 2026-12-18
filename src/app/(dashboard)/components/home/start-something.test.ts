import { describe, expect, it } from "vitest";
import type { TenantUserForAccess } from "@/lib/folder-access";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { available, startActions } from "./start-something";

const ON: SectionSwitches = { projects: true, changeLog: true, leadTimes: true, issues: true };
const caller = (permissions: string[]) =>
  ({ id: "u1", role: { permissions } }) as unknown as TenantUserForAccess;
const keys = (permissions: string[], sections = ON) =>
  startActions(caller(permissions), sections).map((a) => a.key);

describe("startActions", () => {
  it("offers each action only with what its route needs, never by role name", () => {
    expect(keys(["*"])).toEqual(["upload", "eco", "issue"]);
    expect(keys(["file.upload"])).toEqual(["upload", "issue"]);
    expect(keys(["eco.create"])).toEqual(["eco", "issue"]);
  });

  it("offers Report an issue to anyone, but only with Issues on", () => {
    expect(keys([])).toEqual(["issue"]);
    expect(keys([], { ...ON, issues: false })).toEqual([]);
    expect(available(caller([]), { ...ON, issues: false })).toBe(false);
  });

  it("opens each action's dialog on its own page", () => {
    expect(startActions(caller(["*"]), ON).map((a) => a.href)).toEqual([
      "/vault?upload=1",
      "/ecos?new=1",
      "/issues?report=1",
    ]);
  });
});
