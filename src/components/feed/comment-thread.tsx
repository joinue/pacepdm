"use client";

import { useState } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Button } from "@/components/ui/button";
import { MentionInput } from "@/components/ui/mention-input";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Pencil, Trash2 } from "@/components/icons";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { COMMENT_MAX_LENGTH, THREAD_PREVIEW } from "@/lib/change-log";
import { personName, type Person } from "@/lib/joined-person";
import { ClampedText, PostTime } from "./feed-parts";

/** A reply, as any thread's routes return it. */
export interface ThreadComment {
  id: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  authorId: string | null;
  author: Person;
}

/**
 * The thread under a post or an issue: where "does this affect the order in
 * flight?" is asked and answered next to the change, instead of in a reply to
 * the notification email that only one inbox ever sees.
 *
 * It belongs to no one page. What it replies to is the address it is handed
 * (`commentsUrl`): `POST` there adds a reply, `PATCH` and `DELETE` on
 * `<commentsUrl>/<id>` edit and withdraw one.
 *
 * The newest replies are always showing: a thread behind a click is one
 * nobody reads, and the point of keeping the answer here is that the next
 * person with the question finds it. What is tucked away is the older part of
 * a long conversation and the end of a long reply, each one click from being
 * read, so one busy post does not push the rest of the feed off the screen.
 *
 * The reply box appears once the thread has a reply in it, or when the post's
 * Reply button asks for it. A feed of twenty posts is not twenty text boxes.
 */

interface CommentThreadProps<C extends ThreadComment> {
  /** Names the reply box, so two threads on a page do not share an id. */
  threadId: string;
  /** Where replies are sent: `/api/change-log/<postId>/comments`. */
  commentsUrl: string;
  comments: C[];
  currentUserId: string;
  currentUserName: string;
  /** Admins can withdraw anyone's reply, as they can anyone's post. */
  isAdmin: boolean;
  /** The post's Reply button was pressed: show the reply box on an empty thread. */
  replyOpen?: boolean;
  /** Show the whole thread from the start: the post a notification linked to. */
  defaultExpanded?: boolean;
  /** For the times on replies. Read once by the feed, so they agree. */
  now?: Date;
  /** The longest reply the route takes. */
  maxLength?: number;
  /** Who a reply reaches, said on the Reply button. */
  tellsWhom?: string;
  /** Nothing more can be said here: the replies show, the reply box does not. */
  closed?: boolean;
  /** The thread as it now reads. The caller patches the record it belongs to. */
  onChange: (comments: C[]) => void;
  /** Tell the realtime echo guard that the next change on the table is ours. */
  onLocalWrite?: () => void;
}

