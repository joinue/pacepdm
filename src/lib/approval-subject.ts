import type { ScopedDb } from "@/lib/tenant-db";
import { selectAllIn } from "@/lib/paged-query";
import { canViewFolder, getFolderAccessScope, type TenantUserForAccess } from "@/lib/folder-access";

/**
 * What an approval request is about, as a link an approver can follow.
 *
 * A request carries a title and an `entityType`/`entityId` pair. The Approvals
 * page showed the title and nothing to click, so someone asked to release a
 * drawing approved a sentence: they could not open the drawing, and the card
 * did not say which revision it was.
 *
 * For a file this is the file's current revision and version. While a request
 * is open that is the version under review: a file with a pending approval
 * cannot be checked out (lib/pending-approval.ts), so nothing newer can land.
 * Once the request is closed the file may have moved on, so callers show the
 * revision only on an open request.
 */
export type ApprovalSubject =
  | {
      kind: "file";
      id: string;
      href: string;
      name: string;
      revision: string | null;
      version: number;
    }
  | { kind: "eco"; id: string; href: string; ecoNumber: string };

export interface SubjectRef {
  entityType: string;
  entityId: string;
}

export function subjectKey(ref: SubjectRef): string {
  return `${ref.entityType}:${ref.entityId}`;
}

/**
 * The subjects of these requests, keyed by `subjectKey`.
 *
 * A request with no entry has nothing to link to: the record was deleted, or
 * it is a file in a folder the caller cannot open. The title still shows,
 * since the request itself was routed to them; the link would only 404.
 */
export async function loadApprovalSubjects(
  db: ScopedDb,
  tenantUser: TenantUserForAccess,
  refs: SubjectRef[]
): Promise<Map<string, ApprovalSubject>> {
  const idsOf = (type: string) => [
    ...new Set(refs.filter((r) => r.entityType === type).map((r) => r.entityId)),
  ];
  const fileIds = idsOf("file");
  const ecoIds = idsOf("eco");
  const subjects = new Map<string, ApprovalSubject>();

  const [files, ecos, scope] = await Promise.all([
    selectAllIn<{
      id: string;
      name: string;
      revision: string | null;
      currentVersion: number;
      folderId: string;
    }>(fileIds, (chunk, from, to) =>
      db
        .from("files")
        .select("id, name, revision, currentVersion, folderId")
        .in("id", chunk)
        .is("deletedAt", null)
        .order("id")
        .range(from, to)
    ),
    selectAllIn<{ id: string; ecoNumber: string }>(ecoIds, (chunk, from, to) =>
      db.from("ecos").select("id, ecoNumber").in("id", chunk).order("id").range(from, to)
    ),
    fileIds.length > 0 ? getFolderAccessScope(tenantUser) : null,
  ]);

  for (const file of files) {
    if (!scope || !canViewFolder(scope, file.folderId)) continue;
    subjects.set(subjectKey({ entityType: "file", entityId: file.id }), {
      kind: "file",
      id: file.id,
      href: `/vault?fileId=${file.id}`,
      name: file.name,
      revision: file.revision,
      version: file.currentVersion,
    });
  }
  for (const eco of ecos) {
    subjects.set(subjectKey({ entityType: "eco", entityId: eco.id }), {
      kind: "eco",
      id: eco.id,
      href: `/ecos/${eco.id}`,
      ecoNumber: eco.ecoNumber,
    });
  }
  return subjects;
}

/** `request` with its `subject` attached: null when there is nothing to open. */
export function withSubject<T extends SubjectRef>(
  request: T,
  subjects: Map<string, ApprovalSubject>
): T & { subject: ApprovalSubject | null } {
  return { ...request, subject: subjects.get(subjectKey(request)) ?? null };
}
