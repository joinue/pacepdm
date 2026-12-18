"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";

import { useEffect, useState } from "react";
import { useOpenOnQuery } from "@/hooks/use-open-on-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { IssuesIcon, Loader2, Plus } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { EmptyState } from "@/components/ui/empty-state";
import { FormattedDate } from "@/components/ui/formatted-date";
import { PageContainer } from "@/components/ui/page-container";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import {
  ISSUE_TABS,
  formatIssueNumber,
  isIssueTab,
  issueHref,
  waitingLabel,
  type IssueTab,
  type IssueCustomField,
} from "@/lib/issues";
import { personName } from "@/lib/joined-person";
import { issueIsClosed } from "@/lib/status-flows";
import { IssueListSkeleton } from "./components/issue-list-skeleton";
import { ReportIssueDialog } from "./components/report-issue-dialog";
import { ISSUE_COUNTS_URL, TAB_PARAM, issueSearchUrl, issuesUrl } from "./initial-requests";
import type { IssueCounts, IssueList, IssueSummary } from "./types";

/**
 * Issues: problems and customer complaints reported to engineering, and what
 * was done about them.
 *
 * Updates carries what engineering changed out to everyone else; this is the
 * way back in. Anyone can report one and read them all. What the list is for
 * depends on who is looking: for engineering it is a queue, oldest first; for
 * everyone else it is where to find out what happened to what they raised.
 *
 * One column at reading width, like Updates: a row is a title and a line
 * about it.
 */
