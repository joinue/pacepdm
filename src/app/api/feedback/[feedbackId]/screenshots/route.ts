import { v4 as newId } from "uuid";
import { NextResponse } from "next/server";
import { withTenant, badRequest, notFound, unprocessable, serverError } from "@/lib/api-route";
import { attachmentContentType, storedAttachmentKey } from "@/lib/change-log";
import { FEEDBACK_SCREENSHOT_BUCKET } from "@/lib/platform-data";
import { FEEDBACK_SCREENSHOTS_MAX, FEEDBACK_SCREENSHOT_MAX_BYTES } from "@/lib/platform-feedback";
import { z, uuid } from "@/lib/validation";

/**
 * One screenshot on a bug report, sent right after the report itself. Only
 * the person who sent the report can add to it (the scoped client keeps it to
 * their workspace, the reporter check to them), only a bug report takes them,
 * and only pictures. Up to FEEDBACK_SCREENSHOTS_MAX.
 */
export const POST = withTenant(
  { params: z.object({ feedbackId: uuid }) },
  async ({ db, tenantUser, params, request }) => {
    const { data: report, error: readError } = await db
      .from("platform_feedback")
      .select("id, kind, reporterId, screenshotKeys")
      .eq("id", params.feedbackId)
      .maybeSingle();
    if (readError) {
      // 42703: migration 089 has not been pasted, so there is no column yet.
      if (readError.code === "42703") {
        throw unprocessable("Screenshots cannot be attached yet. The report itself was sent.");
      }
      throw readError;
    }
    if (!report || report.reporterId !== tenantUser.id) throw notFound("Report not found");
    if (report.kind !== "bug") throw badRequest("Only a bug report takes screenshots");

    const existing: string[] = report.screenshotKeys ?? [];
    if (existing.length >= FEEDBACK_SCREENSHOTS_MAX) {
      throw unprocessable(`A bug report can carry ${FEEDBACK_SCREENSHOTS_MAX} screenshots.`);
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw badRequest("Expected a multipart form with a `file` field");
    }
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("Missing file");
    if (file.size === 0) throw badRequest("That screenshot is empty");
    if (file.size > FEEDBACK_SCREENSHOT_MAX_BYTES) {
      throw unprocessable(
        `That screenshot is too large (max ${FEEDBACK_SCREENSHOT_MAX_BYTES / 1024 / 1024} MB).`
      );
    }
    const contentType = attachmentContentType(file.name);
    if (!contentType?.startsWith("image/")) {
      throw unprocessable(`${file.name} is not a picture. PNG, JPEG, GIF and WebP can be sent.`);
    }

    const key = storedAttachmentKey(
      "platform-feedback",
      tenantUser.tenantId,
      report.id,
      newId(),
      file.name
    );
    const { error: uploadError } = await db.storage
      .from(FEEDBACK_SCREENSHOT_BUCKET)
      .upload(key, file, { contentType, upsert: false });
    if (uploadError) throw serverError("The screenshot could not be stored.", uploadError);

    const { error } = await db
      .from("platform_feedback")
      .update({ screenshotKeys: [...existing, key], updatedAt: new Date().toISOString() })
      .eq("id", report.id);
    if (error) {
      // The picture would otherwise sit in storage with nothing pointing at it.
      await db.storage.from(FEEDBACK_SCREENSHOT_BUCKET).remove([key]);
      throw serverError("The screenshot could not be attached.", error);
    }

    return NextResponse.json({ ok: true }, { status: 201 });
  }
);
