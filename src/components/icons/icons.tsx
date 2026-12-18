/**
 * The app's icons for actions and states inside pages: buttons, menus,
 * badges, empty states. Drawn here, on draw.tsx's grid, so the whole app is
 * one hand and nothing is fetched or bundled from an icon library.
 *
 * Names follow the common vocabulary (Trash2, ChevronRight, Loader2) so they
 * read the way people expect. Where a page shows one of the app's own things
 * (a part, an ECO, a BOM, the vault), use that section's icon from
 * section-icons.tsx instead, so it looks the same on the page as in the
 * sidebar.
 *
 * Families share their base shape: every file icon is the same sheet, every
 * folder the same folder, every circled icon the same circle.
 */
import { draw } from "./draw";
import { LeadTimesIcon, MetadataIcon } from "./section-icons";

// ── Shared bases ─────────────────────────────────────────────────────────

const sheet = (
  <>
    <path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8Z" />
    <path d="M14 2.5V8h5.5" />
  </>
);
const folder = (
  <path d="M3 6.5a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2v9.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
);
const ring = <circle cx="12" cy="12" r="9" />;
const shield = <path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6Z" />;
const calendar = (
  <>
    <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
    <path d="M3 9.5h18" />
    <path d="M8 2.5v4" />
    <path d="M16 2.5v4" />
  </>
);
const tray = <path d="M4 16.5v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />;
const lens = (
  <>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m15.5 15.5 5 5" />
  </>
);
const person = (
  <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20.5a6.5 6.5 0 0 1 13 0" />
  </>
);
const crate = (
  <>
    <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7Z" />
    <path d="M3.5 7 12 11.5 20.5 7" />
    <path d="M12 11.5v10" />
  </>
);

// ── Marks ────────────────────────────────────────────────────────────────

export const X = draw(
  "X",
  <>
    <path d="M6 6l12 12" />
    <path d="M18 6 6 18" />
  </>
);
export const Plus = draw(
  "Plus",
  <>
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </>
);
export const Check = draw("Check", <path d="M4.5 12.5l5 5 10-11" />);
export const CheckCheck = draw(
  "CheckCheck",
  <>
    <path d="M17 6.5 7 17l-5-5" />
    <path d="m22 10-7.5 7.5-1.5-1.5" />
  </>
);
export const Hash = draw(
  "Hash",
  <>
    <path d="M4 9h16" />
    <path d="M4 15h16" />
    <path d="M10 3.5 8 20.5" />
    <path d="m16 3.5-2 17" />
  </>
);
export const MoreHorizontal = draw(
  "MoreHorizontal",
  <>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </>
);
export const Menu = draw(
  "Menu",
  <>
    <path d="M4 6h16" />
    <path d="M4 12h16" />
    <path d="M4 18h16" />
  </>
);
/** A three-quarter ring; give it `animate-spin`. */
export const Loader2 = draw("Loader2", <path d="M21 12a9 9 0 1 1-6.2-8.6" />);
export const Star = draw(
  "Star",
  <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z" />
);
export const Sparkles = draw(
  "Sparkles",
  <>
    <path d="m12 3.5 1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.8Z" />
    <path d="M19 15.5v4" />
    <path d="M17 17.5h4" />
    <path d="M5 3.5v3" />
    <path d="M3.5 5h3" />
  </>
);
export const Zap = draw("Zap", <path d="M13 2.5 4 13.5h7.5l-.5 8 9-11h-7.5Z" />);

// ── Chevrons and arrows ──────────────────────────────────────────────────

