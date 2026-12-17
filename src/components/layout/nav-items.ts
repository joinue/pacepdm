/**
 * The app's pages, as the sidebar lists them, and the admin pages, as the
 * /admin hub lists them. Admin pages are not in the sidebar: they are reached
 * from "Admin" in the avatar menu, which opens the hub.
 */
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import type { NotificationCategory } from "@/lib/notification-types";
import type { SectionId, SectionSwitches } from "@/lib/workspace-sections";
import {
  ApprovalGroupsIcon,
  ApprovalsIcon,
  AuditLogIcon,
  BoardSetupIcon,
  BomsIcon,
  EcosIcon,
  HomeIcon,
  type IconType,
  IssuesIcon,
  KitchenSinkIcon,
  LeadTimesIcon,
  LifecycleIcon,
  MetadataIcon,
  PartsIcon,
  ProjectsIcon,
  ReleasesIcon,
  RolesIcon,
  SettingsIcon,
  ShareLinksIcon,
  SsoIcon,
  UpdatesIcon,
  UsersIcon,
  VaultIcon,
  VendorsIcon,
  WorkflowsIcon,
} from "@/components/icons";

/** "approvals" is a task count; every other kind is unread notifications in that section. */
export type BadgeKind = "approvals" | NotificationCategory;

export type NavItem = {
  name: string;
  href: string;
  icon: IconType;
  badge?: BadgeKind;
  /** If set, item is only shown when user has this permission. */
  permission?: string;
  /** If set, the item belongs to a section a workspace can switch off. */
  workspaceSection?: SectionId;
};

/** The hub's headings, in the order they render. */
export const ADMIN_SECTIONS = [
  "People & access",
  "Change control",
  "Workspace",
  "Development",
] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

export type AdminNavItem = NavItem & {
  /** One line on the hub card saying what the page is for. */
  description: string;
  permission: string;
  section: AdminSection;
};

export type NavGroup = {
  label?: string;
  items: NavItem[];
};

/**
 * The sidebar's groups as this person sees them: without the items their role
 * does not reach, and without the sections the workspace has switched off. A
 * group with nothing left in it is dropped, heading and all.
 */
export function visibleNavGroups(permissions: string[], sections: SectionSwitches): NavGroup[] {
  return navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          (!item.permission || hasPermission(permissions, item.permission)) &&
          (!item.workspaceSection || sections[item.workspaceSection])
      ),
    }))
    .filter((group) => group.items.length > 0);
}

export const navGroups: NavGroup[] = [
  {
    items: [
      { name: "Home", href: "/", icon: HomeIcon },
      // Engineering's project board. Sales and viewers do not hold the
      // permission, so they do not see the entry, the page or its routes.
      {
        name: "Projects",
        href: "/projects",
        icon: ProjectsIcon,
        permission: PERMISSIONS.PROJECT_VIEW,
        workspaceSection: "projects",
      },
      // Read by everyone, kept current by engineering: where things stand,
      // beside the board, rather than filed under the team that asked for it.
      {
        name: "Updates",
        href: "/updates",
        icon: UpdatesIcon,
        badge: "changeLog",
        workspaceSection: "changeLog",
      },
      // The way back in: problems and complaints reported to engineering.
      // Everyone reports and reads them, so there is no permission on it.
      {
        name: "Issues",
        href: "/issues",
        icon: IssuesIcon,
        badge: "issues",
        workspaceSection: "issues",
      },
      {
        name: "Lead Times",
        href: "/lead-times",
        icon: LeadTimesIcon,
        badge: "leadTimes",
        workspaceSection: "leadTimes",
      },
    ],
  },
  {
    label: "Library",
    items: [
      // The vault's own mark, and the root crumb of the vault page. Folders
      // inside it use the folder icon; the vault as a whole is not one of them.
      { name: "Vault", href: "/vault", icon: VaultIcon, badge: "vault" },
      { name: "Parts", href: "/parts", icon: PartsIcon },
      { name: "Vendors", href: "/vendors", icon: VendorsIcon },
      { name: "BOMs", href: "/boms", icon: BomsIcon, badge: "boms" },
    ],
  },
  {
    label: "Change",
    items: [
      { name: "ECOs", href: "/ecos", icon: EcosIcon, badge: "ecos" },
      { name: "Approvals", href: "/approvals", icon: ApprovalsIcon, badge: "approvals" },
      { name: "Releases", href: "/releases", icon: ReleasesIcon },
    ],
  },
];