export function CommentThread<C extends ThreadComment>({
  threadId,
  commentsUrl,
  comments,
  currentUserId,
  currentUserName,
  isAdmin,
  replyOpen = false,
  defaultExpanded = false,
  now = new Date(),
  maxLength = COMMENT_MAX_LENGTH,
  tellsWhom = "The author and everyone in this thread are told",
  closed = false,
  onChange,
  onLocalWrite = () => {},
}: CommentThreadProps<C>) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);

  const tooLong = draft.length > maxLength;

  // One more than the preview is shown whole: a button saying "1 earlier
  // reply" takes the room the reply would have.
  const collapsible = comments.length > THREAD_PREVIEW + 1;
  const hidden = collapsible && !expanded ? comments.length - THREAD_PREVIEW : 0;
  const shown = hidden > 0 ? comments.slice(-THREAD_PREVIEW) : comments;

  async function reply(e?: React.FormEvent) {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || sending || tooLong) return;
    setSending(true);
    onLocalWrite();
    try {
      const saved = await fetchJson<C>(commentsUrl, {
        method: "POST",
        body: { body: text },
      });
      onChange([...comments, { ...saved, author: saved.author ?? { fullName: currentUserName } }]);
      setDraft("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  async function saveEdit() {
    if (!editing || !editing.body.trim()) return;
    setBusyId(editing.id);
    onLocalWrite();
    try {
      const updated = await fetchJson<C>(`${commentsUrl}/${editing.id}`, {
        method: "PATCH",
        body: { body: editing.body },
      });
      onChange(
        comments.map((c) =>
          c.id === editing.id ? { ...c, body: updated.body, editedAt: updated.editedAt } : c
        )
      );
      setEditing(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function withdraw(comment: C) {
    if (!window.confirm("Withdraw this reply? It stops showing in the thread.")) return;
    setBusyId(comment.id);
    onLocalWrite();
    try {
      await fetchJson(`${commentsUrl}/${comment.id}`, { method: "DELETE" });
      onChange(comments.filter((c) => c.id !== comment.id));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const showReplyBox = !closed && (comments.length > 0 || replyOpen);
  if (!showReplyBox && comments.length === 0) return null;

  return (
    <div className="space-y-3 rounded-control bg-fill/60 p-3">
      {collapsible && (
        <button
          type="button"
          onClick={() => setExpanded((was) => !was)}
          aria-expanded={expanded}
          className="cursor-pointer text-xs font-medium text-primary hover:underline"
        >
          {expanded
            ? "Show only the latest replies"
            : `Show ${hidden} earlier ${hidden === 1 ? "reply" : "replies"}`}
        </button>
      )}

      {shown.length > 0 && (
        <ul className="space-y-3">
          {shown.map((comment) => {
            const name = personName(comment.author) ?? "Someone";
            const own = comment.authorId === currentUserId;
            const isEditing = editing?.id === comment.id;
            return (
              <li key={comment.id} className="group/reply flex gap-2.5">
                <UserAvatar
                  userId={comment.authorId}
                  name={name}
                  size="sm"
                  className="mt-0.5"
                  fallbackClassName="text-2xs"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex min-h-6 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="text-sm font-semibold tracking-tight">{name}</span>
                    <PostTime iso={comment.createdAt} now={now} dated />
                    {comment.editedAt && (
                      <span className="text-xs text-muted-foreground">· edited</span>
                    )}
                    {(own || isAdmin) && !isEditing && (
                      // Always there for touch and the keyboard; on a pointer
                      // they wait for the row, so a thread is not a column of
                      // pencils and bins.
                      <span className="ml-auto flex items-center gap-0.5 transition-opacity group-focus-within/reply:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/reply:opacity-100">
                        {own && (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Edit this reply"
                            disabled={busyId === comment.id}
                            onClick={() => setEditing({ id: comment.id, body: comment.body })}
                          >
                            <Pencil />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Withdraw this reply"
                          disabled={busyId === comment.id}
                          onClick={() => void withdraw(comment)}
                        >
                          <Trash2 />
                        </Button>
                      </span>
                    )}
                  </div>
                  {isEditing ? (
                    <div className="space-y-2">
                      <Textarea
                        value={editing.body}
                        rows={3}
                        aria-label="Edit reply"
                        onChange={(e) => setEditing({ id: comment.id, body: e.target.value })}
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => void saveEdit()}
                          disabled={busyId === comment.id || !editing.body.trim()}
                        >
                          Save
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <ClampedText text={comment.body} lines={4} />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {showReplyBox && (
        <form
          onSubmit={reply}
          // Ctrl or ⌘ with Enter sends, from anywhere in the box. Plain Enter
          // stays a new line, and picks a name while the @ list is open.
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void reply(e);
          }}
          className="space-y-1.5"
        >
          {/* The box and its button share a line, and the button is there from
              the start: one that appeared with the first letter typed made the
              card jump under the person typing. */}
          <div className="flex items-start gap-2">
            <UserAvatar
              userId={currentUserId}
              name={currentUserName}
              size="sm"
              className="mt-1.5 hidden sm:flex"
              fallbackClassName="text-2xs"
            />
            <div className="min-w-0 flex-1">
              <MentionInput
                id={`reply-${threadId}`}
                value={draft}
                onChange={setDraft}
                rows={1}
                placeholder="Reply or @mention"
                className="max-h-48 min-h-9 resize-none"
              />
            </div>
            <Button
              type="submit"
              variant="secondary"
              className="h-9"
              title={tellsWhom}
              disabled={!draft.trim() || sending || tooLong}
            >
              {sending ? <Loader2 className="animate-spin" /> : null}
              Reply
            </Button>
          </div>
          {tooLong && (
            <p className="text-xs text-destructive sm:pl-8">
              {draft.length - maxLength} characters over the limit
            </p>
          )}
        </form>
      )}
    </div>
  );
}