export const ChevronRight = draw("ChevronRight", <path d="m9 5.5 6.5 6.5L9 18.5" />);
export const ChevronLeft = draw("ChevronLeft", <path d="M15 5.5 8.5 12l6.5 6.5" />);
export const ChevronDown = draw("ChevronDown", <path d="m5.5 9 6.5 6.5L18.5 9" />);
export const ChevronUp = draw("ChevronUp", <path d="M5.5 15 12 8.5l6.5 6.5" />);
export const ChevronsUpDown = draw(
  "ChevronsUpDown",
  <>
    <path d="M7.5 9 12 4.5 16.5 9" />
    <path d="m7.5 15 4.5 4.5 4.5-4.5" />
  </>
);
export const ArrowRight = draw(
  "ArrowRight",
  <>
    <path d="M4 12h16" />
    <path d="m14 6 6 6-6 6" />
  </>
);
export const ArrowLeft = draw(
  "ArrowLeft",
  <>
    <path d="M20 12H4" />
    <path d="m10 6-6 6 6 6" />
  </>
);
export const ArrowUp = draw(
  "ArrowUp",
  <>
    <path d="M12 20V4" />
    <path d="m6 10 6-6 6 6" />
  </>
);
export const ArrowDown = draw(
  "ArrowDown",
  <>
    <path d="M12 4v16" />
    <path d="m6 14 6 6 6-6" />
  </>
);
export const ArrowUpRight = draw(
  "ArrowUpRight",
  <>
    <path d="M7 17 17 7" />
    <path d="M8 7h9v9" />
  </>
);
export const ArrowRightLeft = draw(
  "ArrowRightLeft",
  <>
    <path d="M4 8h15" />
    <path d="m15 4 4 4-4 4" />
    <path d="M20 16H5" />
    <path d="m9 12-4 4 4 4" />
  </>
);
export const ArrowUpDown = draw(
  "ArrowUpDown",
  <>
    <path d="M8 20V4" />
    <path d="m4 8 4-4 4 4" />
    <path d="M16 4v16" />
    <path d="m12 16 4 4 4-4" />
  </>
);
export const ArrowUpCircle = draw(
  "ArrowUpCircle",
  <>
    {ring}
    <path d="M12 16.5V8" />
    <path d="m8 11.5 4-4 4 4" />
  </>
);
export const SortAsc = draw(
  "SortAsc",
  <>
    <path d="M3.5 6.5h8" />
    <path d="M3.5 12h6" />
    <path d="M3.5 17.5h4" />
    <path d="M17.5 20V4" />
    <path d="m14 7.5 3.5-3.5L21 7.5" />
  </>
);
export const ExternalLink = draw(
  "ExternalLink",
  <>
    <path d="M13.5 3.5h7v7" />
    <path d="m20.5 3.5-9 9" />
    <path d="M18 14v4.5a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2H10" />
  </>
);

// ── Turning ──────────────────────────────────────────────────────────────

export const RotateCcw = draw(
  "RotateCcw",
  <>
    <path d="M3.5 12A8.5 8.5 0 1 0 12 3.5a9 9 0 0 0-6.4 2.6L3.5 8" />
    <path d="M3.5 3.5V8H8" />
  </>
);
export const RotateCw = draw(
  "RotateCw",
  <>
    <path d="M20.5 12A8.5 8.5 0 1 1 12 3.5a9 9 0 0 1 6.4 2.6L20.5 8" />
    <path d="M20.5 3.5V8H16" />
  </>
);
export const RefreshCw = draw(
  "RefreshCw",
  <>
    <path d="M3.5 12A8.5 8.5 0 0 1 18 6l2.5 2.5" />
    <path d="M20.5 3.5v5h-5" />
    <path d="M20.5 12A8.5 8.5 0 0 1 6 18l-2.5-2.5" />
    <path d="M3.5 20.5v-5h5" />
  </>
);
export const Undo2 = draw(
  "Undo2",
  <>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </>
);
export const History = draw(
  "History",
  <>
    <path d="M3.5 12A8.5 8.5 0 1 0 6 6L3.5 8.5" />
    <path d="M3.5 3.5v5h5" />
    <path d="M12 7.5V12l3 2" />
  </>
);

// ── Editing and moving things ────────────────────────────────────────────

