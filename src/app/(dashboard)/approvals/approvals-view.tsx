"use client";

import { HelpArticleLink } from "@/components/help/help-article-link";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { MentionInput } from "@/components/ui/mention-input";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  CheckCircle,
  ChevronRight,
  Clock,
  Loader2,
  MessageSquare,
  RotateCcw,
  Shield,
  Undo2,
  XCircle,
} from "@/components/icons";
import { FormattedDate } from "@/components/ui/formatted-date";
import { EmptyState } from "@/components/ui/empty-state";
import type { EcoAwaitingDecision } from "@/lib/eco-sign-off";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { useFetch } from "@/hooks/use-fetch";
import {
  ECOS_AWAITING_DECISION_URL,
  MY_REQUESTS_URL,
  PENDING_APPROVALS_URL,
} from "./initial-requests";
import { toast } from "sonner";
import { ApprovalTimeline } from "@/components/approvals/approval-timeline";
import { useRealtimeTable } from "@/hooks/use-realtime-table";
import { useRealtimeEchoGuard } from "@/hooks/use-realtime-echo-guard";
import { PageHeader } from "@/components/ui/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { ApprovalListSkeleton } from "./list-skeleton";
import type { ApprovalSubject } from "@/lib/approval-subject";
import { revisionAndVersion } from "@/lib/revision-label";
import {
  FileUnderReview,
  FileUnderReviewDialog,
  RequestTitle,
  type FileSubject,
} from "./components/request-subject";

// --- Types ---

interface PendingDecision {
  id: string;
  groupId: string;
  status: string;
  signatureLabel: string | null;
  approvalMode: string | null;
  deadlineAt: string | null;
  group: { name: string };
  request: {
    id: string;
    type: string;
    entityType: string;
    entityId: string;
    title: string;
    description: string | null;
    status: string;
    createdAt: string;
    currentStepOrder: number;
    requestedBy: { fullName: string; email: string };
    /** The file or ECO this is about; null when there is nothing to open. */
    subject?: ApprovalSubject | null;
  };
}

interface MyRequest {
  id: string;
  title: string;
  status: string;
  entityType: string;
  currentStepOrder: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  workflow: { name: string } | null;
  subject?: ApprovalSubject | null;
  decisions: {
    id: string;
    status: string;
    signatureLabel: string | null;
    group: { name: string };
  }[];
}

interface RequestDetail {
  id: string;
  title: string;
  description: string | null;
  status: string;
  type: string;
  entityType: string;
  currentStepOrder: number;
  createdAt: string;
  completedAt: string | null;
  requestedBy: { fullName: string; email: string };
  workflow: { name: string } | null;
  subject?: ApprovalSubject | null;
  decisions: {
    id: string;
    status: string;
    signatureLabel: string | null;
    approvalMode: string | null;
    comment: string | null;
    decidedAt: string | null;
    deadlineAt: string | null;
    group: { name: string };
    decider: { fullName: string } | null;
    step: { stepOrder: number; signatureLabel: string } | null;
  }[];
  timeline: {
    id: string;
    event: string;
    details: string | null;
    createdAt: string;
    user: { fullName: string } | null;
  }[];
}

// --- Status helpers ---

const statusConfig: Record<
  string,
  { label: string; variant: "muted" | "warning" | "success" | "error" | "info" | "purple" }
> = {
  PENDING: { label: "Pending", variant: "warning" },
  APPROVED: { label: "Approved", variant: "success" },
  REJECTED: { label: "Rejected", variant: "error" },
  RECALLED: { label: "Recalled", variant: "muted" },
  REWORK: { label: "Rework Needed", variant: "purple" },
  WAITING: { label: "Waiting", variant: "muted" },
  // A seat its step resolved without — see closeOpenSeats in approval-engine.
  NOT_NEEDED: { label: "Not needed", variant: "muted" },
};

const modeLabels: Record<string, string> = {
  ANY: "Any one member",
  ALL: "All members",
  MAJORITY: "Majority",
};

// --- Component ---

