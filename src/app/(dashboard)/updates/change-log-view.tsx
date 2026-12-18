"use client";
import { useClock } from "@/components/providers/time-zone-provider";
import { HelpButton } from "@/components/help/help-button";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ProjectsIcon, UpdatesIcon, X } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useFetch } from "@/hooks/use-fetch";
import { usePermissions } from "@/hooks/use-permissions";
import { useRealtimeTable } from "@/hooks/use-realtime-table";
import { useRealtimeEchoGuard } from "@/hooks/use-realtime-echo-guard";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { errorMessage } from "@/lib/api-client";
import { CHANGE_LOG_CATEGORIES, PROJECT_FILTER_PARAM, categoryLabel } from "@/lib/change-log";
import { PERMISSIONS } from "@/lib/permissions";
import { PROJECT_OPTIONS_URL, projectHref } from "@/lib/projects";
import { Composer } from "./composer";
import { ChangeLogFeedSkeleton } from "./feed-skeleton";
import { byDay } from "@/lib/feed-format";
import { changeLogUrl } from "./initial-requests";
import { PostItem } from "./post-item";
import type { Feed, Post, ProjectRef } from "./types";

/**
 * Updates: what engineering changed, told to the rest of the company.
 *
 * A feed rather than a document because the unit is one change, told once,
 * and because "who has seen this" only means something per post. Nothing here
 * approves anything — see the route for why that matters.
 *
 * One column at reading width: a post is a few sentences, and a line of text
 * the width of the dashboard is a line nobody reads to the end.
 */

