import type { SupabaseClient } from "@supabase/supabase-js";
import { isObsoleteState } from "@/lib/lifecycle-states";
import { buildPartPackage } from "@/lib/part-package";
import { pickSharedFileVersion } from "@/lib/released-version";
import { getReleaseById, hideReleaseFiles } from "@/lib/releases";
import { shareFolderFilter } from "@/lib/share-scope";
import type { ShareTokenRow } from "@/lib/share-tokens";

/**
 * The one document a share link may hand over when a guest clicks it.
 *
 * The share page used to be sent a signed storage link for every document
 * the moment it loaded. Those links last five minutes, so Download after
 * reading a drawing failed, and "Downloaded" was written to the activity log
 * for a page load. The file route (`/api/public/share/[token]/file`) signs at
 * the click instead, and this decides what it may sign.
 *
 * The rules are the ones the page itself is built from, not a second copy:
 * a file link shows what `pickSharedFileVersion` picks, a part link what
 * `buildPartPackage` includes, a release link what its manifest froze. A
 * document that is not on the page cannot be fetched through the route.
 */
export interface SharedDocument {
  fileId: string;
  fileName: string;
  /** The stored extension, lowercased. */
  fileType: string;
  storageKey: string;
  version: number;
  revision: string | null;
  /** Not a released version. Only ever true when the link opted into WIP. */
  isPreliminary: boolean;
}

export type SharedDocumentFailure =
  /** No such document on this link. Says nothing about whether it exists. */
  | "not_found"
  /** A released-only file link whose file has no released version. */
  | "not_released"
  /** A file link whose file has been made Obsolete. */
  | "withdrawn"
  /** A BOM link: a table, with no documents. */
  | "no_documents";

export type SharedDocumentResult =
  { ok: true; document: SharedDocument } | { ok: false; reason: SharedDocumentFailure };

/**
 * `fileId` names a document on a part or release link. A file link has one
 * document, so it may be left out; when given it must be that file.
 */
export async function resolveSharedDocument(
  db: SupabaseClient,
  row: ShareTokenRow,
  fileId: string | null
): Promise<SharedDocumentResult> {
  if (row.resourceType === "file") {
    if (fileId && fileId !== row.resourceId) return { ok: false, reason: "not_found" };
    const { data: file } = await db
      .from("files")
      .select("id, name, fileType, currentVersion, lifecycleState, releasedVersion, revision")
      .eq("id", row.resourceId)
      .eq("tenantId", row.tenantId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!file) return { ok: false, reason: "not_found" };
    if (isObsoleteState(file.lifecycleState as string | null)) {
      return { ok: false, reason: "withdrawn" };
    }
    const picked = pickSharedFileVersion(
      {
        currentVersion: file.currentVersion as number,
        lifecycleState: file.lifecycleState as string | null,
        releasedVersion: file.releasedVersion as number | null | undefined,
      },
      row.includeWip
    );
    if (!picked) return { ok: false, reason: "not_released" };

    // file_versions has no tenantId; it is keyed on the file resolved above,
    // which was looked up inside the token's tenant.
    const { data: version } = await db
      .from("file_versions")
      .select("storageKey, revision")
      .eq("fileId", file.id)
      .eq("version", picked.version)
      .maybeSingle();
    if (!version) return { ok: false, reason: "not_found" };
    return {
      ok: true,
      document: {
        fileId: file.id as string,
        fileName: file.name as string,
        fileType: extension(file.fileType as string | null, file.name as string),
        storageKey: version.storageKey as string,
        version: picked.version,
        revision: (version.revision as string | null) ?? (file.revision as string | null) ?? null,
        isPreliminary: picked.isPreliminary,
      },
    };
  }

  if (row.resourceType === "part") {
    if (!fileId) return { ok: false, reason: "not_found" };
    // Only what the link's creator can open now (AUD-003 ACL-2).
    const pkg = await buildPartPackage(db, row.tenantId, row.resourceId, {
      includeWip: row.includeWip,
      canView: await shareFolderFilter(db, row),
    });
    const found = pkg?.files.find((f) => f.fileId === fileId);
    if (!found) return { ok: false, reason: "not_found" };
    return {
      ok: true,
      document: {
        fileId: found.fileId,
        fileName: found.fileName,
        fileType: extension(found.fileType, found.fileName),
        storageKey: found.storageKey,
        version: found.version,
        revision: found.revision || null,
        isPreliminary: found.isPreliminary,
      },
    };
  }

  if (row.resourceType === "release") {
    if (!fileId) return { ok: false, reason: "not_found" };
    const loaded = await getReleaseById(db, row.tenantId, row.resourceId);
    const release = loaded
      ? (await hideReleaseFiles(db, row.tenantId, loaded, await shareFolderFilter(db, row))).release
      : null;
    const found = release?.manifest.files.find((f) => f.fileId === fileId);
    if (!found) return { ok: false, reason: "not_found" };
    return {
      ok: true,
      document: {
        fileId: found.fileId,
        fileName: found.fileName,
        fileType: extension(found.fileType, found.fileName),
        storageKey: found.storageKey,
        version: found.version,
        revision: found.revision || null,
        // A release is what was released: nothing in it is preliminary.
        isPreliminary: false,
      },
    };
  }

  return { ok: false, reason: "no_documents" };
}

function extension(fileType: string | null | undefined, name: string): string {
  return (fileType || name.split(".").pop() || "").toLowerCase();
}

/** The path the share page links to for one document. */
export function sharedDocumentPath(
  token: string,
  options: { fileId?: string; download?: boolean } = {}
): string {
  const params = new URLSearchParams();
  if (options.fileId) params.set("id", options.fileId);
  if (options.download) params.set("download", "1");
  const qs = params.toString();
  return `/api/public/share/${token}/file${qs ? `?${qs}` : ""}`;
}
