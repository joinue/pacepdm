/**
 * The app's own icons for its sections: the sidebar, the admin hub, and the
 * search palette's page rows. Drawn here rather than taken from a library so
 * each one says something about a PDM (a nut for parts, a tree for BOMs, a
 * delta on a sheet for an ECO) instead of the generic glyph every app shares.
 *
 * One grid for all of them, so they sit together and beside any library icon
 * still used for actions: a 24×24 viewBox, a 2-unit stroke in the current
 * text colour, round caps and joins, no fill. Size them with a class
 * (`size-4`), as you would any other icon; the 24px default only applies
 * where nothing sizes them.
 */
import type { ComponentType, ReactNode, SVGProps } from "react";

export type SectionIcon = ComponentType<SVGProps<SVGSVGElement>>;

function draw(name: string, art: ReactNode): SectionIcon {
  function Icon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width={24}
        height={24}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        {...props}
      >
        {art}
      </svg>
    );
  }
  Icon.displayName = `${name}Icon`;
  return Icon;
}

/** A house with its door. */
export const HomeIcon = draw(
  "Home",
  <>
    <path d="M3.5 10.5 12 3.5l8.5 7" />
    <path d="M5.5 9v11.5h13V9" />
    <path d="M10 20.5v-6h4v6" />
  </>
);

/** A board: three columns, cards stacked to different heights. */
export const ProjectsIcon = draw(
  "Projects",
  <>
    <rect x="3" y="3.5" width="18" height="17" rx="2.5" />
    <path d="M7 8v5" />
    <path d="M12 8v9" />
    <path d="M17 8v3" />
  </>
);

/** A feed: entries on a timeline. */
export const UpdatesIcon = draw(
  "Updates",
  <>
    <circle cx="5" cy="6" r="1.5" />
    <circle cx="5" cy="12" r="1.5" />
    <circle cx="5" cy="18" r="1.5" />
    <path d="M10 6h10" />
    <path d="M10 12h7" />
    <path d="M10 18h9" />
  </>
);

/** An hourglass, part run through. */
export const LeadTimesIcon = draw(
  "LeadTimes",
  <>
    <path d="M6 3h12" />
    <path d="M6 21h12" />
    <path d="M7.5 3v2.5a4.5 4.5 0 0 0 2 3.7L12 11l2.5-1.8a4.5 4.5 0 0 0 2-3.7V3" />
    <path d="M7.5 21v-2.5a4.5 4.5 0 0 1 2-3.7L12 13l2.5 1.8a4.5 4.5 0 0 1 2 3.7V21" />
    <path d="M10 18.5h4" />
  </>
);

/** A safe: the door, its dial, and the hinges. */
export const VaultIcon = draw(
  "Vault",
  <>
    <rect x="3" y="3.5" width="18" height="16" rx="2.5" />
    <circle cx="13" cy="11.5" r="3.5" />
    <path d="M13 8v1.5" />
    <path d="M6.5 8.5v1" />
    <path d="M6.5 13.5v1" />
    <path d="M6 19.5v1.5" />
    <path d="M18 19.5v1.5" />
  </>
);

/** A hex nut, the smallest part there is. */
export const PartsIcon = draw(
  "Parts",
  <>
    <path d="M12 2.5 20.25 7.25v9.5L12 21.5l-8.25-4.75v-9.5Z" />
    <circle cx="12" cy="12" r="3.5" />
  </>
);

/** A factory: sawtooth roof and a stack. */
export const VendorsIcon = draw(
  "Vendors",
  <>
    <path d="M3 20.5V10l5 3.5V10l5 3.5V10l5 3.5V4h3v16.5Z" />
    <path d="M7 17h2" />
    <path d="M12 17h2" />
  </>
);

/** A bill of materials: an assembly over its two children. */
export const BomsIcon = draw(
  "Boms",
  <>
    <rect x="8.5" y="2.5" width="7" height="5" rx="1.25" />
    <rect x="2.5" y="16.5" width="7" height="5" rx="1.25" />
    <rect x="14.5" y="16.5" width="7" height="5" rx="1.25" />
    <path d="M12 7.5V12" />
    <path d="M6 16.5V12h12v4.5" />
  </>
);

/** A change order: a sheet with a delta on it. */
export const EcosIcon = draw(
  "Ecos",
  <>
    <path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8Z" />
    <path d="M14 2.5V8h5.5" />
    <path d="M12 11 15.5 17h-7Z" />
  </>
);

/** A rubber stamp, coming down. */
export const ApprovalsIcon = draw(
  "Approvals",
  <>
    <path d="M9.5 11V8.5a2.5 2.5 0 1 1 5 0V11" />
    <path d="M4.5 14a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v1.5h-15Z" />
    <path d="M6 18.5h12" />
    <path d="M4 21.5h16" />
  </>
);

