"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  Check,
  FileSpreadsheet,
  FileText,
  Image,
  Link2,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  ProjectsIcon,
  Trash2,
} from "@/components/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { ImageViewer } from "@/components/ui/image-viewer";
import { Textarea } from "@/components/ui/textarea";
import { AvatarGroup } from "@/components/ui/avatar";
import { UserAvatar } from "@/components/ui/user-avatar";
import { fetchJson, errorMessage } from "@/lib/api-client";
import {
  POST_MAX_LENGTH,
  PREVIEW_PIXELS,
  attachmentHref,
  attachmentPreviewHref,
  isPicture,
  updatesPostHref,
} from "@/lib/change-log";
import { cn } from "@/lib/utils";
import { CommentThread } from "@/components/feed/comment-thread";
import { PostTime } from "@/components/feed/feed-parts";
import { RecordChips } from "@/components/records/record-chips";
import { fileKind, fileSize } from "@/lib/feed-format";
import { personName } from "@/lib/joined-person";
import { CategoryMark, PostBody } from "./post-parts";
import { AttachmentPictures } from "@/components/feed/attachment-pictures";
import { ProjectPicker } from "./project-picker";
import type { Post, ProjectRef } from "./types";

const FILE_ICON = { image: Image, sheet: FileSpreadsheet, document: FileText } as const;

/**
 * One post: who said it and when, what kind of change and which project, the
 * words, what is attached, who has read it, and the conversation under it.
 *
 * It owns what only it needs — whether it is being edited, whether its reply
 * box is open — and reports everything that changes the post to the feed,
 * which holds the list.
 */
