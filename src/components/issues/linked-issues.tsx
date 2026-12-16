"use client";

import Link from "next/link";
import { useWorkspaceSections } from "@/components/providers/tenant-provider";
import { SectionLabel } from "@/components/ui/section-label";
import { StatusBadge } from "@/components/ui/status-badge";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage } from "@/lib/api-client";
import { formatIssueNumber, issueHref, type IssueDisplayStatus } from "@/lib/issues";

interface LinkedIssue {
  id: string;
  number: number;
  title: string;
  display: IssueDisplayStatus;
}

/**
 * The issues an ECO or a project answers, on that record's own page: so the
 * engineer doing the work can see it came from a customer, and open what the
 * customer said.
 *
 * It is handed the address to ask (`/api/issues?eco=<id>` or
 * `?project=<id>`), which sits under the Issues section. In a workspace that
 * has switched Issues off nothing is asked and nothing is drawn; a record
 * that answers no issue draws nothing either.
 */
export function LinkedIssues({
  url,
  heading = "Issues this answers",
  className,
}: {
  url: string;
  heading?: string;
  className?: string;
}) {
  const sections = useWorkspaceSections();
  const { data, error } = useFetch<{ issues: LinkedIssue[] }>(sections.issues ? url : null);
  const issues = data?.issues ?? [];

  if (!sections.issues) return null;
  if (error) {
    return (
      <p className="text-xs text-destructive">
        Could not load the issues this answers: {errorMessage(error)}
      </p>
    );
  }
  if (issues.length === 0) return null;

  return (
    <section className={className ?? "space-y-2"}>
      <SectionLabel as="h3">{heading}</SectionLabel>
      <ul className="space-y-1.5">
        {issues.map((issue) => (
          <li key={issue.id}>
            <Link
              href={issueHref(issue.id)}
              className="flex items-center gap-2 rounded-control bg-fill px-3 py-2 text-sm transition-colors outline-none hover:bg-fill-hover focus-visible:ring-4 focus-visible:ring-focus-ring"
            >
              <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                {formatIssueNumber(issue.number)}
              </span>
              <span className="min-w-0 flex-1 truncate">{issue.title}</span>
              <StatusBadge status={issue.display} kind="issue" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
