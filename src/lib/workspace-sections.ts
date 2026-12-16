import type { NotificationType } from "@/lib/notification-types";

/**
 * The parts of the app a workspace can switch off: Projects, Updates (the
 * change log) and Lead Times.
 *
 * None of the three links to a part, file, ECO or release, and a small
 * hardware team may use none of them. They are on unless the workspace has
 * turned one off (Admin → Settings), so nothing changes for a workspace that
 * never touches the switches. Off means off everywhere: the sidebar entry,
 * the ⌘K entry, the notification types, the pages and every route under the
 * section. This file is the one list of what "everywhere" is; the route
 * wrapper (`withTenant`) and the navigation both read it.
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
    pages: ["/change-log"],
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

/** The settings keys, for the settings route's allow-list. */
export const SECTION_SETTING_KEYS = SECTION_IDS.map((id) => WORKSPACE_SECTIONS[id].setting);

/**
 * Which sections a workspace has on, from its `tenants.settings`. A section
 * is on unless its setting is exactly `false`: a workspace that has never
 * saved the switches has all three.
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
