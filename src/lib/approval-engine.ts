/**
 * Core approval workflow engine.
 * Handles: starting workflows, advancing steps, evaluating approval modes,
 * recall, reject-and-rework, and completing requests.
 *
 * This file is the engine's public surface. The code lives in
 * src/lib/approvals/, one file per operation:
 *
 *   start.ts          startWorkflow
 *   decide.ts         processDecision
 *   recall-rework.ts  recallRequest, rejectForRework, resubmitAfterRework
 *   completion.ts     applying the outcome to the file or the ECO
 *   queries.ts        the timeline and the workflow lookups
 *   shared.ts         helpers those share
 *
 * Import from here, not from those files: the split is an implementation
 * detail, and this is where the tests are (approval-engine.test.ts).
 */

export { startWorkflow } from "./approvals/start";
export { processDecision } from "./approvals/decide";
export { recallRequest, rejectForRework, resubmitAfterRework } from "./approvals/recall-rework";
export {
  getRequestTimeline,
  findEcoApprovalWorkflow,
  findWorkflowForTrigger,
  findTransitionWorkflow,
} from "./approvals/queries";