export const Pencil = draw(
  "Pencil",
  <>
    <path d="M15.5 4.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
    <path d="m13.5 6.5 3 3" />
  </>
);
export const Trash2 = draw(
  "Trash2",
  <>
    <path d="M3.5 6h17" />
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    <path d="m5.5 6 1 13.5a2 2 0 0 0 2 1.5h7a2 2 0 0 0 2-1.5l1-13.5" />
    <path d="M10 10.5v6" />
    <path d="M14 10.5v6" />
  </>
);
export const Copy = draw(
  "Copy",
  <>
    <rect x="8.5" y="8.5" width="12.5" height="12.5" rx="2" />
    <path d="M15.5 8.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8.5a2 2 0 0 0 2 2h3.5" />
  </>
);
export const Save = draw(
  "Save",
  <>
    <path d="M15.5 3.5h-10a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-10Z" />
    <path d="M7.5 20.5V14h9v6.5" />
    <path d="M7.5 3.5v4h6" />
  </>
);
export const Download = draw(
  "Download",
  <>
    <path d="M12 3.5v11" />
    <path d="m7.5 10 4.5 4.5 4.5-4.5" />
    {tray}
  </>
);
export const Upload = draw(
  "Upload",
  <>
    <path d="M12 14.5v-11" />
    <path d="M7.5 8 12 3.5 16.5 8" />
    {tray}
  </>
);
export const Send = draw(
  "Send",
  <>
    <path d="M21.5 2.5 10.5 13.5" />
    <path d="m21.5 2.5-7 19-4-8-8-4Z" />
  </>
);
export const Paperclip = draw(
  "Paperclip",
  <path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9" />
);
export const Link = draw(
  "Link",
  <>
    <path d="M10 13.5a4.5 4.5 0 0 0 6.4.4l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.7 1.7" />
    <path d="M14 10.5a4.5 4.5 0 0 0-6.4-.4l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.7-1.7" />
  </>
);
export const Link2 = draw(
  "Link2",
  <>
    <path d="M9 17H7A5 5 0 0 1 7 7h2" />
    <path d="M15 7h2a5 5 0 0 1 0 10h-2" />
    <path d="M8 12h8" />
  </>
);
export const Archive = draw(
  "Archive",
  <>
    <rect x="2.5" y="3.5" width="19" height="5" rx="1.5" />
    <path d="M4.5 8.5v10a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-10" />
    <path d="M10 12.5h4" />
  </>
);
export const ArchiveRestore = draw(
  "ArchiveRestore",
  <>
    <rect x="2.5" y="3.5" width="19" height="5" rx="1.5" />
    <path d="M4.5 8.5v10a2 2 0 0 0 2 2h3" />
    <path d="M19.5 8.5v10a2 2 0 0 1-2 2h-3" />
    <path d="M12 20.5v-8" />
    <path d="m9 15 3-3 3 3" />
  </>
);
export const Package = draw(
  "Package",
  <>
    {crate}
    <path d="m7.75 4.75 8.5 4.5" />
  </>
);
export const Box = draw("Box", crate);
export const Layers = draw(
  "Layers",
  <>
    <path d="M12 3 21 7.5 12 12 3 7.5Z" />
    <path d="m3 12 9 4.5 9-4.5" />
    <path d="m3 16.5 9 4.5 9-4.5" />
  </>
);
export const ListTree = draw(
  "ListTree",
  <>
    <path d="M21 6H8" />
    <path d="M21 12h-8" />
    <path d="M21 18h-8" />
    <path d="M3 6v4a2 2 0 0 0 2 2h3" />
    <path d="M3 10v6a2 2 0 0 0 2 2h3" />
  </>
);
export const GitBranch = draw(
  "GitBranch",
  <>
    <circle cx="6" cy="18.5" r="2.5" />
    <circle cx="18" cy="6" r="2.5" />
    <path d="M6 3v13" />
    <path d="M18 8.5v1a6 6 0 0 1-6 6H6" />
  </>
);
export const Tag = MetadataIcon;
export const Hourglass = LeadTimesIcon;

// ── Seeing and finding ───────────────────────────────────────────────────

export const Search = draw("Search", lens);
export const SearchX = draw(
  "SearchX",
  <>
    {lens}
    <path d="m8.5 8.5 4 4" />
    <path d="m12.5 8.5-4 4" />
  </>
);
/** Open in a full window: four corners pushed out. */
export const Expand = draw(
  "Expand",
  <>
    <path d="M14.5 3.5h6v6" />
    <path d="M9.5 20.5h-6v-6" />
    <path d="M20.5 3.5 14 10" />
    <path d="M3.5 20.5 10 14" />
  </>
);
/** Fit the page's width to the window: arrows out to two walls. */
export const FitWidth = draw(
  "FitWidth",
  <>
    <path d="M3.5 4v16" />
    <path d="M20.5 4v16" />
    <path d="M7 12h10" />
    <path d="m9.5 9.5-2.5 2.5 2.5 2.5" />
    <path d="m14.5 9.5 2.5 2.5-2.5 2.5" />
  </>
);
export const ZoomIn = draw(
  "ZoomIn",
  <>
    {lens}
    <path d="M10.5 8v5" />
    <path d="M8 10.5h5" />
  </>
);
export const ZoomOut = draw(
  "ZoomOut",
  <>
    {lens}
    <path d="M8 10.5h5" />
  </>
);
export const Eye = draw(
  "Eye",
  <>
    <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" />
    <circle cx="12" cy="12" r="3" />
  </>
);
export const EyeOff = draw(
  "EyeOff",
  <>
    <path d="m3 3 18 18" />
    <path d="M10.6 5.1A9.7 9.7 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-2.4 3.4" />
    <path d="M6.6 6.6C4 8.3 2.5 12 2.5 12s3.5 7 9.5 7a9.3 9.3 0 0 0 5.4-1.6" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </>
);
export const Bookmark = draw(
  "Bookmark",
  <path d="M18.5 21 12 16.5 5.5 21V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2Z" />
);
export const BookmarkPlus = draw(
  "BookmarkPlus",
  <>
    <path d="M18.5 21 12 16.5 5.5 21V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2Z" />
    <path d="M12 7v6" />
    <path d="M9 10h6" />
  </>
);
export const Flag = draw(
  "Flag",
  <>
    <path d="M5 21.5V4" />
    <path d="M5 15s1.5-1.5 4.5-1.5 4.5 2 7 2 4-1.5 4-1.5V4.5S19 6 16.5 6 12 4 9.5 4 5 5.5 5 5.5" />
  </>
);
export const StickyNote = draw(
  "StickyNote",
  <>
    <path d="M20.5 14.5v-9a2 2 0 0 0-2-2h-13a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9Z" />
    <path d="M14.5 20.5v-5a1 1 0 0 1 1-1h5" />
  </>
);