// Every item here declares the permission its own page and API require, and
// the hub shows only the items the caller holds. That is the same answer as
// the segment's <AdminGate> and its routes: three places, one permission.
//
// Gating per item (not "holds any admin.* permission") matters because roles
// are not just Admin/Engineer/Viewer: a role holding audit.view and no admin.*
// permission must still reach the audit log, and a role holding one admin.*
// permission must not be offered seven pages that 403 on save.
export const adminItems: AdminNavItem[] = [
  {
    name: "Users",
    href: "/admin/users",
    section: "People & access",
    icon: UsersIcon,
    permission: PERMISSIONS.ADMIN_USERS,
    description: "Invite people, assign roles, and deactivate accounts.",
  },
  {
    name: "Roles",
    href: "/admin/roles",
    section: "People & access",
    icon: RolesIcon,
    permission: PERMISSIONS.ADMIN_ROLES,
    description: "Define what each role is allowed to do.",
  },
  {
    name: "SSO",
    href: "/admin/sso",
    section: "People & access",
    icon: SsoIcon,
    permission: PERMISSIONS.ADMIN_SETTINGS,
    description: "Configure single sign-on for your workspace.",
  },
  {
    name: "Workflows",
    href: "/admin/workflows",
    section: "Change control",
    icon: WorkflowsIcon,
    permission: PERMISSIONS.ADMIN_SETTINGS,
    description: "Define reusable approval sequences with ordered steps, modes, and deadlines.",
  },
  {
    name: "Approval Groups",
    href: "/admin/approval-groups",
    section: "Change control",
    icon: ApprovalGroupsIcon,
    permission: PERMISSIONS.ADMIN_SETTINGS,
    description: "Groups of people who can be attached to an approval step.",
  },
  {
    name: "Lifecycle",
    href: "/admin/lifecycle",
    section: "Change control",
    icon: LifecycleIcon,
    permission: PERMISSIONS.ADMIN_LIFECYCLE,
    description: "Set the lifecycle states files move through and their transitions.",
  },
  {
    name: "Settings",
    href: "/admin/settings",
    section: "Workspace",
    icon: SettingsIcon,
    permission: PERMISSIONS.ADMIN_SETTINGS,
    description:
      "Workspace, file management, revisions, change control, part numbering, and notifications.",
  },
  {
    name: "Metadata",
    href: "/admin/metadata",
    section: "Workspace",
    icon: MetadataIcon,
    permission: PERMISSIONS.ADMIN_METADATA,
    description: "Define the custom properties files carry. Issue fields are in Settings.",
  },
  {
    name: "Share links",
    href: "/admin/share-links",
    section: "Workspace",
    icon: ShareLinksIcon,
    permission: PERMISSIONS.ADMIN_SETTINGS,
    description: "Every link sent outside the workspace: who made it, who opened it, and revoke.",
  },
  // The board's settings, not the board: that is "Projects", in the sidebar,
  // for everyone who can see it. Named for what it is so nobody takes this
  // entry for the board and concludes only admins have one.
  //
  // Not an admin.* permission: a Manager sets the board up without the admin
  // family. Same permission as the page's gate and its routes.
  {
    name: "Board Setup",
    href: "/admin/projects",
    section: "Workspace",
    workspaceSection: "projects",
    icon: BoardSetupIcon,
    permission: PERMISSIONS.PROJECT_CONFIGURE,
    description: "What the project board is built from, and its weekly reporting.",
  },
  {
    name: "Audit Log",
    href: "/audit-log",
    section: "Workspace",
    icon: AuditLogIcon,
    permission: PERMISSIONS.AUDIT_VIEW,
    description: "Every change to the workspace, who made it, and when.",
  },
  // Development aid, not a product surface: the primitive gallery. Hidden in
  // production so it does not read as a feature.
  ...(process.env.NODE_ENV === "development"
    ? ([
        {
          name: "Kitchen sink",
          href: "/admin/kitchen-sink",
          section: "Development",
          icon: KitchenSinkIcon,
          permission: PERMISSIONS.ADMIN_SETTINGS,
          description: "Every UI primitive, for development.",
        },
      ] satisfies AdminNavItem[])
    : []),
];

/** The admin pages these permissions can open. Empty means no Admin entry. */
export function visibleAdminItems(
  permissions: string[],
  /** Omit to ignore the workspace's switches (asking only "is this person an admin of anything"). */
  sections?: SectionSwitches
): AdminNavItem[] {
  return adminItems.filter(
    (item) =>
      hasPermission(permissions, item.permission) &&
      (!sections || !item.workspaceSection || sections[item.workspaceSection])
  );
}