export function IssuesView({
  initialTab,
  severities,
  askCustomer,
  customFields,
}: {
  /** The tab the page chose, or `?tab=` asked for. */
  initialTab: IssueTab;
  /** The workspace's severities, for the report dialog. Empty hides the field. */
  severities: readonly string[];
  /** Whether the report dialog asks for a customer (workspace setting). */
  askCustomer: boolean;
  /** The workspace's own fields, for the report dialog. */
  customFields: readonly IssueCustomField[];
}) {
  const router = useRouter();
  const [now] = useState(() => new Date());
  const [reporting, setReporting] = useState(false);
  // `/issues?report=1`, from Start something on Home, opens Report an issue.
  useOpenOnQuery("report", () => setReporting(true));

  // The tab lives in the address so it can be linked to, written with
  // `replaceState`: a router navigation would re-render the page on the
  // server for a filter the client already holds.
  const [tab, setTab] = useState<IssueTab>(initialTab);

  // A search covers every issue, open or closed, so the tabs step aside while
  // one is typed. Sent a moment after the typing stops, not on each key.
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setQuery(searchText.trim()), 250);
    return () => clearTimeout(id);
  }, [searchText]);
  const searching = query.length > 0;
  const listUrl = (offset = 0) =>
    searching ? issueSearchUrl(query, offset) : issuesUrl(tab, offset);

  const { data, loading, error, refetch } = useFetch<IssueList>(listUrl());
  const { data: counts } = useFetch<IssueCounts>(ISSUE_COUNTS_URL);

  // Pages after the first, for the list (tab or search) they were loaded on.
  const [older, setOlder] = useState<{ url: string; list: IssueList } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const more = older?.url === listUrl() ? older.list : null;

  const issues = [...(data?.issues ?? []), ...(more?.issues ?? [])];
  const hasMore = more ? more.hasMore : (data?.hasMore ?? false);

  function showTab(next: IssueTab) {
    setTab(next);
    setOlder(null);
    const url = new URL(window.location.href);
    url.searchParams.set(TAB_PARAM, next);
    // Null, not Next's own state: handed its own, Next takes the call for one
    // of its own and puts the old address back (see takeIssueParam).
    window.history.replaceState(null, "", url);
  }

  async function showMore() {
    setLoadingMore(true);
    try {
      const page = await fetchJson<IssueList>(listUrl(issues.length));
      setOlder({
        url: listUrl(),
        list: { issues: [...(more?.issues ?? []), ...page.issues], hasMore: page.hasMore },
      });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  const info = ISSUE_TABS.find((t) => t.value === tab) ?? ISSUE_TABS[0];
  const reportButton = (
    <HeaderAction
      icon={Plus}
      label="Report an issue"
      shortLabel="Report"
      onClick={() => setReporting(true)}
    />
  );

  return (
    <PageContainer width="medium" className="mx-auto">
      <PageHeader
        help={<HelpButton article="changes-and-approvals/issues" label="How issues work" />}
        title="Issues"
        description="Problems and customer complaints reported to engineering, and what was done about them."
        actions={reportButton}
      />

      <DataToolbar
        search={{
          value: searchText,
          onChange: setSearchText,
          // The first issue field is named in it, since that is the one a
          // workspace set up to look issues up by.
          placeholder: `Number, title or ${customFields[0]?.label.toLowerCase() ?? "customer"}`,
          label: "Search every issue",
        }}
      />

      {/* Five tabs side by side from a tablet up. On a phone they do not fit
          on a line, and the same choice is a menu. */}
      {searching ? (
        <p className="text-sm text-muted-foreground">
          Every issue, open or closed, matching &ldquo;{query}&rdquo;
        </p>
      ) : (
        <>
          <Tabs
            value={tab}
            onValueChange={(next) => isIssueTab(next) && showTab(next)}
            className="hidden sm:flex"
          >
            <TabsList className="w-full">
              {ISSUE_TABS.map((t) => (
                <TabsTrigger key={t.value} value={t.value}>
                  {t.label}
                  {counts && counts[t.value] > 0 && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {counts[t.value]}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="sm:hidden">
            <Select value={tab} onValueChange={(next) => isIssueTab(next) && showTab(next)}>
              <SelectTrigger aria-label="Which issues" className="w-56 max-w-full">
                <SelectValue>
                  {(v) => ISSUE_TABS.find((t) => t.value === v)?.label ?? info.label}
                </SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} align="start">
                {ISSUE_TABS.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                    {counts && counts[t.value] > 0 ? ` (${counts[t.value]})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </>
      )}

      {/* The rows sit on the page itself, as every list does: a card around
          them was a third layer that added an edge and nothing else
          (docs/decisions/ios-design.md). */}
      {loading ? (
        <IssueListSkeleton rows={6} />
      ) : error ? (
        <div className="space-y-3 py-8 text-center">
          <p className="text-sm text-destructive">{errorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : issues.length === 0 && searching ? (
        <EmptyState
          icon={IssuesIcon}
          title="No issue matches that"
          description={`Searched the number, title, customer${customFields.map((field) => `, ${field.label.toLowerCase()}`).join("")} of every issue.`}
        />
      ) : issues.length === 0 ? (
        <EmptyState
          icon={IssuesIcon}
          title={info.empty}
          description={
            tab === "new"
              ? "A reported issue waits here until someone picks it up."
              : tab === "reported"
                ? "Report one and this is where you follow what happens to it."
                : undefined
          }
          // The header's Report button serves every tab, so it stays there
          // rather than appearing twice on this one.
          help={
            <HelpArticleLink article="changes-and-approvals/issues">
              How issues work
            </HelpArticleLink>
          }
        />
      ) : (
        <div className="space-y-3">
          <div className="divide-y">
            {issues.map((issue) => (
              <IssueRow
                key={issue.id}
                issue={issue}
                now={now}
                matched={searching ? matchedFields(issue, customFields, query) : []}
              />
            ))}
          </div>
          {hasMore && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                size="sm"
                disabled={loadingMore}
                onClick={() => void showMore()}
              >
                {loadingMore ? <Loader2 className="animate-spin" /> : null}
                Show more
              </Button>
            </div>
          )}
        </div>
      )}

      <ReportIssueDialog
        open={reporting}
        onOpenChange={setReporting}
        severities={severities}
        askCustomer={askCustomer}
        customFields={customFields}
        onReported={(issue) => {
          toast.success(`${formatIssueNumber(issue.number)} reported. Engineering has been told.`);
          // Onto the issue itself: where the reporter adds a photo they
          // forgot, and where they will come back to see what happened.
          router.push(issueHref(issue.id));
        }}
      />
    </PageContainer>
  );
}

/** One issue in the list: what it is, who it is from, how long it has waited, where it stands. */
/**
 * The issue fields a search found its term in, labelled: a row that matched
 * on its serial number says so, or nothing on it explains why it is there.
 */
function matchedFields(
  issue: IssueSummary,
  fields: readonly IssueCustomField[],
  query: string
): string[] {
  const term = query.toLowerCase();
  return fields.flatMap((field) => {
    const value = issue[field.key];
    return value && value.toLowerCase().includes(term) ? [`${field.label}: ${value}`] : [];
  });
}

function IssueRow({
  issue,
  now,
  matched,
}: {
  issue: IssueSummary;
  now: Date;
  /** "Serial number: SN-0042", for each field a search matched. */
  matched: string[];
}) {
  const reporter = personName(issue.reporter) ?? "Someone";
  const owner = personName(issue.owner);
  // The part it is about leads the line: it is what an engineer scans for.
  const part = issue.about?.find((ref) => ref.kind === "part")?.label ?? null;

  return (
    <Link
      href={issueHref(issue.id)}
      // The text lines up with the page title; the hover fill runs a little
      // past it, as it does on the ECO and approvals rows.
      className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors outline-none hover:bg-fill focus-visible:ring-4 focus-visible:ring-focus-ring focus-visible:ring-inset"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
            {formatIssueNumber(issue.number)}
          </span>
          <span className="truncate text-sm font-semibold tracking-tight">{issue.title}</span>
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {matched.map((text) => `${text} · `).join("")}
          {part ? `${part} · ` : ""}
          {issue.customer ? `${issue.customer} · ` : ""}
          Reported by {reporter}
          {" · "}
          {issue.status === "OPEN" ? (
            waitingLabel(issue.createdAt, now)
          ) : issueIsClosed(issue.status) && issue.closedAt ? (
            <>
              Closed <FormattedDate date={issue.closedAt} variant="date" />
            </>
          ) : (
            <FormattedDate date={issue.createdAt} variant="date" />
          )}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {issue.severity && <Badge variant="outline">{issue.severity}</Badge>}
        <StatusBadge status={issue.display} kind="issue" />
        {issue.ownerId && owner && (
          <UserAvatar
            userId={issue.ownerId}
            name={owner}
            size="sm"
            className="hidden sm:flex"
            fallbackClassName="text-2xs"
          />
        )}
      </div>
    </Link>
  );
}
