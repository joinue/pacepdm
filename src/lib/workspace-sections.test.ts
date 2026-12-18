import { describe, it, expect } from "vitest";
import {
  SECTION_SETTING_KEYS,
  enabledSections,
  notificationTypeIsOn,
  sectionForPath,
} from "./workspace-sections";
import { visibleAdminItems, visibleNavGroups } from "@/components/layout/nav-items";

/**
 * Projects, Updates and Lead Times are optional. A small hardware team that
 * uses none of them should not have them in the sidebar, in search, or in
 * its notifications.
 */
describe("enabledSections", () => {
  it("has every section on for a workspace that has never touched the switches", () => {
    const all = { projects: true, changeLog: true, leadTimes: true, issues: true };
    expect(enabledSections(undefined)).toEqual(all);
    expect(enabledSections(null)).toEqual(all);
    expect(enabledSections({ partNumberMode: "AUTO" })).toEqual(all);
  });

  it("switches off only what was set to false", () => {
    expect(enabledSections({ sectionProjects: false, sectionLeadTimes: true })).toEqual({
      projects: false,
      changeLog: true,
      leadTimes: true,
      issues: true,
    });
  });

  it("names its settings for the settings route to allow", () => {
    expect(SECTION_SETTING_KEYS).toEqual([
      "sectionProjects",
      "sectionChangeLog",
      "sectionLeadTimes",
      "sectionIssues",
    ]);
  });
});

describe("sectionForPath", () => {
  it("knows every page and route of a section", () => {
    expect(sectionForPath("/projects")).toBe("projects");
    expect(sectionForPath("/admin/projects")).toBe("projects");
    expect(sectionForPath("/api/projects/abc/comments")).toBe("projects");
    expect(sectionForPath("/api/project-stages")).toBe("projects");
    expect(sectionForPath("/api/product-lines/x")).toBe("projects");
    expect(sectionForPath("/api/change-log/abc/comments")).toBe("changeLog");
    expect(sectionForPath("/lead-times")).toBe("leadTimes");
  });

  it("leaves the rest of the app alone, including names that only start the same", () => {
    expect(sectionForPath("/api/parts")).toBeNull();
    expect(sectionForPath("/api/ecos/1")).toBeNull();
    expect(sectionForPath("/api/projects-archive")).toBeNull();
    expect(sectionForPath("/issues")).toBe("issues");
    expect(sectionForPath("/api/issues/abc/links")).toBe("issues");
    expect(sectionForPath("/vault")).toBeNull();
  });
});

describe("the sidebar with every optional section off", () => {
  const off = { projects: false, changeLog: false, leadTimes: false, issues: false };
  const on = { projects: true, changeLog: true, leadTimes: true, issues: true };
  const names = (sections: typeof off) =>
    visibleNavGroups(["*"], sections).flatMap((g) => g.items.map((i) => i.name));

  it("is Home, Library and Change", () => {
    expect(names(off)).toEqual([
      "Home",
      "Vault",
      "Parts",
      "Vendors",
      "BOMs",
      "ECOs",
      "Approvals",
      "Releases",
      "Shared",
    ]);
    expect(names(on)).toEqual(
      expect.arrayContaining(["Projects", "Updates", "Issues", "Lead Times"])
    );
  });

  it("drops the board's setup page from the admin hub too", () => {
    const hrefs = (sections: typeof off) =>
      visibleAdminItems(["*"], sections).map((item) => item.href);
    expect(hrefs(off)).not.toContain("/admin/projects");
    expect(hrefs(on)).toContain("/admin/projects");
  });
});

describe("notificationTypeIsOn", () => {
  it("drops a switched-off section's type and keeps every other", () => {
    const sections = { projects: false, changeLog: true, leadTimes: false, issues: true };
    expect(notificationTypeIsOn("project", sections)).toBe(false);
    expect(notificationTypeIsOn("leadtime", sections)).toBe(false);
    expect(notificationTypeIsOn("changelog", sections)).toBe(true);
    expect(notificationTypeIsOn("approval", sections)).toBe(true);
    // The notifications page's "All" and "Unread" tabs are not types.
    expect(notificationTypeIsOn("all", sections)).toBe(true);
  });
});