// ── Status ───────────────────────────────────────────────────────────────

export const AlertTriangle = draw(
  "AlertTriangle",
  <>
    <path d="M10.3 3.9 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
    <path d="M12 9.5v4" />
    <path d="M12 17h.01" />
  </>
);
export const AlertCircle = draw(
  "AlertCircle",
  <>
    {ring}
    <path d="M12 7.5v5" />
    <path d="M12 16.5h.01" />
  </>
);
/** A question in a ring: the door to a help article (HelpButton). */
export const HelpCircle = draw(
  "HelpCircle",
  <>
    {ring}
    <path d="M9.5 9.25a2.6 2.6 0 0 1 5 .9c0 1.75-2.5 2.35-2.5 3.6" />
    <path d="M12 17h.01" />
  </>
);
export const CheckCircle = draw(
  "CheckCircle",
  <>
    {ring}
    <path d="m8 12.5 3 3 5-6" />
  </>
);
export const XCircle = draw(
  "XCircle",
  <>
    {ring}
    <path d="m9 9 6 6" />
    <path d="m15 9-6 6" />
  </>
);
export const PauseCircle = draw(
  "PauseCircle",
  <>
    {ring}
    <path d="M10 9v6" />
    <path d="M14 9v6" />
  </>
);
export const Ban = draw(
  "Ban",
  <>
    {ring}
    <path d="m5.6 5.6 12.8 12.8" />
  </>
);
/** A rosette with a tick: approved, released, good to build from. */
export const BadgeCheck = draw(
  "BadgeCheck",
  <>
    <path d="M12 2.5 14.4 4.3 17.4 4.3 18.3 7.2 20.7 9 19.8 12 20.7 15 18.3 16.8 17.4 19.7 14.4 19.7 12 21.5 9.6 19.7 6.6 19.7 5.7 16.8 3.3 15 4.2 12 3.3 9 5.7 7.2 6.6 4.3 9.6 4.3Z" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </>
);
export const Play = draw("Play", <path d="M7 4.5v15l12.5-7.5Z" />);
export const Clock = draw(
  "Clock",
  <>
    {ring}
    <path d="M12 7v5l3.5 2" />
  </>
);
export const Bell = draw(
  "Bell",
  <>
    <path d="M6 8.5a6 6 0 0 1 12 0c0 6.5 2.5 8.5 2.5 8.5h-17S6 15 6 8.5Z" />
    <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
  </>
);
export const Globe = draw(
  "Globe",
  <>
    {ring}
    <path d="M3 12h18" />
    <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" />
  </>
);

// ── Access ───────────────────────────────────────────────────────────────

