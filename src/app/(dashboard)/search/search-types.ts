/**
 * What the search API returns, the saved-search shape, and the labels for the
 * category filter.
 *
 * Shared by the search view and the result lists it renders.
 */

// --- Types ---

export interface FileResult {
  id: string;
  name: string;
  partNumber: string | null;
  description: string | null;
  category: string;
  currentVersion: number;
  lifecycleState: string;
  isCheckedOut: boolean;
  checkedOutBy: { fullName: string } | null;
  updatedAt: string;
  folderId: string;
  folder: { path: string };
}

export interface ECOResult {
  id: string;
  ecoNumber: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  createdAt: string;
  createdBy: { fullName: string } | null;
}

export interface PartResult {
  id: string;
  partNumber: string;
  name: string;
  description: string | null;
  category: string;
  lifecycle: string;
  unitCost: number | null;
  updatedAt: string;
}

export interface BOMResult {
  id: string;
  name: string;
  description: string | null;
  revision: string;
  status: string;
  updatedAt: string;
}

export interface FolderResult {
  id: string;
  name: string;
  path: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedSearch {
  id: string;
  name: string;
  filters: { q?: string; type?: string; category?: string; state?: string };
  isShared: boolean;
  userId: string;
}

/** Shape of GET /api/search — every bucket is optional and may be absent. */
export interface SearchResponse {
  files?: FileResult[];
  ecos?: ECOResult[];
  parts?: PartResult[];
  boms?: BOMResult[];
  folders?: FolderResult[];
}

// This page used to keep its own copies of the status→tone maps, and they had
// already drifted: a BOM in OBSOLETE rendered "error" here and "purple" on the
// BOMs page. Every status now renders through <StatusBadge>, so there is
// nothing local left to drift.

export const categoryLabels: Record<string, string> = {
  PART: "Part",
  ASSEMBLY: "Assembly",
  DRAWING: "Drawing",
  DOCUMENT: "Document",
  PURCHASED: "Purchased",
  OTHER: "Other",
};
