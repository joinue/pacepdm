import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/empty-state";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { SectionLabel } from "@/components/ui/section-label";
import { getSession } from "@/lib/auth";
import { getServiceClient } from "@/lib/db";
import { serverEnv } from "@/lib/env";
import { buildHelpSignalReport, type HelpSignalRow } from "@/lib/help/signal-report";
import { selectAll } from "@/lib/paged-query";

/**
 * /operator/help: what help readers reported, for the people who write the
 * help. Not a workspace admin page: it reads `help_signals`, which belongs to
 * no workspace and records no one (migration 087). Only the sign-in emails in
 * PACE_OPERATOR_EMAILS can open it; to everyone else it does not exist.
 */

const DAYS = 90;

export const metadata = { title: "Help feedback | PACE PDM" };

async function readSignals(): Promise<HelpSignalRow[] | "missing"> {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  try {
    return await selectAll<HelpSignalRow>((from, to) =>
      getServiceClient()
        .from("help_signals")
        .select('kind, articleRef, searchText, note, "createdAt"')
        .gte("createdAt", since)
        .order("createdAt", { ascending: false })
        .range(from, to)
    );
  } catch (error) {
    // Before migration 087 is pasted the table is not there.
    const code = (error as { code?: string }).code;
    if (code === "42P01" || code === "PGRST205") return "missing";
    throw error;
  }
}

function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default async function OperatorHelpPage() {
  const user = await getSession();
  const email = user?.email?.toLowerCase();
  if (!email || !serverEnv.operatorEmails.includes(email)) notFound();

  const signals = await readSignals();
  const header = (
    <PageHeader
      title="Help feedback"
      description={`What readers of the help center told us in the last ${DAYS} days. No names, workspaces or addresses are recorded.`}
    />
  );

  if (signals === "missing") {
    return (
      <PageContainer width="medium">
        {header}
        <EmptyState
          title="Nothing to read yet"
          description="The help_signals table is not in the database. Paste migration 087 into the Supabase SQL editor."
        />
      </PageContainer>
    );
  }

  const { articles, searches } = buildHelpSignalReport(signals);

  return (
    <PageContainer width="medium">
      {header}

      <section className="space-y-3">
        <SectionLabel
          trailing={<span className="text-xs text-muted-foreground">{articles.length}</span>}
        >
          Articles
        </SectionLabel>
        {articles.length === 0 ? (
          <EmptyState
            title="No answers yet"
            description="Nobody has answered “Was this helpful?”."
          />
        ) : (
          <ul className="divide-y divide-border rounded-xl bg-card">
            {articles.map((article) => (
              <li key={article.ref} className="space-y-2 px-4 py-3">
                <div className="flex items-baseline justify-between gap-4">
                  {article.href ? (
                    <a
                      href={article.href}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium hover:underline"
                    >
                      {article.title}
                    </a>
                  ) : (
                    <span className="font-medium text-muted-foreground">
                      {article.title} (removed)
                    </span>
                  )}
                  <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                    <span className={article.notHelpful ? "text-destructive" : undefined}>
                      {article.notHelpful} no
                    </span>
                    {" · "}
                    {article.helpful} yes
                  </span>
                </div>
                {article.notes.length > 0 ? (
                  <ul className="space-y-1.5">
                    {article.notes.map((note, i) => (
                      <li key={i} className="text-sm text-muted-foreground">
                        <span className="text-foreground">{note.text}</span>
                        <span className="ml-2 text-xs">{formatDay(note.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <SectionLabel
          trailing={<span className="text-xs text-muted-foreground">{searches.length}</span>}
        >
          Searches that found nothing
        </SectionLabel>
        {searches.length === 0 ? (
          <EmptyState title="None yet" description="Every search so far found an article." />
        ) : (
          <ul className="divide-y divide-border rounded-xl bg-card">
            {searches.map((search) => (
              <li
                key={search.text}
                className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-sm"
              >
                <span className="min-w-0 break-words">{search.text}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {search.count}× · last {formatDay(search.lastAskedAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageContainer>
  );
}