export const Lock = draw(
  "Lock",
  <>
    <rect x="4.5" y="10.5" width="15" height="11" rx="2" />
    <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
    <path d="M12 15v2.5" />
  </>
);
export const LockOpen = draw(
  "LockOpen",
  <>
    <rect x="4.5" y="10.5" width="15" height="11" rx="2" />
    <path d="M8 10.5V7a4 4 0 0 1 7.7-1.5" />
    <path d="M12 15v2.5" />
  </>
);
export const KeyRound = draw(
  "KeyRound",
  <>
    <circle cx="15.5" cy="8.5" r="5" />
    <path d="M12 12 3 21" />
    <path d="m5.5 18.5 2.5 2.5" />
    <path d="m8.5 15.5 2 2" />
    <path d="M17 7h.01" />
  </>
);
export const Shield = draw("Shield", shield);
export const ShieldAlert = draw(
  "ShieldAlert",
  <>
    {shield}
    <path d="M12 8v4.5" />
    <path d="M12 16h.01" />
  </>
);
export const ShieldCheck = draw(
  "ShieldCheck",
  <>
    {shield}
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </>
);
export const LogIn = draw(
  "LogIn",
  <>
    <path d="M15 3.5h3.5a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H15" />
    <path d="M10 7.5 14.5 12 10 16.5" />
    <path d="M14.5 12h-11" />
  </>
);
export const LogOut = draw(
  "LogOut",
  <>
    <path d="M9 20.5H5.5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2H9" />
    <path d="M16 16.5 20.5 12 16 7.5" />
    <path d="M20.5 12H9" />
  </>
);

// ── People and messages ──────────────────────────────────────────────────

export const User = draw(
  "User",
  <>
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
  </>
);
export const UserPlus = draw(
  "UserPlus",
  <>
    {person}
    <path d="M19 8v6" />
    <path d="M16 11h6" />
  </>
);
export const UserMinus = draw(
  "UserMinus",
  <>
    {person}
    <path d="M16 11h6" />
  </>
);
export const Mail = draw(
  "Mail",
  <>
    <rect x="2.5" y="5" width="19" height="14" rx="2" />
    <path d="m3 6.5 9 6.5 9-6.5" />
  </>
);
export const MailPlus = draw(
  "MailPlus",
  <>
    <path d="M21.5 12V7a2 2 0 0 0-2-2h-15a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2H13" />
    <path d="m3 6.5 9 6.5 9-6.5" />
    <path d="M19 15v6" />
    <path d="M16 18h6" />
  </>
);
export const MessageSquare = draw(
  "MessageSquare",
  <path d="M20.5 14.5a2 2 0 0 1-2 2H8l-4.5 4v-15a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2Z" />
);
export const Inbox = draw(
  "Inbox",
  <>
    <path d="M21.5 12.5H16l-2 3h-4l-2-3H2.5" />
    <path d="M5.5 5.1 2.5 12.5v6a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2v-6l-3-7.4A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1Z" />
  </>
);
/** A mobile phone: the number people actually reach. */
export const Phone = draw(
  "Phone",
  <>
    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
    <path d="M11 18.5h2" />
  </>
);

// ── Files and folders ────────────────────────────────────────────────────

export const File = draw("File", sheet);
export const FileText = draw(
  "FileText",
  <>
    {sheet}
    <path d="M8.5 13h7" />
    <path d="M8.5 17h5" />
  </>
);
export const FileType = draw(
  "FileType",
  <>
    {sheet}
    <path d="M9 12.5h6" />
    <path d="M12 12.5V18" />
  </>
);
export const FileWarning = draw(
  "FileWarning",
  <>
    {sheet}
    <path d="M12 11.5v3" />
    <path d="M12 17.5h.01" />
  </>
);
export const FileQuestion = draw(
  "FileQuestion",
  <>
    {sheet}
    <path d="M10 12a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2" />
    <path d="M12 18h.01" />
  </>
);
export const FileSpreadsheet = draw(
  "FileSpreadsheet",
  <>
    {sheet}
    <rect x="8" y="11.5" width="8" height="6" rx="0.5" />
    <path d="M8 14.5h8" />
    <path d="M12 11.5v6" />
  </>
);
export const FileBox = draw(
  "FileBox",
  <>
    {sheet}
    <path d="m12 11 3.5 2v4L12 19l-3.5-2v-4Z" />
    <path d="m8.5 13 3.5 2 3.5-2" />
    <path d="M12 15v4" />
  </>
);
export const Folder = draw("Folder", folder);
export const FolderOpen = draw(
  "FolderOpen",
  <>
    <path d="M3 18.5v-12a2 2 0 0 1 2-2h4l2 2.5h6.5a2 2 0 0 1 2 2V11" />
    <path d="m3 18.5 2.6-6.2A2 2 0 0 1 7.5 11h13a1 1 0 0 1 .9 1.4l-2.6 6.3a2.5 2.5 0 0 1-2.3 1.3H4.5A1.5 1.5 0 0 1 3 18.5Z" />
  </>
);
export const FolderPlus = draw(
  "FolderPlus",
  <>
    {folder}
    <path d="M12 10.5v6" />
    <path d="M9 13.5h6" />
  </>
);
export const FolderDown = draw(
  "FolderDown",
  <>
    {folder}
    <path d="M12 10.5v6" />
    <path d="m9.5 14 2.5 2.5 2.5-2.5" />
  </>
);
export const FolderInput = draw(
  "FolderInput",
  <>
    {folder}
    <path d="M8.5 13.5h7" />
    <path d="m13 11 2.5 2.5-2.5 2.5" />
  </>
);
export const HardDrive = draw(
  "HardDrive",
  <>
    <rect x="2.5" y="13" width="19" height="7.5" rx="2" />
    <path d="m2.5 15 3-9a2 2 0 0 1 1.9-1.5h9.2a2 2 0 0 1 1.9 1.5l3 9" />
    <path d="M6.5 17h.01" />
    <path d="M10 17h.01" />
  </>
);

