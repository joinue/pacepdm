"use client";

import { APPROVAL_STATUS_LABELS } from "@/lib/status-flows";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FormattedDate } from "@/components/ui/formatted-date";
import { CheckCircle, Clock, Loader2, MessageSquare, Shield, XCircle } from "@/components/icons";
import { approvalStatusConfig, modeLabels } from "../constants";
import type { ApprovalData, ApprovalDecision, EcoSignOff } from "../types";
import Link from "next/link";
import { ecoAwaitsApproval } from "@/lib/status-flows";
import { ApprovalTimeline, formatDuration } from "@/components/approvals/approval-timeline";

interface EcoApprovalTabProps {
  /** The workflow's approval request, when one has handled this ECO. */
  approval: ApprovalData | null;
  /** Decisions made on the ECO directly, and who can make one. */
  signOff: EcoSignOff | null;
  ecoStatus: string;
  /** The reader can open Admin → Workflows, so is shown the way to assign one. */
  canManageWorkflows: boolean;
  loading: boolean;
}

/**
 * "Approval" tab. Renders the approval workflow status: a step progress
 * bar, the per-step decisions (with status, comments, deadlines), and a
 * timeline of events.
 *
 * The data shape comes from `/api/ecos/{id}/approval` and is computed
 * server-side from the workflow engine.
 */
export function EcoApprovalTab({
  approval,
  signOff,
  ecoStatus,
  canManageWorkflows,
  loading,
}: EcoApprovalTabProps) {
  if (loading) {
    return (
      <ScrollArea className="sm:h-[calc(100vh-22rem)]">
        <div className="flex justify-center py-12">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        </div>
      </ScrollArea>
    );
  }

  if (!approval) {
    return (
      <ScrollArea className="sm:h-[calc(100vh-22rem)]">
        <DirectSignOff
          signOff={signOff}
          ecoStatus={ecoStatus}
          canManageWorkflows={canManageWorkflows}
        />
      </ScrollArea>
    );
  }

  const sortedDecisions = [...approval.decisions].sort(
    (a, b) => (a.step?.stepOrder || 0) - (b.step?.stepOrder || 0)
  );
  const completedCount = approval.decisions.filter((d) => d.status === "APPROVED").length;
  const showProgress = approval.decisions.length > 1;

  // For completed requests we can show a concrete "took N" duration
  // (both timestamps come from props, so the subtraction is pure). For
  // open requests we'd need Date.now(), which React 19 forbids during
  // render — instead we show the start time and let the user read the
  // relative "X ago" from FormattedDate.
  const completedDurationMs = approval.completedAt
    ? new Date(approval.completedAt).getTime() - new Date(approval.createdAt).getTime()
    : null;

  return (
    <ScrollArea className="sm:h-[calc(100vh-22rem)]">
      <div className="space-y-5 pr-1">
        {/* Request header — status badge, workflow name, and the lifetime
            of the request. The age field resolves the "how long has this
            been sitting there?" question without scrolling the timeline. */}
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant={approvalStatusConfig[approval.status]?.variant || "muted"}>
            {approvalStatusConfig[approval.status]?.label || approval.status}
          </Badge>
          {approval.workflow && (
            <span className="text-xs text-muted-foreground">
              Workflow: {approval.workflow.name}
            </span>
          )}
          <span className="text-xs text-muted-foreground">
            Started <FormattedDate date={approval.createdAt} variant="date" />
          </span>
          {approval.completedAt && completedDurationMs !== null && (
            <>
              <span className="text-xs text-muted-foreground">
                &middot; Took{" "}
                <span className="font-medium text-foreground">
                  {formatDuration(completedDurationMs)}
                </span>
              </span>
              <span className="text-xs text-muted-foreground">
                Completed <FormattedDate date={approval.completedAt} variant="date" />
              </span>
            </>
          )}
        </div>

        {/* Step progress bar */}
        {showProgress && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-3xs text-muted-foreground">
              <span>
                Step {approval.currentStepOrder} of {approval.decisions.length}
              </span>
              <span>
                {completedCount}/{approval.decisions.length} completed
              </span>
            </div>
            <div className="flex gap-1">
              {sortedDecisions.map((d, i) => (
                <div
                  key={i}
                  className={`h-2 flex-1 rounded-full transition-colors ${stepBarColor(d.status)}`}
                  title={`Step ${d.step?.stepOrder}: ${d.group.name} — ${APPROVAL_STATUS_LABELS[d.status] ?? d.status}`}
                />
              ))}
            </div>
          </div>
        )}

        {/* Decision steps */}
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-2.5">Approval steps</p>
          <div className="space-y-2">
            {sortedDecisions.map((d) => (
              <DecisionRow key={d.id} decision={d} />
            ))}
          </div>
        </div>

        <Separator />

        {/* Timeline — uses the shared renderer so the approvals-page
            dialog and the ECO tab stay visually in lock-step. */}
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-2.5">Timeline</p>
          <ApprovalTimeline events={approval.timeline || []} />
        </div>
      </div>
    </ScrollArea>
  );
}

/**
 * Single approval-step row. Pulled out so the parent stays focused on
 * layout and the step rendering details (icon, deadline, comment) live
 * in one place.
 */
