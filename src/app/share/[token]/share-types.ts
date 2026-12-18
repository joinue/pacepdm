/**
 * What the public share API returns for each kind of shared item.
 *
 * Shared by the share viewer and the content views it renders.
 */

import type { ReleaseChange } from "@/lib/release-change";
import type { PreviewKind } from "@/lib/file-preview";

// Mirrors /api/public/share/[token] GET response.
export interface ResolvedMetadata {
  status: "ok" | "revoked" | "expired" | "not_found";
  resourceType?: "file" | "bom" | "release" | "part" | "package";
  resourceName?: string;
  requiresPassword?: boolean;
  allowDownload?: boolean;
  expiresAt?: string | null;
  sharedByTenantName?: string | null;
  sharedByTenantLogoUrl?: string | null;
}

// Mirrors /api/public/share/[token]/content GET response (file branch).
export interface FileContent {
  kind: "file";
  fileName: string;
  canPreview: boolean;
  previewType?: PreviewKind;
  fileType?: string;
  /** A signed link for the preview, good for five minutes. */
  url?: string;
  /** A 3D model's saved picture, shown on a phone until the model is opened. */
  posterUrl?: string;
  /** The file route's path: signed, and logged, when Download is clicked. */
  downloadUrl?: string;
  allowDownload: boolean;
  /** Revision and version shown — the released one unless the link opted into WIP. */
  revision?: string;
  version?: number;
  /** Not the released version. Must be stamped PRELIMINARY wherever it renders. */
  isPreliminary?: boolean;
  /** Released-only link to a file with nothing released yet: nothing to show. */
  notReleased?: boolean;
  /** The file has been made Obsolete: nothing to show, on any link. */
  withdrawn?: boolean;
  /** When the released version shown was released, when that is recorded. */
  releasedAt?: string | null;
  /** The parts this file is a document of. */
  partNumbers?: string[];
  /** When the link was last opened, if what it shows was released since. */
  revisedSince?: string;
}

// Mirrors /api/public/share/[token]/content GET response (BOM branch).
// A BOM link is live: it shows the released revision in effect, and follows
// the BOM when a newer one is released (lib/shared-bom.ts).
export interface BomContent {
  kind: "bom";
  bomName: string;
  revision: string | null;
  items: Array<{
    itemNumber: string | null;
    partNumber: string | null;
    name: string | null;
    /** The part's revision: as released for a released BOM. */
    revision: string | null;
    quantity: number | null;
    unit: string | null;
    material: string | null;
    vendor: string | null;
  }>;
  allowDownload: boolean;
  /** Not a released revision. Must be stamped PRELIMINARY wherever it renders. */
  isPreliminary?: boolean;
  /** Released-only link, and nothing of this BOM is released: nothing to show. */
  notReleased?: boolean;
  /** The BOM was made Obsolete with nothing replacing it: nothing to show. */
  withdrawn?: boolean;
  /** When the link was last opened, if the revision shown was released since. */
  revisedSince?: string;
}

// Mirrors /api/public/share/[token]/content GET response (release branch).
// Never the stored manifest: no storage keys, and no cost.
export interface ReleaseContent {
  kind: "release";
  releaseName: string;
  ecoNumber: string;
  releasedAt: string;
  note: string | null;
  manifest: {
    /** Why the change was made, from the ECO (lib/release-change.ts). */
    change?: ReleaseChange;
    parts: Array<{
      partId: string;
      partNumber: string;
      name: string;
      fromRevision: string | null;
      toRevision: string;
      lifecycleState: string;
    }>;
    files: Array<{
      fileId: string;
      fileName: string;
      fileType: string;
      version: number;
      revision: string;
      /** How the browser can draw it, when it can. */
      previewType?: PreviewKind;
      /** The file route's path for drawing it in the page. Only with `previewType`. */
      viewUrl?: string;
      /** The file route's path for saving it. Only when downloads are allowed. */
      downloadUrl?: string;
    }>;
    boms: Array<{
      snapshotId: string;
      bomName: string;
      bomRevision: string | null;
      itemCount: number;
      /** The BOM's lines as released. Empty when the baseline is gone. */
      lines: Array<{
        itemNumber: string;
        partNumber: string | null;
        name: string;
        revision: string | null;
        quantity: number;
        unit: string;
      }>;
    }>;
  };
  allowDownload: boolean;
}

// Mirrors /api/public/share/[token]/content GET response (part branch).
// The part package is resolved on each request rather than frozen when
// the link was minted, so a bookmarked link follows revisions.
export interface PartContent {
  kind: "part";
  partNumber: string;
  name: string;
  description: string | null;
  revision: string;
  lifecycleState: string;
  category: string | null;
  material: string | null;
  unit: string | null;
  weight: number | null;
  weightUnit: string | null;
  files: Array<{
    /** Names the document to the file route. Valid only on this link. */
    fileId: string;
    fileName: string;
    fileType: string;
    role: string;
    isPrimary: boolean;
    revision: string;
    version: number;
    isPreliminary: boolean;
    /** How the browser can draw it, when it can. */
    previewType?: PreviewKind;
    /** The file route's path for drawing it in the page. Only with `previewType`. */
    viewUrl?: string;
    /** The file route's path for saving it. Only when downloads are allowed. */
    downloadUrl?: string;
    /** Released since this link was last opened. */
    revisedSinceLastOpen?: boolean;
  }>;
  boms: Array<{
    bomId: string;
    name: string;
    revision: string | null;
    status: string | null;
  }>;
  containsPreliminary: boolean;
  allowDownload: boolean;
  /** When the link was last opened, if the part or a document was released since. */
  revisedSince?: string;
}

// Mirrors /api/public/share/[token]/content GET response (package branch):
// a file inside a package, as one document row.
export interface PackageFileContent {
  kind: "file";
  fileId: string;
  fileName: string;
  fileType: string;
  revision: string | null;
  version: number | null;
  isPreliminary: boolean;
  releasedAt: string | null;
  previewType?: PreviewKind;
  viewUrl?: string;
  downloadUrl?: string;
  notReleased?: boolean;
  withdrawn?: boolean;
  revisedSinceLastOpen?: boolean;
}

// Mirrors /api/public/share/[token]/content GET response (package branch).
// Every item resolved on each request, as its own link would show it.
export interface PackageContent {
  kind: "package";
  name: string;
  note: string | null;
  items: Array<PartContent | PackageFileContent | BomContent>;
  containsPreliminary: boolean;
  allowDownload: boolean;
  revisedSince?: string;
}

export type Content = FileContent | BomContent | ReleaseContent | PartContent | PackageContent;
