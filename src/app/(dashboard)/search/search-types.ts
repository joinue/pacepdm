import type { PropertyCondition } from "@/lib/metadata-filters";
/**
 * What the search API returns, the saved-search shape, and the labels for the
 * category filter.
 *
 * Shared by the search view and the result lists it renders.
 */

// --- Types ---

// The rows themselves are defined once, in src/lib/search/results.ts, where the
// ⌘K palette reads them too.
export type {
  FileResult,
  ECOResult,
  PartResult,
  BOMResult,
  FolderResult,
  IssueResult,
  ProjectResult,
  VendorResult,
  SearchResponse,
} from "@/lib/search/results";

export interface SavedSearch {
  id: string;
  name: string;
  filters: {
    q?: string;
    type?: string;
    category?: string;
    state?: string;
    props?: PropertyCondition[];
  };
  isShared: boolean;
  userId: string;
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