export function ApprovalsView() {
  const [tab, setTab] = useState<"pending" | "my-requests">("pending");

  // Decision action
  const [actionTarget, setActionTarget] = useState<{
    decision: PendingDecision;
    action: "APPROVED" | "REJECTED" | "REWORK";
  } | null>(null);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Request detail view
  const [viewRequest, setViewRequest] = useState<RequestDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // The file version a card is about, opened for a look before deciding.
  const [previewFile, setPreviewFile] = useState<FileSubject | null>(null);

  // Both lists come through `useFetch`, so a refresh aborts the one before
  // it. The hand-written version only aborted on unmount: with realtime
  // refreshes arriving in bursts, a slow earlier response could land on top of
  // a newer one and put a decided request back in the queue.
  const {
    data: pendingData,
    loading: pendingLoading,
    error: pendingError,
    refetch: fetchPending,
  } = useFetch<PendingDecision[]>(PENDING_APPROVALS_URL);
  const {
    data: requestsData,
    loading: requestsLoading,
    error: requestsError,
    refetch: fetchMyRequests,
  } = useFetch<MyRequest[]>(MY_REQUESTS_URL);
  // ECOs decided on the ECO itself, where no workflow routes them. Without
  // these the queue read "All caught up" with an ECO sitting in Submitted.
  const { data: ecosData, refetch: fetchEcosAwaiting } = useFetch<EcoAwaitingDecision[]>(
    ECOS_AWAITING_DECISION_URL
  );
  const pending = Array.isArray(pendingData) ? pendingData : [];
  const myRequests = Array.isArray(requestsData) ? requestsData : [];
  const ecosAwaiting = Array.isArray(ecosData) ? ecosData : [];
  const needsReview = pending.length + ecosAwaiting.length;

  // Only the first load shows the skeleton. `useFetch` reports every refetch
  // as loading, and a realtime refresh must not blank the queue someone is
  // reading.
  const loading =
    (pendingData === null && pendingLoading) || (requestsData === null && requestsLoading);

  useEffect(() => {
    if (pendingError) toast.error(errorMessage(pendingError) || "Failed to load approvals");
  }, [pendingError]);
  useEffect(() => {
    if (requestsError) toast.error(errorMessage(requestsError) || "Failed to load requests");
  }, [requestsError]);

  // ─── Realtime ────────────────────────────────────────────────────────
  //
  // Approvals is the one surface where staleness is a correctness bug,
  // not just an annoyance: two reviewers looking at the same queue will
  // collide if one claims an item and the other's list doesn't update.
  // Both tabs depend on both tables, so every refresh here is a pair. The
  // guard means a decision the user just submitted costs one pair rather than
  // two: the explicit refresh below, and then the realtime replay of the same
  // write.
  const { markLocalWrite, isEcho } = useRealtimeEchoGuard();

  const refreshApprovals = useCallback(() => {
    markLocalWrite();
    void fetchPending();
    void fetchMyRequests();
    void fetchEcosAwaiting();
  }, [markLocalWrite, fetchPending, fetchMyRequests, fetchEcosAwaiting]);

  const refreshFromRemote = useCallback(() => {
    if (isEcho()) return;
    void fetchPending();
    void fetchMyRequests();
    void fetchEcosAwaiting();
  }, [isEcho, fetchPending, fetchMyRequests, fetchEcosAwaiting]);

  // Subscribing to `approval_decisions` (any change) and
  // `approval_requests` (status flips when a request completes) keeps
  // both tabs — "Pending" and "My Requests" — in sync across sessions.
  // No tenantId filter because neither table carries the column; RLS
  // and the server route already enforce scoping.
  useRealtimeTable({ table: "approval_decisions", onChange: refreshFromRemote });
  useRealtimeTable({ table: "approval_requests", onChange: refreshFromRemote });

  async function loadRequestDetail(requestId: string) {
    setLoadingDetail(true);
    try {
      const data = await fetchJson<RequestDetail>(`/api/approvals/requests?requestId=${requestId}`);
      setViewRequest(data);
    } catch (err) {
      toast.error(errorMessage(err) || "Failed to load request details");
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleDecision() {
    if (!actionTarget) return;
    setSubmitting(true);

    const isRework = actionTarget.action === "REWORK";
    const body = isRework
      ? { rework: true, comment: comment.trim() }
      : { status: actionTarget.action, comment: comment.trim() || undefined };

    let result: { requestComplete?: boolean; warning?: string };
    try {
      result = await fetchJson<{ requestComplete?: boolean; warning?: string }>(
        `/api/approvals/${actionTarget.decision.id}`,
        { method: "PUT", body }
      );
    } catch (err) {
      toast.error(errorMessage(err));
      setSubmitting(false);
      return;
    }

    toast.success(
      isRework
        ? "Rework requested — requester notified"
        : actionTarget.action === "APPROVED"
          ? result.requestComplete
            ? "Approved — all steps complete"
            : "Approved — next step activated"
          : "Rejected"
    );
    // The decision landed but its effect did not — a file that was checked out
    // or had changed state, an ECO that had moved on. Saying nothing here made
    // an approved request whose file never moved look like one that did.
    if (result.warning) toast.warning(result.warning);

    setActionTarget(null);
    setComment("");
    setSubmitting(false);
    refreshApprovals();
  }

  async function handleRecall(requestId: string) {
    try {
      const result = await fetchJson<{ warning?: string }>("/api/approvals/requests", {
        method: "POST",
        body: { requestId, action: "recall" },
      });
      toast.success("Request recalled");
      // The recall landed but the ECO could not be put back into Draft.
      if (result.warning) toast.warning(result.warning);
      refreshApprovals();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function handleResubmit(requestId: string) {
    try {
      await fetchJson("/api/approvals/requests", {
        method: "POST",
        body: { requestId, action: "resubmit" },
      });
      toast.success("Resubmitted for approval");
      refreshApprovals();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Approvals"
        description={
          <>
            Review pending approvals and track your requests.{" "}
            <HelpArticleLink article="changes-and-approvals/approve-or-reject">
              What each decision does
            </HelpArticleLink>
          </>
        }
      />

      {/* Tabs */}
      <div className="flex gap-1 p-1 bg-muted/50 rounded-lg w-fit">
        <button
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${tab === "pending" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground"}`}
          onClick={() => setTab("pending")}
        >
          Needs My Review
          {needsReview > 0 && (
            <Badge variant="error" className="text-4xs ml-1.5 px-1.5 py-0">
              {needsReview}
            </Badge>
          )}
        </button>
        <button
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${tab === "my-requests" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground"}`}
          onClick={() => setTab("my-requests")}
        >
          My Requests
        </button>
      </div>

      {loading ? (
        <ApprovalListSkeleton />
      ) : tab === "pending" ? (
        /* ---- PENDING APPROVALS ---- */
        needsReview === 0 ? (
          <Card>
            <CardContent className="py-0">
              <EmptyState
                icon={CheckCircle}
                title="All caught up"
                description="Nothing is waiting for your decision. A request appears here when someone asks for a file to be released, or submits an ECO, and your approval group is the one to sign."
              />
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {/* Decided on the ECO itself: this workspace has no workflow
                assigned to ECOs, so there is no approval request to act on
                here. The row opens the ECO, where Approve and Reject are. */}
            {ecosAwaiting.map((eco) => (
              <Card key={eco.id} size="sm">
                <CardContent>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <Badge variant="outline" className="text-xs shrink-0">
                          ECO
                        </Badge>
                        <StatusBadge status={eco.status} kind="eco" />
                      </div>
                      <Link href={`/ecos/${eco.id}`} className="font-medium hover:underline">
                        {eco.ecoNumber}: {eco.title}
                      </Link>
                      <p className="text-xs text-muted-foreground mt-1">
                        {eco.createdBy?.fullName ? `Raised by ${eco.createdBy.fullName} · ` : ""}
                        waiting since <FormattedDate date={eco.updatedAt} variant="date" />
                      </p>
                    </div>
                    <Link
                      href={`/ecos/${eco.id}`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      Open to decide
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
            {pending.map((decision) => (
              <Card key={decision.id} size="sm">
                <CardContent>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <Badge variant="outline" className="text-xs shrink-0">
                          <Shield className="w-3 h-3 mr-1" />
                          Group: {decision.group.name}
                        </Badge>
                        {/* Labelled: bare, "Approvers" and "Released" read as
                            the request's status, not who signs and as what. */}
                        {decision.signatureLabel && (
                          <Badge variant="secondary" className="text-xs shrink-0">
                            Signs as: {decision.signatureLabel}
                          </Badge>
                        )}
                        {decision.approvalMode && decision.approvalMode !== "ANY" && (
                          <Badge variant="muted" className="text-3xs shrink-0">
                            {modeLabels[decision.approvalMode] || decision.approvalMode}
                          </Badge>
                        )}
                        {decision.deadlineAt && (
                          <Badge
                            variant={
                              new Date(decision.deadlineAt) < new Date() ? "error" : "warning"
                            }
                            className="text-3xs shrink-0"
                          >
                            <Clock className="w-3 h-3 mr-0.5" />
                            {new Date(decision.deadlineAt) < new Date() ? (
                              "Overdue"
                            ) : (
                              <>
                                <span>Due </span>
                                <FormattedDate date={decision.deadlineAt} variant="date" />
                              </>
                            )}
                          </Badge>
                        )}
                      </div>
                      <h3 className="font-medium">
                        <RequestTitle
                          title={decision.request.title}
                          subject={decision.request.subject}
                        />
                      </h3>
                      {decision.request.description && (
                        <p className="text-sm text-muted-foreground mt-0.5 whitespace-pre-line">
                          {decision.request.description}
                        </p>
                      )}
                      <FileUnderReview
                        subject={decision.request.subject}
                        onPreview={setPreviewFile}
                      />
                      <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
                        <span>Requested by {decision.request.requestedBy.fullName}</span>
                        <span>&middot;</span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <FormattedDate date={decision.request.createdAt} variant="date" />
                        </span>
                        {decision.request.currentStepOrder > 1 && (
                          <>
                            <span>&middot;</span>
                            <span>Step {decision.request.currentStepOrder}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-chart-4 hover:bg-chart-4/10 dark:hover:bg-chart-4/30"
                        onClick={() => setActionTarget({ decision, action: "REWORK" })}
                      >
                        <RotateCcw className="w-4 h-4 mr-1" />
                        Rework
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive hover:bg-destructive/10"
                        onClick={() => setActionTarget({ decision, action: "REJECTED" })}
                      >
                        <XCircle className="w-4 h-4 mr-1" />
                        Reject
                      </Button>
                      <Button
                        variant="success"
                        size="sm"
                        onClick={() => setActionTarget({ decision, action: "APPROVED" })}
                      >
                        <CheckCircle className="w-4 h-4 mr-1" />
                        Approve
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : /* ---- MY REQUESTS ---- */
      myRequests.length === 0 ? (
        <Card>
          <CardContent className="py-0">
            <EmptyState
              icon={Clock}
              title="No requests yet"
              description="You haven't submitted any approval requests."
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {myRequests.map((req) => {
            const config = statusConfig[req.status] || statusConfig.PENDING;
            const totalSteps =
              req.decisions.filter((d) => d.signatureLabel).length || req.decisions.length;
            const completedSteps = req.decisions.filter((d) => d.status === "APPROVED").length;

            return (
              <Card
                key={req.id}
                size="sm"
                className="cursor-pointer transition-shadow hover:shadow-lift"
                onClick={() => loadRequestDetail(req.id)}
              >
                <CardContent>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge variant={config.variant} className="text-xs">
                          {config.label}
                        </Badge>
                        {req.workflow && (
                          <span className="text-3xs text-muted-foreground">
                            {req.workflow.name}
                          </span>
                        )}
                      </div>
                      <h3 className="font-medium">
                        <RequestTitle title={req.title} subject={req.subject} />
                      </h3>
                      {/* Only while it is open: afterwards the file may have
                          moved on, and its current revision is not what was
                          reviewed. */}
                      {(req.status === "PENDING" || req.status === "REWORK") && (
                        <FileUnderReview subject={req.subject} onPreview={setPreviewFile} />
                      )}
                      <div className="flex items-center gap-3 mt-1.5 text-xs text-muted-foreground">
                        <FormattedDate date={req.createdAt} variant="date" />
                        {totalSteps > 0 && (
                          <>
                            <span>&middot;</span>
                            <span>
                              {completedSteps}/{totalSteps} steps
                            </span>
                          </>
                        )}
                        {req.completedAt && (
                          <>
                            <span>&middot;</span>
                            <span>
                              Completed <FormattedDate date={req.completedAt} variant="date" />
                            </span>
                          </>
                        )}
                      </div>
                      {/* Step progress bar */}
                      {totalSteps > 1 && (
                        <div className="flex gap-1 mt-2">
                          {req.decisions.map((d, i) => (
                            <div
                              key={i}
                              className={`h-1.5 flex-1 rounded-full ${
                                d.status === "APPROVED"
                                  ? "bg-success"
                                  : d.status === "REJECTED"
                                    ? "bg-destructive"
                                    : d.status === "PENDING"
                                      ? "bg-warning"
                                      : d.status === "REWORK"
                                        ? "bg-chart-4"
                                        : "bg-muted"
                              }`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {req.status === "PENDING" && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRecall(req.id);
                          }}
                        >
                          <Undo2 className="w-3.5 h-3.5 mr-1" />
                          Recall
                        </Button>
                      )}
                      {req.status === "REWORK" && (
                        <Button
                          variant="default"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleResubmit(req.id);
                          }}
                        >
                          <RotateCcw className="w-3.5 h-3.5 mr-1" />
                          Resubmit
                        </Button>
                      )}
                      <ChevronRight className="w-4 h-4 text-muted-foreground" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Decision dialog */}
      <Dialog
        open={!!actionTarget}
        onOpenChange={(open) => {
          if (!open) {
            setActionTarget(null);
            setComment("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {actionTarget?.action === "APPROVED"
                ? "Approve"
                : actionTarget?.action === "REWORK"
                  ? "Request Rework"
                  : "Reject"}
              : {actionTarget?.decision.request.title}
            </DialogTitle>
            <DialogDescription>
              {actionTarget?.action === "APPROVED"
                ? `Sign off as "${actionTarget?.decision.signatureLabel || "Approved"}". Add an optional comment.`
                : actionTarget?.action === "REWORK"
                  ? "Send this back to the requester for changes. A comment explaining what needs to change is required."
                  : "Provide a reason for rejection."}
            </DialogDescription>
          </DialogHeader>
          {actionTarget?.decision.request.subject && (
            <p className="text-sm">
              <span className="text-muted-foreground">You are deciding on </span>
              <span className="font-medium">
                <RequestTitle
                  title={
                    actionTarget.decision.request.subject.kind === "file"
                      ? actionTarget.decision.request.subject.name
                      : actionTarget.decision.request.subject.ecoNumber
                  }
                  subject={actionTarget.decision.request.subject}
                  newTab
                />
              </span>
              {actionTarget.decision.request.subject.kind === "file" && (
                <span>
                  {", "}
                  {revisionAndVersion(
                    actionTarget.decision.request.subject.revision,
                    actionTarget.decision.request.subject.version
                  )}
                </span>
              )}
              .
            </p>
          )}
          <div className="py-4">
            <MentionInput
              value={comment}
              onChange={setComment}
              placeholder={
                actionTarget?.action === "APPROVED"
                  ? "Optional comment... (use @ to mention someone)"
                  : actionTarget?.action === "REWORK"
                    ? "What needs to change?"
                    : "Reason for rejection..."
              }
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setActionTarget(null);
                setComment("");
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleDecision}
              disabled={
                submitting ||
                ((actionTarget?.action === "REJECTED" || actionTarget?.action === "REWORK") &&
                  !comment.trim())
              }
              variant={
                actionTarget?.action === "APPROVED"
                  ? "success"
                  : actionTarget?.action === "REWORK"
                    ? "default"
                    : "destructive"
              }
            >
              {submitting
                ? "Submitting..."
                : actionTarget?.action === "APPROVED"
                  ? "Approve"
                  : actionTarget?.action === "REWORK"
                    ? "Request Rework"
                    : "Reject"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Request detail dialog with timeline */}
      <Dialog
        open={!!viewRequest}
        onOpenChange={(open) => {
          if (!open) setViewRequest(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          {loadingDetail ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            viewRequest && (
              <>
                <DialogHeader>
                  <DialogTitle>
                    <RequestTitle title={viewRequest.title} subject={viewRequest.subject} />
                  </DialogTitle>
                  <DialogDescription>
                    {viewRequest.workflow
                      ? `Workflow: ${viewRequest.workflow.name}`
                      : viewRequest.type}
                    {viewRequest.description && ` — ${viewRequest.description}`}
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4 max-h-96 overflow-y-auto">
                  {/* Status + actions */}
                  <div className="flex items-center gap-2">
                    <Badge variant={statusConfig[viewRequest.status]?.variant || "muted"}>
                      {statusConfig[viewRequest.status]?.label || viewRequest.status}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      Requested by {viewRequest.requestedBy.fullName} on{" "}
                      <FormattedDate date={viewRequest.createdAt} />
                    </span>
                  </div>

                  {/* Steps / Decisions */}
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground mb-2">
                      Approval steps
                    </p>
                    <div className="space-y-2">
                      {viewRequest.decisions
                        .sort((a, b) => (a.step?.stepOrder || 0) - (b.step?.stepOrder || 0))
                        .map((d) => {
                          const stepNum = d.step?.stepOrder;
                          const dConfig = statusConfig[d.status] || statusConfig.PENDING;
                          return (
                            <div
                              key={d.id}
                              className="flex items-start gap-3 p-2 rounded-lg bg-fill"
                            >
                              {stepNum && (
                                <div className="w-6 h-6 rounded-full bg-foreground/10 flex items-center justify-center text-xs font-mono font-bold shrink-0">
                                  {stepNum}
                                </div>
                              )}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium">{d.group.name}</span>
                                  <Badge variant={dConfig.variant} className="text-4xs">
                                    {dConfig.label}
                                  </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  {d.signatureLabel || "Approval"}
                                  {d.approvalMode &&
                                    d.approvalMode !== "ANY" &&
                                    ` · ${modeLabels[d.approvalMode]}`}
                                </p>
                                {d.decider && (
                                  <p className="text-xs mt-0.5">
                                    {d.decider.fullName} — <FormattedDate date={d.decidedAt!} />
                                  </p>
                                )}
                                {d.comment && (
                                  <div className="flex items-start gap-1 mt-1 text-xs text-muted-foreground">
                                    <MessageSquare className="w-3 h-3 mt-0.5 shrink-0" />
                                    <span>{d.comment}</span>
                                  </div>
                                )}
                                {d.deadlineAt && d.status === "PENDING" && (
                                  <p className="text-3xs text-muted-foreground mt-0.5 flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    Deadline: <FormattedDate date={d.deadlineAt} />
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>

                  <Separator />

                  {/* Timeline — rendered via the shared component so the
                    ECO approval tab and this dialog stay in visual sync.
                    Requests created via the legacy approval path prior
                    to the engine fix won't have any history rows; the
                    shared component surfaces a clear message in that
                    case instead of rendering an empty section. */}
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground mb-2">Timeline</p>
                    <ApprovalTimeline
                      events={viewRequest.timeline}
                      emptyMessage="No timeline events were recorded. This request was created before timeline tracking was added to the legacy approval path — new requests will populate a full timeline."
                    />
                  </div>
                </div>
              </>
            )
          )}
        </DialogContent>
      </Dialog>

      <FileUnderReviewDialog file={previewFile} onClose={() => setPreviewFile(null)} />
    </PageContainer>
  );
}
