export interface FolderItem {
  id: string;
  name: string;
  parentId: string | null;
  path: string;
  isRestricted?: boolean;
  _count: FolderCounts;
}

/**
 * What the listing knows about a folder's contents. `files` and `children`
 * are directly inside it; `totalFiles` and `totalChildren` are everything
 * beneath it, however deep.
 */
export interface FolderCounts {
  files: number;
  children: number;
  totalFiles: number;
  totalChildren: number;
}

export interface FileItem {
  id: string;
  name: string;
  partNumber: string | null;
  description: string | null;
  fileType: string;
  category: string;
  currentVersion: number;
  lifecycleState: string;
  lifecycleId: string | null;
  revision: string;
  /**
   * The version that was current the last time the file was Released, and the
   * letter it was checked in under. Null when it never has been. A row in work
   * with one of these behind it says so: see `releaseStanding`.
   */
  releasedVersion?: number | null;
  releasedRevision?: string | null;
  isFrozen: boolean;
  isCheckedOut: boolean;
  checkedOutById: string | null;
  approvalStatus: "PENDING" | "REJECTED" | null;
  checkedOutBy: { fullName: string } | null;
  updatedAt: string;
  thumbnailUrl: string | null;
  // Populated only when the list was fetched via a flat (cross-folder) view
  // such as `?checkedOutByMe=1`, so the row can render its parent folder.
  folder?: { id: string; name: string; path: string } | null;
  versions: {
    version: number;
    fileSize: number;
    createdAt: string;
    uploadedBy: { fullName: string };
  }[];
}

export interface MetadataFieldDef {
  id: string;
  name: string;
  fieldType: string;
  options: string[] | null;
  isRequired: boolean;
}

export interface BreadcrumbEntry {
  id: string;
  name: string;
}

export interface TransitionOption {
  id: string;
  name: string;
  toState: { name: string };
  /** True when this move takes the file closer to its released state. */
  towardRelease?: boolean;
  /** The groups that must approve before the file moves; null when none. */
  approval?: { workflowName: string; groups: string[] } | null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1048576).toFixed(1) + " MB";
}

/**
 * A folder path short enough for the line under a file's name, keeping its
 * end: the last two folders, which say where the file actually is. The start
 * of a path is the part every file in a project shares, so it is the part to
 * drop. "Programs/FEMTO/Release/Mechanical" reads "…/Release/Mechanical".
 */
export function shortFolderPath(path: string | null | undefined, fallback: string): string {
  const parts = (path ?? "").split("/").filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length <= 2) return parts.join("/");
  return "…/" + parts.slice(-2).join("/");
}

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/**
 * The one-line summary under a folder's name: "12 files, 2 folders".
 *
 * Files are counted all the way down, because that is what the reader means
 * by "how much is in here". Folders are the ones directly inside, because
 * that is what opening it will show. A folder whose files all sit one level
 * down used to read "0 files, 2 folders", which was true of the first level
 * and false of the folder — so zero is never spelled out beside something
 * non-zero, and nothing at all is "Empty".
 */
export function folderSummary(count: FolderCounts): string {
  const parts: string[] = [];
  if (count.totalFiles > 0) parts.push(plural(count.totalFiles, "file"));
  if (count.children > 0) parts.push(plural(count.children, "folder"));
  return parts.length > 0 ? parts.join(", ") : "Empty";
}

/**
 * Native SolidWorks documents. Proprietary OLE binaries — occt-import-js is
 * OpenCascade and cannot read them, so the only thing extractable is the
 * embedded 2D preview bitmap. No amount of viewer work changes that.
 */
const NATIVE_CAD_EXTENSIONS = ["sldprt", "sldasm", "slddrw"];

/**
 * Formats the 3D viewer can actually open. Kept in step with the viewer's own
 * list and with the public share endpoint's `PREVIEWABLE_CAD`.
 */
const NEUTRAL_CAD_EXTENSIONS = ["step", "stp", "iges", "igs", "stl", "obj"];

function extensionOf(fileName: string): string {
  const parts = fileName.split(".");
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : "";
}

/**
 * True when this file will only ever have a 2D preview, so uploading a neutral
 * export alongside it is worth suggesting.
 *
 * Deliberately a suggestion and not a gate — see
 * docs/decisions/retention-and-formats.md. Refusing the check-in puts the
 * friction on somebody mid-task, and the first person in a hurry attaches a
 * stale STEP, which is worse than attaching none because it looks current.
 */
export function needsNeutralExport(fileName: string): boolean {
  return NATIVE_CAD_EXTENSIONS.includes(extensionOf(fileName));
}

/** True when the file is one the 3D viewer can open on its own. */
export function isNeutralCadFile(fileName: string): boolean {
  return NEUTRAL_CAD_EXTENSIONS.includes(extensionOf(fileName));
}
