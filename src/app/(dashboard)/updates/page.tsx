import { requireWorkspaceSection } from "@/lib/workspace-sections-server";
import { POST_FOCUS_PARAM, PROJECT_FILTER_PARAM } from "@/lib/change-log";
import { preloadFetches } from "@/lib/preload-fetches";
import { ChangeLogView } from "./change-log-view";
import { changeLogUrl } from "./initial-requests";

export const metadata = { title: "Updates" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * /updates — the feed. `?project=<id>` opens it narrowed to one project,
 * which is how a project's card links to what has been said about it. The
 * filter is read here so the request the page starts from the document is the
 * one the view makes. `?post=<id>` is the post a notification about a reply
 * links to; the feed brings it into view.
 */
export default async function ChangeLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireWorkspaceSection("changeLog");
  const params = await searchParams;
  const id = (value: string | string[] | undefined) =>
    typeof value === "string" && UUID.test(value) ? value : null;
  const projectId = id(params[PROJECT_FILTER_PARAM]);
  preloadFetches([changeLogUrl(projectId)]);
  return <ChangeLogView initialProjectId={projectId} focusId={id(params[POST_FOCUS_PARAM])} />;
}
