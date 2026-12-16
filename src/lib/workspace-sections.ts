import type { NotificationType } from "@/lib/notification-types";

/**
 * The parts of the app a workspace can switch off: Projects, Updates (the
 * change log), Lead Times and Issues.
 *
 * A small hardware team may use none of them. A section is on unless the
 * workspace's settings say otherwise (Admin → Settings), so nothing changes
 * for a workspace that existed before the switches did; a new workspace is
 * created with every one of them off (`newWorkspaceSectionSettings`). Off
 * means off everywhere: the sidebar entry, the ⌘K entry, the notification
 * types, the pages and every route under the section. This file is the one
 * list of what "everywhere" is; the route wrapper (`withTenant`) and the
 * navigation both read it.
 *
 * The first three link to no part, file, ECO or release. Issues is the one
 * section a core record links to: an issue names the ECO or project that
 * answers it. So anything about issues shown on an ECO or a project card is
 * served from `/api/issues`, where the path gate covers it, and a route
 * under another prefix that writes a link checks the switch itself
 * (docs/plans/issues.md).
 *
 * Client-safe: plain data, no server imports.
 */
export const WORKSPACE_SECTIONS = {
  projects: {
    label: "Projects",
    setting: "sectionProjects",
    description: "The project board, its stages and product lines, and its reminder emails.",
    pages: ["/projects", "/admin/projects"],
    apis: [
      "/api/projects",
      "/api/product-lines",
      "/api/project-settings",
      "/api/project-stages",
      "/api/project-types",
    ],
    notificationTypes: ["project"],
  },
  changeLog: {
    label: "Updates",
    setting: "sectionChangeLog",
    description: "The feed of what engineering changed, with its comments and notifications.",
    pages: ["/updates"],
    apis: ["/api/change-log"],
    notificationTypes: ["changelog"],
  },
  leadTimes: {
    label: "Lead Times",
    setting: "sectionLeadTimes",
    description: "The table of quoted lead times by machine, and its notifications.",
    pages: ["/lead-times"],
    apis: ["/api/lead-times"],
    notificationTypes: ["leadtime"],
  },
  issues: {
    label: "Issues",
    setting: "sectionIssues",
    description:
      "Problems and customer complaints reported to engineering, followed through to the fix.",
    pages: ["/issues"],
    apis: ["/api/issues"],
    notificationTypes: ["issue"],
  },
} as const satisfies Record<
  string,
  {
    label: string;
    setting: string;
    description: string;
    pages: readonly string[];
    apis: readonly string[];
    notificationTypes: readonly NotificationType[];
  }
>;

export type SectionId = keyof typeof WORKSPACE_SECTIONS;
export type SectionSwitches = Record<SectionId, boolean>;

export const SECTION_IDS = Object.keys(WORKSPACE_SECTIONS) as SectionId[];

/**
 * The section settings a **new** workspace is created with: every one off.
 *
 * Decided by the owner on 2026-12-16. None of them is part of the core
 * job (vault, parts, BOMs, change), so a team trying the product starts with
 * a sidebar of Home, Library and Change, and turns a section on when it wants
 * it (Admin → Settings → Sections). Existing workspaces are not touched: a
 * workspace with no such settings has every section on, which is what
 * `enabledSections` reads an absent key as.
 */
export function newWorkspaceSectionSettings(): Record<string, boolean> {
  return Object.fromEntries(SECTION_IDS.map((id) => [WORKSPACE_SECTIONS[id].setting, false]));
}

/** The settings keys, for the settings route's allow-list. */
export const SECTION_SETTING_KEYS = SECTION_IDS.map((id) => WORKSPACE_SECTIONS[id].setting);

/**
 * Which sections a workspace has on, from its `tenants.settings`. A section
 * is on unless its setting is exactly `false`: a workspace that has never
 * saved the switches has every one.
 */
export function enabledSections(settings: unknown): SectionSwitches {
  const stored = (settings && typeof settings === "object" ? settings : {}) as Record<
    string,
    unknown
  >;
  return Object.fromEntries(
    SECTION_IDS.map((id) => [id, stored[WORKSPACE_SECTIONS[id].setting] !== false])
  ) as SectionSwitches;
}

const under = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The section a page or API path belongs to, or null for the rest of the app. */
export function sectionForPath(pathname: string): SectionId | null {
  for (const id of SECTION_IDS) {
    const { pages, apis } = WORKSPACE_SECTIONS[id];
    if ([...pages, ...apis].some((prefix) => under(pathname, prefix))) return id;
  }
  return null;
}

/** The section a notification type belongs to, or null when it is always on. */
export function sectionForNotificationType(type: string): SectionId | null {
  return (
    SECTION_IDS.find((id) =>
      (WORKSPACE_SECTIONS[id].notificationTypes as readonly string[]).includes(type)
    ) ?? null
  );
}

/** Is this notification type one the workspace can receive at all? */
export function notificationTypeIsOn(type: string, sections: SectionSwitches): boolean {
  const section = sectionForNotificationType(type);
  return section === null || sections[section];
}

export function sectionOffMessage(id: SectionId): string {
  return `${WORKSPACE_SECTIONS[id].label} is switched off for this workspace. An admin can turn it on under Admin → Settings.`;
}