/** The time, refreshed each minute while the tab is looked at, so "5m" does not go stale. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") setNow(new Date());
    };
    const timer = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

export function ChangeLogView({
  initialProjectId = null,
  focusId = null,
}: {
  /** `?project=<id>`: the feed opens narrowed to one project. */
  initialProjectId?: string | null;
  /**
   * `?post=<id>`: the post a notification about a reply linked to. Read by
   * the page, so it arrives with the first render rather than after it.
   */
  focusId?: string | null;
}) {
  const { can } = usePermissions();
  const canPost = can(PERMISSIONS.CHANGELOG_POST);
  const isAdmin = can("*");
  const user = useTenantUser();
  const now = useNow();
  // The day headings are the reader's days (docs/plans/timezones.md).
  const clock = useClock() ?? {};

  // The project the feed is narrowed to. It lives in the address
  // (`?project=<id>`) so it can be linked to, and is written there with
  // `replaceState`: a router navigation would re-render the page on the
  // server for a filter the client already holds.
  const [projectId, setProjectId] = useState<string | null>(initialProjectId);
  // The project as the post that was clicked named it, so the heading can
  // say which before the narrowed feed has arrived.
  const [clicked, setClicked] = useState<ProjectRef | null>(null);

  const { data, loading, error, setData, refetch } = useFetch<Feed>(changeLogUrl(projectId));
  const posts = useMemo(() => data?.posts ?? [], [data]);

  // Saying which project a post is about: for someone who can post and can
  // see the board.
  const canLink = canPost && can(PERMISSIONS.PROJECT_VIEW);
  // The list of projects is fetched when someone starts writing or editing,
  // not for everyone who came to read.
  const [wantProjects, setWantProjects] = useState(false);
  const { data: options } = useFetch<{ projects: ProjectRef[] }>(
    wantProjects && canLink ? PROJECT_OPTIONS_URL : null
  );
  const needProjects = useCallback(() => setWantProjects(true), []);

  const [category, setCategory] = useState<string>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);

  const { markLocalWrite, isEcho } = useRealtimeEchoGuard();
  const onRemoteChange = () => {
    if (isEcho()) return;
    void refetch();
  };
  useRealtimeTable({
    table: "change_log_posts",
    filter: `tenantId=eq.${user.tenantId}`,
    onChange: onRemoteChange,
  });
  useRealtimeTable({
    table: "change_log_comments",
    filter: `tenantId=eq.${user.tenantId}`,
    onChange: onRemoteChange,
  });

  // Bring the post a notification linked to into view, once it is drawn.
  useEffect(() => {
    if (!focusId || loading) return;
    document.getElementById(`post-${focusId}`)?.scrollIntoView({ block: "center" });
  }, [focusId, loading]);

  function showProject(project: ProjectRef | null) {
    setProjectId(project?.id ?? null);
    setClicked(project);
    const url = new URL(window.location.href);
    if (project) url.searchParams.set(PROJECT_FILTER_PARAM, project.id);
    else url.searchParams.delete(PROJECT_FILTER_PARAM);
    window.history.replaceState(window.history.state, "", url);
  }

  // The project being shown, by name: from the feed once it has answered for
  // this project, from the post that was clicked until then.
  const about = !projectId
    ? null
    : data?.project?.id === projectId
      ? data.project
      : clicked?.id === projectId
        ? clicked
        : null;

  const shown = useMemo(
    () =>
      posts.filter(
        (post) =>
          // Narrowed at once from what is already here; the server's answer
          // for the project replaces it a moment later.
          (!projectId || post.projectId === projectId) &&
          (category === "all" || post.category === category) &&
          (!unreadOnly || !post.readByMe)
      ),
    [posts, projectId, category, unreadOnly]
  );
  const unread = posts.filter((post) => !post.readByMe).length;

  const patchPost = useCallback(
    (id: string, patch: Partial<Post>) =>
      setData((prev) =>
        prev
          ? { ...prev, posts: prev.posts.map((p) => (p.id === id ? { ...p, ...patch } : p)) }
          : prev
      ),
    [setData]
  );
  const removePost = useCallback(
    (id: string) =>
      setData((prev) => (prev ? { ...prev, posts: prev.posts.filter((p) => p.id !== id) } : prev)),
    [setData]
  );

  const nothing = emptyMessage({ about, category, unreadOnly, canPost });

  return (
    <PageContainer width="narrow" className="mx-auto">
      <PageHeader
        help={<HelpButton article="projects/the-updates-feed" label="How the Updates feed works" />}
        title="Updates"
        description="What engineering changed, who needs to know, and who has seen it."
      />

      {canPost && (
        <Composer
          me={user}
          canLink={canLink}
          projects={options?.projects ?? null}
          defaultProject={about}
          onNeedProjects={needProjects}
          onPosted={() => {
            markLocalWrite();
            void refetch();
          }}
        />
      )}

      <div className="space-y-3">
        {projectId && (
          <div className="flex flex-wrap items-center gap-2 rounded-control bg-primary-tint px-3 py-2">
            <ProjectsIcon className="size-4 shrink-0 text-primary" />
            <p className="min-w-0 flex-1 truncate text-sm">
              <span className="text-muted-foreground">Updates about </span>
              <span className="font-semibold">{about?.name ?? "this project"}</span>
            </p>
            <Link
              href={projectHref(projectId)}
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Open project
              <ArrowUpRight />
            </Link>
            <Button variant="ghost" size="sm" onClick={() => showProject(null)}>
              <X />
              All updates
            </Button>
          </div>
        )}

        <div className="flex items-center gap-2">
          {/* Six kinds side by side from a tablet up. On a phone they do not
              fit on a line, and the same choice is a menu. */}
          <Tabs
            value={category}
            onValueChange={(next) => next && setCategory(String(next))}
            className="hidden min-w-0 flex-1 sm:flex"
          >
            <TabsList className="w-full">
              <TabsTrigger value="all">All</TabsTrigger>
              {CHANGE_LOG_CATEGORIES.map((c) => (
                <TabsTrigger key={c.value} value={c.value}>
                  {c.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="min-w-0 flex-1 sm:hidden">
            <Select value={category} onValueChange={(next) => setCategory(next ?? "all")}>
              <SelectTrigger aria-label="Kind of change" className="w-48 max-w-full">
                <SelectValue>
                  {(v) => (v === "all" ? "All updates" : categoryLabel(String(v)))}
                </SelectValue>
              </SelectTrigger>
              {/* Menu-style: aligned to the trigger, not to the selected item,
                  which opened the list upwards whenever a later one was chosen. */}
              <SelectContent alignItemWithTrigger={false} align="start">
                <SelectItem value="all">All updates</SelectItem>
                {CHANGE_LOG_CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {(unread > 0 || unreadOnly) && (
            <Button
              variant={unreadOnly ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly((was) => !was)}
            >
              Unread
              <Badge variant="info">{unread}</Badge>
            </Button>
          )}
        </div>
      </div>

      {/* First load only. `useFetch` reports every refetch as loading — a
          realtime echo, your own post — and the feed used to blank to bars
          for each of them. */}
      {loading && !data ? (
        <ChangeLogFeedSkeleton />
      ) : error ? (
        <Card>
          <CardContent className="space-y-3 py-8 text-center">
            <p className="text-sm text-destructive">{errorMessage(error)}</p>
            {projectId && (
              <Button variant="outline" size="sm" onClick={() => showProject(null)}>
                Show all updates
              </Button>
            )}
          </CardContent>
        </Card>
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState icon={UpdatesIcon} title={nothing.title} description={nothing.description} />
        </Card>
      ) : (
        <div className="space-y-6">
          {byDay(shown, now, clock).map(({ day, items }) => (
            <section key={day} className="space-y-3">
              <h2 className="px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {day}
              </h2>
              {items.map((post) => (
                <PostItem
                  key={post.id}
                  post={post}
                  me={user}
                  isAdmin={isAdmin}
                  canLink={canLink}
                  projects={options?.projects ?? null}
                  focused={post.id === focusId}
                  now={now}
                  onNeedProjects={needProjects}
                  onFilterProject={showProject}
                  onPatch={patchPost}
                  onRemoved={removePost}
                  onLocalWrite={markLocalWrite}
                />
              ))}
            </section>
          ))}
        </div>
      )}
    </PageContainer>
  );
}

/** What an empty feed says, for the reason it is empty. */
function emptyMessage({
  about,
  category,
  unreadOnly,
  canPost,
}: {
  about: ProjectRef | null;
  category: string;
  unreadOnly: boolean;
  canPost: boolean;
}): { title: string; description: string } {
  if (unreadOnly) {
    return { title: "You are all caught up", description: "Nothing here is waiting to be read." };
  }
  if (category !== "all") {
    return {
      title: "Nothing in that category",
      description: about
        ? `No update of that kind names ${about.name}.`
        : "Choose All to see every update.",
    };
  }
  if (about) {
    return {
      title: `Nothing posted about ${about.name} yet`,
      description: canPost
        ? "Post an update and choose this project, and it shows here."
        : "When engineering posts an update about it, it appears here.",
    };
  }
  return {
    title: "Nothing posted yet",
    description: canPost
      ? "Post the next change that sales should hear about before a customer asks."
      : "When engineering posts a change, it appears here.",
  };
}
