import { v4 as newId } from "uuid";
import { withTenant, badRequest, unprocessable } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { ATTACHMENT_MAX_BYTES, attachmentContentType, storedAttachmentKey } from "@/lib/change-log";
import { ATTACHMENTS_PER_ISSUE } from "@/lib/issues";
import { ISSUE_FILE_COLUMNS, assertOpenForAdditions, loadIssue } from "@/lib/issue-store";
import { z, uuid } from "@/lib/validation";

/**
 * The evidence that comes with an issue: a photo of the crack, the
 * customer's email as a PDF, the page of the manual that is wrong.
 *
 * Anyone with a session can attach to an open issue, not only its reporter:
 * a second person's photo of the same failure is exactly what whoever picks
 * the issue up needs. Who attached what is recorded.
 *
 * Stored in the vault bucket under an `issues/` prefix and tracked in
 * `issue_files`, never in `files`, for the reason Updates keeps its own
 * attachments apart: these are snapshots of what was sent, not controlled
 * documents.
 */

const BUCKET = "vault";
const ParamsSchema = z.object({ issueId: uuid });

export const POST = withTenant(
  { params: ParamsSchema },
  async ({ db, tenantUser, params, request }) => {
    const issue = await loadIssue(db, params.issueId);
    assertOpenForAdditions(issue);

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw badRequest("Expected a multipart form with a `file` field");
    }
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("Missing file");
    if (file.size === 0) throw badRequest("That file is empty");
    if (file.size > ATTACHMENT_MAX_BYTES) {
      throw unprocessable(
        `That file is too large (max ${Math.round(ATTACHMENT_MAX_BYTES / 1024 / 1024)} MB). ` +
          `Something bigger belongs in the vault, with a note of where in a reply.`
      );
    }
    const contentType = attachmentContentType(file.name);
    if (!contentType) {
      throw unprocessable(
        `${file.name} cannot be attached here. PDFs, images, text, CSV, ` +
          `Excel, Word and PowerPoint files can.`
      );
    }

    const { count, error: countError } = await db
      .from("issue_files")
      .select("id", { count: "exact", head: true })
      .eq("issueId", issue.id);
    if (countError) throw new Error(`Could not count attachments: ${countError.message}`);
    if ((count ?? 0) >= ATTACHMENTS_PER_ISSUE) {
      throw unprocessable(
        `An issue can carry ${ATTACHMENTS_PER_ISSUE} files. ` +
          `More than that belongs in the vault, with a note of where in a reply.`
      );
    }

    const id = newId();
    const key = storedAttachmentKey("issues", tenantUser.tenantId, issue.id, id, file.name);

    const { error: uploadError } = await db.storage
      .from(BUCKET)
      .upload(key, file, { contentType, upsert: false });
    if (uploadError) throw new Error(`Could not store ${file.name}: ${uploadError.message}`);

    const { data: row, error } = await db
      .from("issue_files")
      .insert({
        id,
        issueId: issue.id,
        storageKey: key,
        fileName: file.name,
        contentType,
        sizeBytes: file.size,
        uploadedById: tenantUser.id,
        createdAt: new Date().toISOString(),
      })
      .select(ISSUE_FILE_COLUMNS)
      .single();
    if (error) {
      // The blob would otherwise sit in storage with nothing pointing at it.
      await db.storage.from(BUCKET).remove([key]);
      throw new Error(`Could not attach ${file.name}: ${error.message}`);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "issue.attach",
      entityType: "issue",
      entityId: issue.id,
      details: { number: issue.number, fileName: file.name, sizeBytes: file.size },
    });

    return row;
  }
);
