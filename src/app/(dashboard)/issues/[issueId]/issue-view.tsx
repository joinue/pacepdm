"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CommentThread } from "@/components/feed/comment-thread";
import { RecordHistory } from "@/components/history/record-history";
import { RecordChips } from "@/components/records/record-chips";
import {
  FileQuestion,
  Link2,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "@/components/icons";
import { useTenantUser, useWorkspaceSections } from "@/components/providers/tenant-provider";
import { useNotifications } from "@/components/providers/notification-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { FormattedDate } from "@/components/ui/formatted-date";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { SectionLabel } from "@/components/ui/section-label";
import { StatusBadge } from "@/components/ui/status-badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useFetch } from "@/hooks/use-fetch";
import { usePermissions } from "@/hooks/use-permissions";
import { ApiError, fetchJson, errorMessage } from "@/lib/api-client";
import {
  ISSUES_PATH,
  ISSUE_COMMENT_MAX,
  ISSUE_RESOLUTION_MAX,
  displayStatus,
  formatIssueNumber,
  startEcoFromIssueHref,
  startProjectFromIssueHref,
  type IssueCustomField,
} from "@/lib/issues";
import { personName } from "@/lib/joined-person";
import { PERMISSIONS } from "@/lib/permissions";
import { issueIsClosed } from "@/lib/status-flows";
import { EditIssueDialog } from "../components/edit-issue-dialog";
import { IssueAttachments } from "../components/issue-attachments";
import { IssueSkeleton } from "../components/issue-skeleton";
import { LinkWorkDialog } from "../components/link-work-dialog";
import { LinkedWork } from "../components/linked-work";
import { SentenceDialog } from "../components/sentence-dialog";
import { TriageDialog } from "../components/triage-dialog";
import { issueUrl } from "../initial-requests";
import type { IssueComment, IssueDetail, IssueLink, IssueSummary } from "../types";

type OpenDialog = null | "resolve" | "wontFix" | "reopen" | "link" | "triage" | "edit";

/**
 * One issue: what was reported, who has it, the work that answers it, the
 * conversation, and everything that has happened to it.
 *
 * The page reads the same for everyone. What differs is what they can do.
 * The reporter corrects or withdraws their report while nobody has picked it
 * up, and reopens it if it was closed and is not done. Someone who manages
 * issues picks it up, hands it on, links the ECO or project that answers it,
 * and closes it with the sentence the reporter is sent.
 */
export function IssueView({
  issueId,
  severities,
  askCustomer,
  customFields,
}: {
  issueId: string;
  /** The workspace's severities. Empty hides the field. */
  severities: readonly string[];
  /** Whether the forms ask for a customer (workspace setting). */
  askCustomer: boolean;
  /** The workspace's own fields, by name (workspace setting). */
  customFields: readonly IssueCustomField[];
}) {
  const user = useTenantUser();
  const { can } = usePermissions();
  const sections = useWorkspaceSections();
  const router = useRouter();
  const [now] = useState(() => new Date());
  const { clearRef } = useNotifications();

  // Opening an issue reads what you were told about it, so Home's "Your
  // reports and requests" stops showing news you have now seen.
  useEffect(() => {
    void clearRef(issueId);
  }, [issueId, clearRef]);

  const {
    data: issue,
    loading,
    error,
    setData,
    refetch,
  } = useFetch<IssueDetail>(issueUrl(issueId));
  const [dialog, setDialog] = useState<OpenDialog>(null);
  /** The step in flight: "pickUp", "withdraw", or the id of a link being removed. */
  const [busy, setBusy] = useState<string | null>(null);
  // The history is read once by its own component. Changing its key after a
  // step reads it again, so the step just taken is on the page.
  const [historyKey, setHistoryKey] = useState(0);

  /** What a route answered with, laid over the issue on screen. */
  const merge = useCallback(
    (changes: Partial<IssueDetail>) => {
      setData((prev) => (prev ? { ...prev, ...changes } : prev));
      setHistoryKey((key) => key + 1);
    },
    [setData]
  );

  if (loading && !issue) return <IssueSkeleton />;
  if (error || !issue) {
    // Unknown, withdrawn, another workspace's, or not an id at all: the route
    // answers all of them the same way, and so does this.
    const gone = error instanceof ApiError && (error.status === 404 || error.status === 400);
    return (
      <PageContainer width="medium" className="mx-auto">
        <Card>
          {gone ? (
            <EmptyState
              icon={FileQuestion}
              title="Issue not found"
              description="This issue does not exist, was withdrawn, or belongs to another workspace."
              action={
                <Link
                  href={ISSUES_PATH}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Back to issues
                </Link>
              }
            />
          ) : (
            <CardContent className="space-y-3 py-8 text-center">
              <p className="text-sm text-destructive">
                {errorMessage(error ?? "Could not load this issue")}
              </p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Try again
              </Button>
            </CardContent>
          )}
        </Card>
      </PageContainer>
    );
  }

  const label = formatIssueNumber(issue.number);
  const closed = issueIsClosed(issue.status);
  // Worked out here from the links on screen, so linking or unlinking shows
  // at once: "In progress" is never a stored value.
  const display = displayStatus(
    issue.status,
    issue.links.map((link) => link.state)
  );
  const reporter = personName(issue.reporter) ?? "Someone";
  const owner = personName(issue.owner);
  const isReporter = issue.reporterId === user.id;
  const canManage = can(PERMISSIONS.ISSUE_MANAGE);
  // Offered on the rule each create route enforces, so neither button leads
  // to a refusal.
  const canStartEco = can(PERMISSIONS.ECO_CREATE);
  const canStartProject =
    sections.projects && can(PERMISSIONS.PROJECT_EDIT) && can(PERMISSIONS.PROJECT_VIEW);
  const statusUrl = `${issueUrl(issue.id)}/status`;

  async function pickUp() {
    if (!issue) return;
    // Shown at once, and put back on failure: only these three fields, since
    // a reply or a file may have landed in between.
    const before = { status: issue.status, ownerId: issue.ownerId, owner: issue.owner };
    setData((prev) =>
      prev
        ? { ...prev, status: "ACKNOWLEDGED", ownerId: user.id, owner: { fullName: user.fullName } }
        : prev
    );
    setBusy("pickUp");
    try {
      const saved = await fetchJson<IssueSummary>(statusUrl, {
        method: "POST",
        body: { to: "ACKNOWLEDGED" },
      });
      merge(saved);
      toast.success(`${label} is yours. ${reporter} has been told.`);
    } catch (err) {
      setData((prev) => (prev ? { ...prev, ...before } : prev));
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function closeAs(to: "RESOLVED" | "WONT_FIX", resolution: string): Promise<boolean> {
    try {
      const saved = await fetchJson<IssueSummary>(statusUrl, {
        method: "POST",
        body: { to, resolution },
      });
      merge(saved);
      toast.success(`${label} is closed. ${reporter} has been sent what you wrote.`);
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    }
  }

  async function reopen(reason: string): Promise<boolean> {
    if (!issue) return false;
    try {
      const result = await fetchJson<{ issue: IssueSummary; comment: IssueComment | null }>(
        `${issueUrl(issue.id)}/reopen`,
        { method: "POST", body: { reason } }
      );
      merge({
        ...result.issue,
        comments: result.comment ? [...issue.comments, result.comment] : issue.comments,
      });
      toast.success(`${label} is open again.`);
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    }
  }

  async function unlink(link: IssueLink) {
    if (!issue) return;
    if (!window.confirm("Unlink this from the issue? The work itself is not changed.")) return;
    setBusy(link.id);
    setData((prev) =>
      prev ? { ...prev, links: prev.links.filter((l) => l.id !== link.id) } : prev
    );
    try {
      await fetchJson(`${issueUrl(issue.id)}/links`, {
        method: "DELETE",
        body: { linkId: link.id },
      });
      setHistoryKey((key) => key + 1);
    } catch (err) {
      // Only this link goes back, wherever the list has got to since.
      setData((prev) =>
        prev && !prev.links.some((l) => l.id === link.id)
          ? { ...prev, links: [...prev.links, link] }
          : prev
      );
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function withdraw() {
    if (!issue) return;
    if (!window.confirm(`Withdraw ${label}? It stops showing in Issues.`)) return;
    setBusy("withdraw");
    try {
      await fetchJson(issueUrl(issue.id), { method: "DELETE" });
      toast.success(`${label} was withdrawn.`);
      router.push(ISSUES_PATH);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  }

  return (
    <PageContainer width="medium" className="mx-auto">
      <PageHeader
        title={issue.title}
        badge={<StatusBadge status={display} kind="issue" />}
        description={
          <>
            {label} · Reported by {reporter} on{" "}
            <FormattedDate date={issue.createdAt} variant="date" />
            {issue.customer ? ` · from ${issue.customer}` : ""}
          </>
        }
        actions={
          <>
            {canManage && issue.status === "OPEN" && (
              <Button size="sm" disabled={busy === "pickUp"} onClick={() => void pickUp()}>
                {busy === "pickUp" ? <Loader2 className="animate-spin" /> : null}
                Pick up
              </Button>
            )}
            {canManage && !closed && (
              <>
                {/* On a phone the header keeps one button beside the title
                    (Pick up, or Resolve once it is picked up), and the rest
                    go in a menu: three labelled buttons left the title a
                    column a word wide. */}
                <Button
                  size="sm"
                  variant={issue.status === "OPEN" ? "outline" : "default"}
                  className={issue.status === "OPEN" ? "max-sm:hidden" : undefined}
                  onClick={() => setDialog("resolve")}
                >
                  Resolve
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="max-sm:hidden"
                  onClick={() => setDialog("wontFix")}
                >
                  Won&apos;t fix
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="sm:hidden"
                        aria-label="More actions"
                      >
                        <MoreHorizontal />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end" className="w-auto min-w-40">
                    {issue.status === "OPEN" && (
                      <DropdownMenuItem onClick={() => setDialog("resolve")}>
                        Resolve
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => setDialog("wontFix")}>
                      Won&apos;t fix
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
            {closed && (isReporter || canManage) && (
              <Button size="sm" variant="outline" onClick={() => setDialog("reopen")}>
                <RotateCcw />
                Reopen
              </Button>
            )}
          </>
        }
      />

      <RecordChips refs={issue.about} />

      {closed && (
        <div role="status" className="space-y-1 rounded-card bg-fill p-4">
          <p className="text-sm font-semibold tracking-tight">
            {issue.status === "RESOLVED" ? "Resolved" : "Closed: won't fix"}
            {issue.closedAt && (
              <span className="font-normal text-muted-foreground">
                {" · "}
                <FormattedDate date={issue.closedAt} variant="date" />
                {owner ? ` by ${owner}` : ""}
              </span>
            )}
          </p>
          {issue.resolution && (
            <p className="text-sm wrap-anywhere whitespace-pre-wrap">{issue.resolution}</p>
          )}
        </div>
      )}

      <Card>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-3">
            <UserAvatar userId={issue.reporterId} name={reporter} className="mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm">
                <span className="font-semibold tracking-tight">{reporter}</span>
                <span className="text-muted-foreground">
                  {" reported"}
                  {issue.editedAt ? " · edited" : ""}
                </span>
              </p>
              <p className="text-sm wrap-anywhere whitespace-pre-wrap">{issue.body}</p>
            </div>
          </div>

          <IssueAttachments
            issueId={issue.id}
            attachments={issue.attachments}
            canAdd={!closed}
            currentUserId={user.id}
            onChange={(attachments) => merge({ attachments })}
          />

          {isReporter && issue.status === "OPEN" && (
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" size="sm" onClick={() => setDialog("edit")}>
                <Pencil />
                Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy === "withdraw"}
                onClick={() => void withdraw()}
              >
                <Trash2 />
                Withdraw
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-4">
          <SectionLabel
            trailing={
              canManage && !closed ? (
                <Button variant="ghost" size="sm" onClick={() => setDialog("triage")}>
                  Change
                </Button>
              ) : undefined
            }
          >
            Who has it
          </SectionLabel>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">Owner</dt>
              <dd className="flex items-center gap-2">
                {issue.ownerId && owner ? (
                  <>
                    <UserAvatar
                      userId={issue.ownerId}
                      name={owner}
                      size="sm"
                      fallbackClassName="text-2xs"
                    />
                    <span className="truncate">{owner}</span>
                  </>
                ) : (
                  <span className="text-muted-foreground">Nobody yet</span>
                )}
              </dd>
            </div>
            {(askCustomer || issue.customer) && (
              <div className="space-y-1">
                <dt className="text-xs text-muted-foreground">Customer</dt>
                <dd className={issue.customer ? "truncate" : "text-muted-foreground"}>
                  {issue.customer ?? "Not given"}
                </dd>
              </div>
            )}
            {(severities.length > 0 || issue.severity) && (
              <div className="space-y-1">
                <dt className="text-xs text-muted-foreground">Severity</dt>
                <dd className={issue.severity ? undefined : "text-muted-foreground"}>
                  {issue.severity ?? "Not set"}
                </dd>
              </div>
            )}
            {customFields.map((field) => {
              const value = issue[field.key];
              return (
                <div key={field.key} className="space-y-1">
                  <dt className="truncate text-xs text-muted-foreground">{field.label}</dt>
                  <dd className={value ? "truncate" : "text-muted-foreground"}>
                    {value || "Not given"}
                  </dd>
                </div>
              );
            })}
          </dl>

          <SectionLabel
            trailing={
              canManage && !closed ? (
                <Button variant="ghost" size="sm" onClick={() => setDialog("link")}>
                  <Link2 />
                  Link work
                </Button>
              ) : undefined
            }
          >
            Work that answers this
          </SectionLabel>
          <LinkedWork
            links={issue.links}
            canUnlink={canManage && !closed}
            busyId={busy}
            onUnlink={(link) => void unlink(link)}
          />
          {canManage && !closed && (canStartEco || canStartProject) && (
            // The record's own form opens, filled in from this issue, and
            // links back here when it is saved. The issue stays open.
            <div className="flex flex-wrap gap-2">
              {canStartEco && (
                <Link
                  href={startEcoFromIssueHref(issue.id)}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <Plus />
                  Start an ECO
                </Link>
              )}
              {canStartProject && (
                <Link
                  href={startProjectFromIssueHref(issue.id)}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <Plus />
                  Start a project
                </Link>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <section className="space-y-2">
        <SectionLabel>Replies</SectionLabel>
        <CommentThread
          threadId={issue.id}
          commentsUrl={`${issueUrl(issue.id)}/comments`}
          comments={issue.comments}
          currentUserId={user.id}
          currentUserName={user.fullName}
          isAdmin={can("*")}
          replyOpen
          defaultExpanded
          now={now}
          maxLength={ISSUE_COMMENT_MAX}
          tellsWhom="The reporter, the owner and everyone in this thread are told"
          closed={closed}
          onChange={(comments) => setData((prev) => (prev ? { ...prev, comments } : prev))}
        />
        {closed && (
          <p className="text-xs text-muted-foreground">
            This issue is closed. Reopen it to add to it.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <SectionLabel>History</SectionLabel>
        <Card>
          <CardContent>
            <RecordHistory key={historyKey} url={`${issueUrl(issue.id)}/history`} />
          </CardContent>
        </Card>
      </section>

      <SentenceDialog
        open={dialog === "resolve"}
        onOpenChange={(open) => setDialog(open ? "resolve" : null)}
        title={`Resolve ${label}`}
        description={`${reporter} is sent what you write here, so say what was done in words they can pass on.`}
        label="What was done"
        placeholder="e.g., The weld spec changed in ECO-0012. Units built from January have the new bracket."
        submitLabel="Resolve"
        maxLength={ISSUE_RESOLUTION_MAX}
        onSubmit={(text) => closeAs("RESOLVED", text)}
      />
      <SentenceDialog
        open={dialog === "wontFix"}
        onOpenChange={(open) => setDialog(open ? "wontFix" : null)}
        title={`Close ${label}: won't fix`}
        description={`${reporter} is sent what you write here, so say why in words they can pass on.`}
        label="Why it will not be fixed"
        submitLabel="Close it"
        maxLength={ISSUE_RESOLUTION_MAX}
        onSubmit={(text) => closeAs("WONT_FIX", text)}
      />
      <SentenceDialog
        open={dialog === "reopen"}
        onOpenChange={(open) => setDialog(open ? "reopen" : null)}
        title={`Reopen ${label}`}
        description="It goes back to its owner, with your reason as a reply in the thread."
        label="Why it is not done"
        submitLabel="Reopen"
        maxLength={ISSUE_COMMENT_MAX}
        onSubmit={reopen}
      />
      <LinkWorkDialog
        issueId={issue.id}
        linked={issue.links}
        canLinkProjects={sections.projects && can(PERMISSIONS.PROJECT_VIEW)}
        open={dialog === "link"}
        onOpenChange={(open) => setDialog(open ? "link" : null)}
        onLinked={merge}
      />
      {dialog === "triage" && (
        <TriageDialog
          issue={issue}
          severities={severities}
          askCustomer={askCustomer}
          customFields={customFields}
          open
          onOpenChange={(open) => setDialog(open ? "triage" : null)}
          onSaved={merge}
        />
      )}
      {dialog === "edit" && (
        <EditIssueDialog
          issue={issue}
          askCustomer={askCustomer}
          customFields={customFields}
          open
          onOpenChange={(open) => setDialog(open ? "edit" : null)}
          onSaved={merge}
        />
      )}
    </PageContainer>
  );
}