/** A flag planted: this is what shipped. */
export const ReleasesIcon = draw(
  "Releases",
  <>
    <path d="M5.5 21.5V3" />
    <path d="M5.5 4h12.5l-3 4.5 3 4.5H5.5" />
  </>
);

/** A shield with a keyhole. */
export const AdminIcon = draw(
  "Admin",
  <>
    <path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6Z" />
    <circle cx="12" cy="10.5" r="2" />
    <path d="M12 12.5v3" />
  </>
);

/** Two people. */
export const UsersIcon = draw(
  "Users",
  <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20.5a6.5 6.5 0 0 1 13 0" />
    <path d="M15.5 4.8a3.5 3.5 0 0 1 0 6.4" />
    <path d="M18 14.6a6.5 6.5 0 0 1 3.5 5.9" />
  </>
);

/** An ID badge: who you are decides what you can do. */
export const RolesIcon = draw(
  "Roles",
  <>
    <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
    <circle cx="8.5" cy="11" r="2" />
    <path d="M5.5 16a3 3 0 0 1 6 0" />
    <path d="M14.5 10h4" />
    <path d="M14.5 14h3" />
  </>
);

/** A key: one sign-in that opens everything. */
export const SsoIcon = draw(
  "Sso",
  <>
    <circle cx="7.5" cy="15.5" r="4" />
    <path d="M10.5 12.5 20 3" />
    <path d="m16.5 6.5 2.5 2.5" />
    <path d="m14 9 2 2" />
  </>
);

/** Steps in order: one, then a fork to two. */
export const WorkflowsIcon = draw(
  "Workflows",
  <>
    <rect x="2.5" y="9.5" width="5" height="5" rx="1.25" />
    <rect x="16.5" y="3.5" width="5" height="5" rx="1.25" />
    <rect x="16.5" y="15.5" width="5" height="5" rx="1.25" />
    <path d="M7.5 12H12" />
    <path d="M16.5 6H14a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2.5" />
  </>
);

/** People who sign off together: two heads and a tick. */
export const ApprovalGroupsIcon = draw(
  "ApprovalGroups",
  <>
    <circle cx="8" cy="8" r="3.5" />
    <path d="M2 20.5a6 6 0 0 1 10.5-4" />
    <circle cx="16" cy="6.5" r="2.5" />
    <path d="m14.5 18.5 2 2 4-4.5" />
  </>
);

/** States in a loop. */
export const LifecycleIcon = draw(
  "Lifecycle",
  <>
    <path d="M20 12a8 8 0 0 1-13.7 5.6" />
    <path d="M4 12a8 8 0 0 1 13.7-5.6" />
    <path d="M18 2.5v4h-4" />
    <path d="M6 21.5v-4h4" />
    <circle cx="12" cy="12" r="1.5" />
  </>
);

/** Three sliders, each set differently. */
export const SettingsIcon = draw(
  "Settings",
  <>
    <path d="M4 6h2M10 6h10" />
    <path d="M4 12h10M18 12h2" />
    <path d="M4 18h4M12 18h8" />
    <circle cx="8" cy="6" r="2" />
    <circle cx="16" cy="12" r="2" />
    <circle cx="10" cy="18" r="2" />
  </>
);

/** A label tag: the properties a file carries. */
export const MetadataIcon = draw(
  "Metadata",
  <>
    <path d="M3 4.5v6.3a2 2 0 0 0 .6 1.4l8.7 8.7a2 2 0 0 0 2.8 0l5.8-5.8a2 2 0 0 0 0-2.8L12.2 3.6a2 2 0 0 0-1.4-.6H4.5A1.5 1.5 0 0 0 3 4.5Z" />
    <circle cx="7.5" cy="7.5" r="1.5" />
  </>
);

/** The board's empty columns, before anything is on them. */
export const BoardSetupIcon = draw(
  "BoardSetup",
  <>
    <rect x="3" y="3.5" width="18" height="17" rx="2.5" />
    <path d="M9 3.5v17" />
    <path d="M15 3.5v17" />
  </>
);

/** A ledger with the time on it. */
export const AuditLogIcon = draw(
  "AuditLog",
  <>
    <path d="M11 21.5H6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2V10" />
    <path d="M8 7h6" />
    <path d="M8 11h4" />
    <circle cx="17" cy="17" r="4.5" />
    <path d="M17 15v2l1.5 1" />
  </>
);

/** Swatches: every primitive, laid out. */
export const KitchenSinkIcon = draw(
  "KitchenSink",
  <>
    <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
    <circle cx="17.25" cy="17.25" r="3.75" />
  </>
);
