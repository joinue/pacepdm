/**
 * What `GET /api/search` returns, row by row.
 *
 * One definition, read by the search page and by the ⌘K palette. Each used to
 * describe the response for itself, and the page's copy named a part's state
 * `lifecycle` where the API sends `lifecycleState`, so part rows on the search
 * page showed no state at all. Rename a field here and both readers stop
 * compiling; `src/app/api/search/route.test.ts` pins the names from the
 * server's side.
 *
 * No imports: safe in client components.
 */

/** The database's score for a row, 0–100. Absent on the fallback path. */
interface Scored {
  searchScore?: number;
}

export interface FileResult extends Scored {
  id: string;
  name: string;
  partNumber: string | null;
  description: string | null;
  category: string;
  /** The letter the newest check-in sits under. */
  revision: string;
  currentVersion: number;
  lifecycleState: string;
  /**
   * The version to build from, and its letter, when that is not the newest
   * check-in: a file reopened for its next revision. See lib/released-version.ts.
   */
  releasedVersion: number | null;
  releasedRevision: string | null;
  isCheckedOut: boolean;
  checkedOutBy: { fullName: string } | null;
  updatedAt: string;
  folderId: string;
  folder: { path: string };
  /** With property filters: the filtered properties' values on this file. */
  matchedProperties?: Array<{ fieldId: string; name: string; value: string }>;
}

export interface ECOResult extends Scored {
  id: string;
  ecoNumber: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  createdAt: string;
  createdBy: { fullName: string } | null;
}

export interface PartResult extends Scored {
  id: string;
  partNumber: string;
  name: string;
  description: string | null;
  category: string;
  revision: string;
  lifecycleState: string;
  unitCost: number | null;
  updatedAt: string;
}

/**
 * An issue, as `searchIssues` (lib/issue-store.ts) returns it. Scored by
 * lib/search/issue-score.ts rather than the database, on the same scale.
 */
export interface IssueResult extends Scored {
  id: string;
  number: number;
  title: string;
  customer: string | null;
  /** The stored status. */
  status: string;
  /** What it reads as, worked out from its linked work. */
  display: string;
  createdAt: string;
  /** The issue field the term matched in ("Serial number"), if it was one. */
  matchedField: { label: string; value: string } | null;
}

/** A project, from `searchProjects` (lib/search/record-search.ts). */
export interface ProjectResult extends Scored {
  id: string;
  name: string;
  customerName: string | null;
  /** The stage it is in, by name. */
  stage: string | null;
  archived: boolean;
  updatedAt: string;
  href: string;
}

/** A vendor, from `searchVendors` (lib/search/record-search.ts). */
export interface VendorResult extends Scored {
  id: string;
  name: string;
  contactName: string | null;
  website: string | null;
  href: string;
}

export interface BOMResult extends Scored {
  id: string;
  name: string;
  description: string | null;
  revision: string;
  status: string;
  updatedAt: string;
}

export interface FolderResult extends Scored {
  id: string;
  name: string;
  path: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Every bucket is optional and may be absent. */
export interface SearchResponse {
  files?: FileResult[];
  /** With property filters: every file that matched, of which `files` is the first page. */
  filesTotal?: number;
  ecos?: ECOResult[];
  parts?: PartResult[];
  issues?: IssueResult[];
  projects?: ProjectResult[];
  vendors?: VendorResult[];
  boms?: BOMResult[];
  folders?: FolderResult[];
}