function DecisionRow({ decision: d }: { decision: ApprovalDecision }) {
  const dConfig = approvalStatusConfig[d.status] || approvalStatusConfig.PENDING;
  const stepNum = d.step?.stepOrder;
  const isOverdue = d.deadlineAt && d.status === "PENDING" && new Date(d.deadlineAt) < new Date();

  return (
    <div className="flex items-start gap-3 p-3 rounded-lg bg-fill">
      {stepNum && (
        <div
          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${stepIconBg(d.status)}`}
        >
          {stepIcon(d.status, stepNum)}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{d.group.name}</span>
          <Badge variant={dConfig.variant} className="text-4xs">
            {dConfig.label}
          </Badge>
          {d.approvalMode && d.approvalMode !== "ANY" && (
            <span className="text-3xs text-muted-foreground">{modeLabels[d.approvalMode]}</span>
          )}
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">{d.signatureLabel || "Approval"}</p>
        {d.decider && (
          <p className="text-xs mt-1">
            {d.decider.fullName} — <FormattedDate date={d.decidedAt!} />
          </p>
        )}
        {d.comment && (
          <div className="flex items-start gap-1.5 mt-1.5 text-xs text-muted-foreground bg-muted/30 rounded-md p-2">
            <MessageSquare className="w-3 h-3 mt-0.5 shrink-0" />
            <span>{d.comment}</span>
          </div>
        )}
        {d.deadlineAt && d.status === "PENDING" && (
          <p
            className={`text-3xs mt-1.5 flex items-center gap-1 ${isOverdue ? "text-destructive font-medium" : "text-muted-foreground"}`}
          >
            <Clock className="w-3 h-3" />
            {isOverdue ? (
              "Overdue"
            ) : (
              <>
                Deadline: <FormattedDate date={d.deadlineAt} />
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Style helpers — kept here so the component reads top-to-bottom ────────

function stepBarColor(status: string): string {
  switch (status) {
    case "APPROVED":
      return "bg-success";
    case "REJECTED":
      return "bg-destructive";
    case "PENDING":
      return "bg-warning animate-pulse";
    case "REWORK":
      return "bg-chart-4";
    default:
      return "bg-muted";
  }
}

function stepIconBg(status: string): string {
  switch (status) {
    case "APPROVED":
      return "bg-success/10 text-success /30 ";
    case "REJECTED":
      return "bg-destructive/10 text-destructive /30 ";
    case "PENDING":
      return "bg-warning/10 text-warning /30 ";
    default:
      return "bg-muted";
  }
}

function stepIcon(status: string, stepNum: number): React.ReactNode {
  if (status === "APPROVED") return <CheckCircle className="w-4 h-4" />;
  if (status === "REJECTED") return <XCircle className="w-4 h-4" />;
  if (status === "PENDING") return <Clock className="w-4 h-4" />;
  return <span className="text-xs font-mono font-bold">{stepNum}</span>;
}

/**
 * The record of an ECO decided without a workflow, and how such an ECO gets
 * decided.
 *
 * This tab used to read "No approval request — Submit the ECO to start an
 * approval workflow (if one is configured)", before and after the ECO was
 * approved. The decisions are read from the audit log (lib/eco-sign-off.ts),
 * so one made before this existed shows too, and stays after the ECO closes.
 */
function DirectSignOff({
  signOff,
  ecoStatus,
  canManageWorkflows,
}: {
  signOff: EcoSignOff | null;
  ecoStatus: string;
  canManageWorkflows: boolean;
}) {
  const decisions = signOff?.decisions ?? [];
  const approvers = signOff?.approvers ?? [];

  return (
    <div className="space-y-5 pr-1">
      {decisions.length > 0 ? (
        <div className="space-y-3">
          {decisions.map((d) => {
            const approved = d.status === "APPROVED";
            return (
              <div key={d.id} className="rounded-lg bg-fill p-3 text-sm space-y-1.5">
                <div className="flex items-start gap-2">
                  {approved ? (
                    <CheckCircle className="mt-0.5 w-4 h-4 shrink-0 text-success" />
                  ) : (
                    <XCircle className="mt-0.5 w-4 h-4 shrink-0 text-destructive" />
                  )}
                  <p className="min-w-0 font-medium">
                    {approved ? "Approved" : "Rejected"} by{" "}
                    {d.by ?? "someone no longer in the workspace"} on <FormattedDate date={d.at} />
                  </p>
                </div>
                {d.byAuthor && (
                  <p className="pl-6 text-xs text-muted-foreground">
                    {approved
                      ? "The approver is also the person who raised this ECO."
                      : "Rejected by the person who raised it."}
                  </p>
                )}
                {d.comment && (
                  <p className="pl-6 text-muted-foreground italic">&ldquo;{d.comment}&rdquo;</p>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-center py-8 text-muted-foreground">
          <Shield className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="font-medium text-sm">
            {ecoAwaitsApproval(ecoStatus) ? "Waiting for a decision" : "Not decided yet"}
          </p>
        </div>
      )}

      {signOff?.workflow ? (
        <p className="text-xs text-muted-foreground">
          ECO approvals go through the &ldquo;{signOff.workflow.name}&rdquo; workflow. Submitting
          the ECO sends it to that workflow&apos;s approvers, and their decisions appear here.
        </p>
      ) : (
        signOff && (
          <div className="rounded-lg bg-fill p-3 text-xs text-muted-foreground space-y-1.5">
            <p>
              No approval workflow is assigned to ECOs, so anyone with the Approve ECOs permission
              can approve one in a single step.
              {approvers.length > 0 &&
                ` That is ${approvers.length === 1 ? "one person" : `${approvers.length} people`}: ${approvers
                  .slice(0, 6)
                  .map((a) => a.name)
                  .join(", ")}${approvers.length > 6 ? " and others" : ""}.`}
            </p>
            {canManageWorkflows && (
              <p>
                To require a named group, or more than one step,{" "}
                <Link href="/admin/workflows" className="text-primary hover:underline">
                  assign a workflow to ECOs in Admin → Workflows
                </Link>
                .
              </p>
            )}
          </div>
        )
      )}
    </div>
  );
}
