import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { z, uuid, nonEmptyString, optionalString } from "@/lib/validation";
import { transitionFile } from "@/lib/file-transition";

const ParamsSchema = z.object({ fileId: uuid });
const TransitionSchema = z.object({
  transitionId: nonEmptyString,
  /**
   * Why. Required when the file leaves the released state or becomes
   * Obsolete; ignored otherwise. See lib/file-reopen.ts.
   */
  reason: optionalString,
  /** The draft ECO a reopen is being started for. */
  ecoId: uuid.optional(),
});

/**
 * POST /api/files/[fileId]/transition: move a file to another lifecycle
 * state, through its approval workflow when the transition has one.
 *
 * The work is `transitionFile` (lib/file-transition.ts), which
 * `/start-revision` runs too. It applies the tenant filter, the soft-delete
 * exclusion and the folder ACL (edit), checks the transition belongs to the
 * caller's tenant and the file's own lifecycle, and asks for a reason when a
 * released file is reopened or any file is made obsolete.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_TRANSITION, params: ParamsSchema, body: TransitionSchema },
  async ({ db, tenantUser, params, body, request }) =>
    transitionFile({
      db,
      tenantUser,
      fileId: params.fileId,
      transitionId: body.transitionId,
      reason: body.reason ?? null,
      ecoId: body.ecoId ?? null,
      // Idempotency-Key (RFC draft): clients send the same key on retries so
      // a network blip cannot create a second approval request.
      idempotencyKey: request.headers.get("idempotency-key") || undefined,
    })
);