export function PostItem({
  post,
  me,
  isAdmin,
  canLink,
  projects,
  focused,
  now,
  onNeedProjects,
  onFilterProject,
  onPatch,
  onRemoved,
  onLocalWrite,
}: {
  post: Post;
  me: { id: string; fullName: string };
  isAdmin: boolean;
  /** Whether this person can say which project a post is about. */
  canLink: boolean;
  projects: readonly ProjectRef[] | null;
  /** The post a notification linked to: ringed, with its whole thread showing. */
  focused: boolean;
  now: Date;
  onNeedProjects: () => void;
  /** Narrow the feed to a project's posts. */
  onFilterProject: (project: ProjectRef) => void;
  onPatch: (id: string, patch: Partial<Post>) => void;
  onRemoved: (id: string) => void;
  /** Tell the realtime echo guard that the next change on the table is ours. */
  onLocalWrite: () => void;
}) {
  const [editing, setEditing] = useState<{ body: string; projectId: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  // The picture that is open in the viewer, and the ones that would not load.
  const [openPicture, setOpenPicture] = useState<string | null>(null);
  const [broken, setBroken] = useState<readonly string[]>([]);

  // Pictures are shown in the post; everything else, and a picture that
  // would not load, is listed by name.
  const pictures = post.attachments.filter(
    (file) => isPicture(file.fileName) && !broken.includes(file.id)
  );
  const listed = post.attachments.filter((file) => !pictures.includes(file));

  const author = personName(post.author) ?? "Someone";
  const own = post.authorId === me.id;
  const replies = post.comments.length;

  async function markRead() {
    if (post.readByMe) return;
    onLocalWrite();
    onPatch(post.id, {
      readByMe: true,
      readBy: [...post.readBy, { userId: me.id, reader: { fullName: me.fullName } }],
    });
    try {
      await fetchJson(`/api/change-log/${post.id}/read`, { method: "POST" });
    } catch (err) {
      onPatch(post.id, { readByMe: false, readBy: post.readBy });
      toast.error(errorMessage(err));
    }
  }

  function startEditing() {
    if (canLink) onNeedProjects();
    setEditing({ body: post.body, projectId: post.projectId });
  }

  async function saveEdit() {
    if (!editing) return;
    const words = editing.body.trim() !== post.body ? { body: editing.body } : {};
    const project = editing.projectId !== post.projectId ? { projectId: editing.projectId } : {};
    if (!("body" in words) && !("projectId" in project)) {
      setEditing(null);
      return;
    }
    setBusy(true);
    onLocalWrite();
    try {
      const updated = await fetchJson<Partial<Post>>(`/api/change-log/${post.id}`, {
        method: "PATCH",
        body: { ...words, ...project },
      });
      onPatch(post.id, {
        ...("body" in words ? { body: updated.body, editedAt: updated.editedAt } : {}),
        ...("projectId" in project
          ? { projectId: updated.projectId ?? null, project: updated.project ?? null }
          : {}),
      });
      setEditing(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    setBusy(true);
    onLocalWrite();
    try {
      await fetchJson(`/api/change-log/${post.id}`, { method: "DELETE" });
      onRemoved(post.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      setConfirmWithdraw(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${updatesPostHref(post.id)}`);
      toast.success("Link copied");
    } catch (err) {
      // The browser's own reason: clipboard access was refused, or the page
      // is not being served securely.
      toast.error(errorMessage(err));
    }
  }

  function openReply() {
    setReplyOpen(true);
    // The box may only now be drawn; focus it once it is.
    requestAnimationFrame(() => document.getElementById(`reply-${post.id}`)?.focus());
  }

  const tooLong = (editing?.body.length ?? 0) > POST_MAX_LENGTH;

  return (
    <Card
      id={`post-${post.id}`}
      className={cn(focused && "ring-2 ring-ring/40")}
      aria-label={`Update from ${author}`}
    >
      <CardContent className="flex gap-3">
        <UserAvatar userId={post.authorId} name={author} className="mt-0.5 hidden sm:flex" />

        <div className="min-w-0 flex-1 space-y-3">
          <div className="space-y-1">
            <div className="flex items-start gap-2">
              <div className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <UserAvatar
                  userId={post.authorId}
                  name={author}
                  size="sm"
                  className="sm:hidden"
                  fallbackClassName="text-2xs"
                />
                <span className="text-sm font-semibold tracking-tight">{author}</span>
                <PostTime iso={post.createdAt} now={now} />
                {post.editedAt && <span className="text-xs text-muted-foreground">· edited</span>}
                {!post.readByMe && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-info">
                    <span aria-hidden className="size-1.5 rounded-full bg-info" />
                    New
                  </span>
                )}
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="-mr-1.5 text-muted-foreground"
                      aria-label="More"
                    >
                      <MoreHorizontal />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => void copyLink()}>
                    <Link2 />
                    Copy link
                  </DropdownMenuItem>
                  {own && (
                    <DropdownMenuItem onClick={startEditing}>
                      <Pencil />
                      Edit
                    </DropdownMenuItem>
                  )}
                  {(own || isAdmin) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => setConfirmWithdraw(true)}
                      >
                        <Trash2 />
                        Withdraw
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <CategoryMark category={post.category} />
              {post.project && !editing && (
                <button
                  type="button"
                  onClick={() => onFilterProject(post.project!)}
                  title={`Show updates about ${post.project.name}`}
                  className="inline-flex max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-4 focus-visible:ring-focus-ring"
                >
                  <ProjectsIcon className="size-3.5 shrink-0" />
                  <span className="truncate">{post.project.name}</span>
                </button>
              )}
            </div>
          </div>

          {editing ? (
            <div className="space-y-2">
              <Textarea
                value={editing.body}
                rows={4}
                aria-label="Edit post"
                aria-invalid={tooLong || undefined}
                onChange={(e) => setEditing({ ...editing, body: e.target.value })}
              />
              <div className="flex flex-wrap items-center gap-2">
                {canLink && (
                  <ProjectPicker
                    value={editing.projectId}
                    onChange={(projectId) => setEditing({ ...editing, projectId })}
                    projects={projects}
                    current={post.project}
                    onOpen={onNeedProjects}
                  />
                )}
                <div className="ml-auto flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void saveEdit()}
                    disabled={busy || tooLong || !editing.body.trim()}
                  >
                    Save
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <PostBody body={post.body} />
          )}

          <RecordChips refs={post.about} />

          {pictures.length > 0 && (
            <>
              <AttachmentPictures
                pictures={pictures}
                previewHref={(id) => attachmentPreviewHref(id, "thumb")}
                onOpen={setOpenPicture}
                onBroken={(id) => setBroken((prev) => (prev.includes(id) ? prev : [...prev, id]))}
              />
              <ImageViewer
                images={pictures.map((file) => {
                  // A GIF is served as it was uploaded at either size, so
                  // asking for both would download it twice.
                  const moving = /\.gif$/i.test(file.fileName);
                  return {
                    id: file.id,
                    name: file.fileName,
                    src: attachmentPreviewHref(file.id, moving ? "thumb" : "full"),
                    placeholderSrc: moving ? undefined : attachmentPreviewHref(file.id, "thumb"),
                    downloadHref: attachmentHref(file.id),
                  };
                })}
                activeId={openPicture}
                onActiveChange={setOpenPicture}
                enlargeFrom={PREVIEW_PIXELS.thumb}
              />
            </>
          )}

          {listed.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {listed.map((file) => {
                const Icon = FILE_ICON[fileKind(file.fileName)];
                return (
                  <li key={file.id} className="max-w-full min-w-0">
                    <a
                      href={attachmentHref(file.id)}
                      title={file.fileName}
                      className="flex max-w-full items-center gap-2 rounded-control bg-fill px-2.5 py-1.5 text-xs transition-colors outline-none hover:bg-fill-hover focus-visible:ring-4 focus-visible:ring-focus-ring sm:max-w-72"
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate font-medium">{file.fileName}</span>
                      {file.sizeBytes ? (
                        <span className="shrink-0 text-muted-foreground">
                          {fileSize(file.sizeBytes)}
                        </span>
                      ) : null}
                    </a>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="-ml-2 flex flex-wrap items-center gap-x-1 gap-y-2">
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              aria-label={replies > 0 ? `Reply. ${replies} so far` : "Reply"}
              onClick={openReply}
            >
              <MessageSquare />
              {replies > 0 ? replies : "Reply"}
            </Button>

            <ReadBy post={post} />

            <div className="ml-auto">
              {post.readByMe ? (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Check className="size-3.5" /> Read
                </span>
              ) : (
                <Button size="sm" variant="outline" onClick={() => void markRead()}>
                  <Check />
                  Mark as read
                </Button>
              )}
            </div>
          </div>

          <CommentThread
            threadId={post.id}
            commentsUrl={`/api/change-log/${post.id}/comments`}
            comments={post.comments}
            currentUserId={me.id}
            currentUserName={me.fullName}
            isAdmin={isAdmin}
            replyOpen={replyOpen}
            defaultExpanded={focused}
            now={now}
            onChange={(comments) => onPatch(post.id, { comments })}
            onLocalWrite={onLocalWrite}
          />
        </div>
      </CardContent>

      <AlertDialog open={confirmWithdraw} onOpenChange={setConfirmWithdraw}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Withdraw this post?</AlertDialogTitle>
            <AlertDialogDescription>
              It stops showing in Updates for everyone. What it said is kept on record.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={() => void withdraw()}
            >
              Withdraw
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

/**
 * Who has read a post: a few faces and a count, and everyone by name behind
 * it. The receipt is what both sides were missing — engineering sees the
 * change landed, sales can show they were told — so the names have to be
 * reachable however many there are.
 */
function ReadBy({ post }: { post: Post }) {
  const count = post.readBy.length;
  if (count === 0) {
    return <span className="px-2 text-xs text-muted-foreground">Not read yet</span>;
  }
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="sm" className="text-muted-foreground">
            <AvatarGroup className="space-x-0.5">
              {post.readBy.slice(0, 3).map((r) => (
                <UserAvatar
                  key={r.userId}
                  userId={r.userId}
                  name={personName(r.reader)}
                  size="sm"
                  fallbackClassName="text-2xs"
                />
              ))}
            </AvatarGroup>
            Read by {count}
          </Button>
        }
      />
      <PopoverContent align="start" className="w-64">
        <PopoverTitle className="text-xs font-medium text-muted-foreground">
          Read by {count}
        </PopoverTitle>
        <ul className="space-y-2">
          {post.readBy.map((r) => (
            <li key={r.userId} className="flex items-center gap-2">
              <UserAvatar
                userId={r.userId}
                name={personName(r.reader)}
                size="sm"
                fallbackClassName="text-2xs"
              />
              <span className="truncate">{personName(r.reader) ?? "Someone"}</span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
