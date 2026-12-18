import { withTenant, badRequest, conflict, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { notify, sideEffect } from "@/lib/notifications";
import { createReleaseFromEco } from "@/lib/releases";
import { checkEcoRelease, describeBlockers, fillPartRevisions } from "@/lib/eco-release-check";
import { z, uuid } from "@/lib/validation";
import { logAudit } from "@/lib/audit";
import { log } from "@/lib/log";
import { auditReleaseCreated } from "@/lib/release-audit";
import { tellIssueOwners } from "@/lib/issue-store";
import { describeLine, unreleasedBomLines } from "@/lib/bom-release-check";
import type { EcoReleasePlan } from "@/lib/eco-release-check";
import type { ScopedDb } from "@/lib/tenant-db";
import { selectAllIn } from "@/lib/paged-query";
import { getFolderAccessScope, isRestrictedFolder } from "@/lib/folder-access";
import {
  bomCreatorsToTell,
  bomNoticeMessage,
  bomObsoleteMessage,
  describeObsoleted,
  describeReleased,
} from "@/lib/eco-release-notices";
import {
  SHARED_ATTENTION_HREF,
  shareLinkCreatorsToTell,
  shareLinkObsoleteMessage,
  shareLinkReleasedMessage,
} from "@/lib/share-link-notices";

/**
 * BOMs this ECO will release that have lines not released, with those lines.
 * A line naming a part or sub-assembly the same ECO releases is not counted:
 * it will be released in the same step.
 */
async function bomsWithUnreleasedLines(db: ScopedDb, plan: EcoReleasePlan) {
  const releasing = {
    partIds: plan.partsToRelease.map((p) => p.id),
    bomIds: plan.bomsToRelease.map((b) => b.id),
  };
  const warnings: { id: string; name: string; lines: string[] }[] = [];
  for (const bom of plan.bomsToRelease) {
    const lines = await unreleasedBomLines(db, bom.id, { releasing });
    if (lines.length > 0)
      warnings.push({ id: bom.id, name: bom.name, lines: lines.map(describeLine) });
  }
  return warnings;
}

const ParamsSchema = z.object({ ecoId: uuid });

/**
 * GET /api/ecos/[ecoId]/implement: what "Release changes" will do, before it
 * does it.
 *
 * The same plan the POST below acts on (`checkEcoRelease`), so the list a
 * person confirms is the list that is released: the files, parts and BOMs it
 * will release, the files it will leave alone because they are released and
 * unchanged, and anything that would stop it. It reads and changes nothing.
 */
export const GET = withTenant(
  { permission: PERMISSIONS.ECO_EDIT, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const { data: eco } = await db
      .from("ecos")
      .select("id, status, ecoNumber")
      .eq("id", params.ecoId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!eco) throw notFound("ECO not found");

    const plan = await checkEcoRelease(tenantUser.tenantId, params.ecoId, "implement");
    return {
      ecoNumber: eco.ecoNumber as string,
      files: plan.filesToRelease.map((f) => ({ id: f.id, name: f.name })),
      parts: plan.partsToRelease,
      boms: plan.bomsToRelease,
      // What an item added as Remove makes obsolete instead of releasing.
      obsolete: plan.toObsolete,
      unchanged: plan.filesUnchanged,
      blockers: plan.blockers,
      // Shown before the release, as a BOM released by hand is shown them.
      bomWarnings: await bomsWithUnreleasedLines(db, plan),
    };
  }
);

/**
 * POST /api/ecos/[ecoId]/implement
 *
 * Implements an APPROVED ECO atomically. The work — releasing each listed
 * file, each file linked to a listed part, and each carried BOM; bumping part
 * revisions; stamping `file_versions.ecoId`; writing audit rows; and moving
 * the ECO to IMPLEMENTED — runs inside the `implement_eco` Postgres function
 * (migration 049), so it commits or rolls back as one.
 *
 * Before calling it, `checkEcoRelease` names anything the function would
 * mishandle: it skipped, without saying so, a file checked out or in any state
 * but WIP, and released files and parts from the trash — while the ECO still
 * went to IMPLEMENTED and the toast counted what it did (AUD-003 CHG-2). Those
 * now refuse here with the reason, and the ECO stays APPROVED — from where an
 * approver can reject it to reopen it (AUD-003 CHG-3).
 *
 * The function no longer works out a part's next revision (migration 056); the
 * item carries it, written at submission. An ECO submitted before that has it
 * written here instead, by the same rules.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.ECO_EDIT, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const { ecoId } = params;

    const { data: eco } = await db
      .from("ecos")
      .select("id, status, ecoNumber, title, createdById")
      .eq("id", ecoId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!eco) throw notFound("ECO not found");
    if (eco.status !== "APPROVED") {
      throw badRequest(`Only an approved ECO can be implemented, and this one is ${eco.status}.`);
    }

    const plan = await checkEcoRelease(tenantUser.tenantId, ecoId, "implement");
    if (plan.blockers.length > 0) {
      throw conflict(
        describeBlockers(`${eco.ecoNumber} cannot release its changes yet`, plan.blockers),
        {
          blockers: plan.blockers,
        }
      );
    }

    await fillPartRevisions(ecoId, plan.revisionsToFill);

    // Read before the release, while "not released" still means something.
    const bomWarnings = await bomsWithUnreleasedLines(db, plan);

    const { data: result, error: rpcError } = await db.rpc("implement_eco", {
      p_eco_id: ecoId,
      p_user_id: tenantUser.id,
    });
    if (rpcError) {
      console.error("implement_eco RPC failed:", rpcError);
      throw badRequest(rpcError.message || "Failed to implement ECO");
    }

    // The person was shown these lines and released anyway; the record says so
    // (owner decision D6), on the BOM, where its history will show it.
    for (const bom of bomWarnings) {
      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "bom.released_with_unreleased_lines",
        entityType: "bom",
        entityId: bom.id,
        details: { bomName: bom.name, lines: bom.lines, ecoId, ecoNumber: eco.ecoNumber },
      });
    }

    const released = (result as { filesTransitioned?: number } | null)?.filesTransitioned ?? 0;
    if (released !== plan.filesToRelease.length) {
      console.warn(
        `[ecos/${ecoId}] implement released ${released} file(s) but ${plan.filesToRelease.length} ` +
          `were expected to move from WIP`
      );
    }

    // The release snapshot. Runs after implement_eco has committed, so it
    // freezes the post-implement state. A failure here is not fatal to the
    // implementation, which has already happened.
    //
    // Either way the ECO's history says what happened (AUD-003 AUD-5): a
    // failure used to reach only the server log while the page said the ECO
    // was implemented, and nothing could build the release afterwards. Now
    // the response says so, and POST /api/ecos/[ecoId]/release rebuilds it.
    let releaseId: string | null = null;
    let releaseFailed = false;
    try {
      const release = await createReleaseFromEco({
        db: db.unscoped("createReleaseFromEco filters every read by the tenantId it is given"),
        tenantId: tenantUser.tenantId,
        ecoId,
        userId: tenantUser.id,
      });
      releaseId = release?.id ?? null;
      const rpcBoms = (result as { bomsReleased?: number } | null)?.bomsReleased ?? 0;
      if (release && rpcBoms > release.manifest.boms.length) {
        log.warn("Implement released more BOMs than reached the release manifest", {
          tenantId: tenantUser.tenantId,
          ecoId,
          bomsReleased: rpcBoms,
          bomsInManifest: release.manifest.boms.length,
        });
      }
      if (release) await auditReleaseCreated(tenantUser, eco.ecoNumber, release);
    } catch (err) {
      releaseFailed = true;
      log.error("Release capture failed after implement", err, {
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        ecoId,
      });
      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "release.failed",
        entityType: "eco",
        entityId: ecoId,
        details: { ecoNumber: eco.ecoNumber },
      });
    }

    // One notification per person for the whole release, and it names what
    // was released: "3 files released" could not be acted on without opening
    // the ECO. Parts and BOMs are the whole workspace's to see. A file is
    // named only when its folder has no access rules of its own; the rest are
    // counted, so nothing leaks from a folder a reader cannot open. notify()
    // drops the actor.
    const releasedFolders = await selectAllIn<{ id: string; folderId: string }>(
      plan.filesToRelease.map((f) => f.id),
      (chunk, from, to) =>
        db.from("files").select("id, folderId").in("id", chunk).order("id").range(from, to)
    );
    const scope = releasedFolders.length > 0 ? await getFolderAccessScope(tenantUser) : null;
    const hiddenFileIds = new Set(
      releasedFolders
        .filter((f) => !scope || isRestrictedFolder(scope, f.folderId))
        .map((f) => f.id)
    );
    const whatWasReleased = describeReleased({
      parts: plan.partsToRelease,
      boms: plan.bomsToRelease.map((b) => b.name),
      files: plan.filesToRelease.filter((f) => !hiddenFileIds.has(f.id)).map((f) => f.name),
      hiddenFiles: plan.filesToRelease.filter((f) => hiddenFileIds.has(f.id)).length,
    });

    // Obsoleted files are named only to people who could see them: the same
    // rule as above, kept simple by leaving files in restricted folders out.
    const whatWasObsoleted = describeObsoleted({
      parts: plan.toObsolete.parts,
      boms: plan.toObsolete.boms.map((b) => b.name),
      files: [],
    });

    const { data: members } = await db.from("tenant_users").select("id").eq("isActive", true);
    const memberIds = (members ?? []).map((m: { id: string }) => m.id);
    const actor = tenantUser.fullName ?? "Someone";
    await sideEffect(
      notify({
        tenantId: tenantUser.tenantId,
        userIds: memberIds,
        title: `ECO ${eco.ecoNumber} implemented`,
        message:
          `${actor} implemented ${eco.ecoNumber}: ${eco.title}.` +
          (whatWasReleased ? ` Released ${whatWasReleased}.` : "") +
          (whatWasObsoleted ? ` Made obsolete: ${whatWasObsoleted}.` : ""),
        type: "eco",
        link: `/ecos/${ecoId}`,
        refId: ecoId,
        actorId: tenantUser.id,
      }),
      `notify ECO ${eco.ecoNumber} implementation`
    );

    // Whoever owns an issue this ECO answers is asked whether it is solved.
    // The issue is not closed for them: only a person can say the customer's
    // problem has gone (docs/plans/issues.md).
    await sideEffect(
      tellIssueOwners({
        tenantId: tenantUser.tenantId,
        actorId: tenantUser.id,
        target: { ecoId },
        outcome: "finished",
        what: `${eco.ecoNumber} is implemented`,
      }),
      `tell issue owners that ${eco.ecoNumber} is implemented`
    );

    // Whoever built a BOM that carries one of these parts: their BOM now
    // names a part at a revision it was not built with. One notice each,
    // naming the BOM, in addition to the workspace-wide one above.
    await sideEffect(
      (async () => {
        for (const notice of await bomCreatorsToTell(db, plan.partsToRelease)) {
          await notify({
            tenantId: tenantUser.tenantId,
            userIds: [notice.creatorId],
            title:
              notice.boms.length === 1
                ? `A part on ${notice.boms[0].name} has a new revision`
                : "Parts on your BOMs have a new revision",
            message: bomNoticeMessage(notice, eco.ecoNumber as string),
            type: "eco",
            link: `/boms/${notice.boms[0].id}`,
            refId: ecoId,
            actorId: tenantUser.id,
          });
        }
      })(),
      `notify BOM creators about ECO ${eco.ecoNumber}`
    );

    // A part made obsolete is still on the BOMs that carry it. Nothing told
    // the people who made those BOMs, because nothing could make a part
    // obsolete at all.
    await sideEffect(
      (async () => {
        for (const notice of await bomCreatorsToTell(db, plan.toObsolete.parts)) {
          await notify({
            tenantId: tenantUser.tenantId,
            userIds: [notice.creatorId],
            title:
              notice.boms.length === 1
                ? `A part on ${notice.boms[0].name} is now obsolete`
                : "Parts on your BOMs are now obsolete",
            message: bomObsoleteMessage(notice, eco.ecoNumber as string),
            type: "eco",
            link: `/boms/${notice.boms[0].id}`,
            refId: ecoId,
            actorId: tenantUser.id,
          });
        }
      })(),
      `notify BOM creators about parts ECO ${eco.ecoNumber} made obsolete`
    );

    // Whoever sent one of these outside the company. Their link shows the new
    // revision from now on; a supplier who downloaded the old one last week
    // does not know, and until now neither did the person who sent it.
    // No `actorId`: the person releasing may be the one who shared it, and
    // releasing a part does not tell them a supplier is holding the old one.
    await sideEffect(
      (async () => {
        const released = await shareLinkCreatorsToTell(db, {
          parts: plan.partsToRelease,
          files: plan.filesToRelease,
          boms: plan.bomsToRelease,
        });
        for (const notice of released) {
          await notify({
            tenantId: tenantUser.tenantId,
            userIds: [notice.creatorId],
            title:
              notice.what.length === 1
                ? "Something you shared has a new revision"
                : "Things you shared have a new revision",
            message: shareLinkReleasedMessage(notice, eco.ecoNumber as string),
            type: "eco",
            link: SHARED_ATTENTION_HREF,
            refId: ecoId,
          });
        }
        const obsoleted = await shareLinkCreatorsToTell(db, plan.toObsolete);
        for (const notice of obsoleted) {
          await notify({
            tenantId: tenantUser.tenantId,
            userIds: [notice.creatorId],
            title:
              notice.what.length === 1
                ? "Something you shared is now obsolete"
                : "Things you shared are now obsolete",
            message: shareLinkObsoleteMessage(notice, eco.ecoNumber as string),
            type: "eco",
            link: SHARED_ATTENTION_HREF,
            refId: ecoId,
          });
        }
      })(),
      `notify share link creators about ECO ${eco.ecoNumber}`
    );

    return { ...(result as object), releaseId, releaseFailed };
  }
);