// ── Pictures ─────────────────────────────────────────────────────────────

export const Image = draw(
  "Image",
  <>
    <rect x="3" y="3" width="18" height="18" rx="2.5" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <path d="m21 15.5-5-5L5 21" />
  </>
);
export const ImagePlus = draw(
  "ImagePlus",
  <>
    <path d="M21 12v6.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3H12" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <path d="m21 15.5-5-5L5 21" />
    <path d="M18 2.5v6" />
    <path d="M15 5.5h6" />
  </>
);
export const ImageDown = draw(
  "ImageDown",
  <>
    <path d="M21 12.5v-7A2.5 2.5 0 0 0 18.5 3h-13A2.5 2.5 0 0 0 3 5.5v13A2.5 2.5 0 0 0 5.5 21H13" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <path d="m3 16 5-5 4 4" />
    <path d="M18.5 15v6" />
    <path d="m16 18.5 2.5 2.5 2.5-2.5" />
  </>
);
export const Camera = draw(
  "Camera",
  <>
    <path d="M3 8.5a2 2 0 0 1 2-2h2.5L9.5 4h5l2 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    <circle cx="12" cy="13" r="3.5" />
  </>
);

// ── Time ─────────────────────────────────────────────────────────────────

export const Calendar = draw("Calendar", calendar);
export const CalendarDays = draw(
  "CalendarDays",
  <>
    {calendar}
    <path d="M8 13.5h.01" />
    <path d="M12 13.5h.01" />
    <path d="M16 13.5h.01" />
    <path d="M8 17h.01" />
    <path d="M12 17h.01" />
    <path d="M16 17h.01" />
  </>
);
export const CalendarRange = draw(
  "CalendarRange",
  <>
    {calendar}
    <path d="M7.5 14h6" />
    <path d="M10.5 17.5h6" />
  </>
);

// ── Screen ───────────────────────────────────────────────────────────────

/** A table's columns: which ones a list shows. */
export const Columns = draw(
  "Columns",
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16" />
    <path d="M15 4v16" />
  </>
);

export const LayoutGrid = draw(
  "LayoutGrid",
  <>
    <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
    <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
  </>
);
export const Compass = draw(
  "Compass",
  <>
    {ring}
    <path d="m15.5 8.5-2 5-5 2 2-5Z" />
  </>
);
export const Keyboard = draw(
  "Keyboard",
  <>
    <rect x="2.5" y="5.5" width="19" height="13" rx="2" />
    <path d="M6.5 9.5h.01" />
    <path d="M10 9.5h.01" />
    <path d="M14 9.5h.01" />
    <path d="M17.5 9.5h.01" />
    <path d="M6.5 13h.01" />
    <path d="M17.5 13h.01" />
    <path d="M9.5 15h5" />
  </>
);
export const PanelLeft = draw(
  "PanelLeft",
  <>
    <rect x="3" y="3.5" width="18" height="17" rx="2.5" />
    <path d="M9 3.5v17" />
  </>
);
export const Monitor = draw(
  "Monitor",
  <>
    <rect x="2.5" y="3.5" width="19" height="13" rx="2" />
    <path d="M8 21h8" />
    <path d="M12 16.5V21" />
  </>
);
export const Moon = draw("Moon", <path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z" />);
export const Sun = draw(
  "Sun",
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2" />
    <path d="M12 19.5v2" />
    <path d="M2.5 12h2" />
    <path d="M19.5 12h2" />
    <path d="m5.3 5.3 1.4 1.4" />
    <path d="m17.3 17.3 1.4 1.4" />
    <path d="m5.3 18.7 1.4-1.4" />
    <path d="m17.3 6.7 1.4-1.4" />
  </>
);
