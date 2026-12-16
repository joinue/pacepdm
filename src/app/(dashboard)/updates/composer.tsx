"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, Paperclip, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/ui/user-avatar";
import { RecordPicker } from "@/components/records/record-picker";
import { useIsMac } from "@/hooks/use-is-mac";
import { fetchJson, uploadFile, errorMessage } from "@/lib/api-client";
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENTS_PER_POST,
  CHANGE_LOG_CATEGORIES,
  DEFAULT_CATEGORY,
  POST_MAX_LENGTH,
  categoryLabel,
} from "@/lib/change-log";
import { RECORD_KINDS, pickedToIds, type PickedRecord } from "@/lib/record-refs";
import { CategoryDot } from "./post-parts";
import { ProjectPicker } from "./project-picker";
import type { ProjectRef } from "./types";

/**
 * Write a post: the words, what kind of change it is, the project and the
 * part, file, ECO or release it is about if it is about one, and up to five
 * files.
 *
 * The box is the page's first control and asks one question. Everything
 * optional sits in one row under it, so the shortest post is typing a
 * sentence and pressing Post.
 */
export function Composer({
  me,
  canLink,
  projects,
  defaultProject,
  onNeedProjects,
  onPosted,
}: {
  me: { id: string; fullName: string };
  /** Whether this person can say which project a post is about. */
  canLink: boolean;
  projects: readonly ProjectRef[] | null;
  /** The project the feed is narrowed to: a post written there starts out about it. */
  defaultProject: ProjectRef | null;
  onNeedProjects: () => void;
  onPosted: () => void;
}) {
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<string>(DEFAULT_CATEGORY);
  // Undefined until the person chooses: until then the feed's filter decides.
  const [pickedProject, setPickedProject] = useState<string | null | undefined>(undefined);
  const [files, setFiles] = useState<File[]>([]);
  // The part, file, ECO or release the post is about. All optional.
  const [about, setAbout] = useState<PickedRecord[]>([]);
  const [posting, setPosting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const isMac = useIsMac();

  const projectId = pickedProject === undefined ? (defaultProject?.id ?? null) : pickedProject;
  const overBy = body.length - POST_MAX_LENGTH;
  const canSubmit = body.trim().length > 0 && overBy <= 0 && !posting;

  /** Add to what is already picked, rather than replace it, up to the cap. */
  function pickFiles(picked: File[]) {
    const fresh = picked.filter((file) => !files.some((f) => f.name === file.name));
    const room = ATTACHMENTS_PER_POST - files.length;
    if (fresh.length > room) {
      toast.error(`A post can carry ${ATTACHMENTS_PER_POST} files — the rest were left off.`);
    }
    setFiles([...files, ...fresh.slice(0, Math.max(0, room))]);
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!canSubmit) return;
    setPosting(true);
    try {
      const post = await fetchJson<{ id: string }>("/api/change-log", {
        method: "POST",
        body: {
          body: body.trim(),
          category,
          ...(canLink && projectId ? { projectId } : {}),
          ...pickedToIds(RECORD_KINDS, about),
        },
      });

      // Attachments follow the post: it has to exist before a file can hang
      // off it. A failed upload leaves the post — it is the words that matter.
      for (const file of files) {
        try {
          await uploadFile(`/api/change-log/${post.id}/attachments`, file);
        } catch (err) {
          toast.error(`${file.name}: ${errorMessage(err)}`);
        }
      }

      setBody("");
      setFiles([]);
      setAbout([]);
      setCategory(DEFAULT_CATEGORY);
      setPickedProject(undefined);
      toast.success("Posted — everyone has been told");
      onPosted();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPosting(false);
    }
  }

  return (
    <Card>
      <CardContent>
        <form
          onSubmit={submit}
          // The project list is fetched when someone starts writing, not for
          // everyone who only came to read.
          onFocusCapture={canLink ? onNeedProjects : undefined}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit(e);
          }}
          className="flex gap-3"
        >
          <UserAvatar userId={me.id} name={me.fullName} className="mt-0.5 hidden sm:flex" />
          <div className="min-w-0 flex-1 space-y-3">
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={2}
              aria-label="What changed"
              title="One reason per line reads as a list"
              aria-invalid={overBy > 0 || undefined}
              className="max-h-96 resize-none"
              placeholder="What changed, and what does it mean for a quote or an order in flight?"
            />

            {files.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {files.map((file) => (
                  <li
                    key={file.name}
                    className="inline-flex max-w-full items-center gap-1 rounded-md bg-fill py-0.5 pr-1 pl-2 text-xs"
                  >
                    <Paperclip className="size-3 shrink-0 text-muted-foreground" />
                    <span className="truncate">{file.name}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => setFiles((prev) => prev.filter((f) => f.name !== file.name))}
                    >
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Select value={category} onValueChange={(v) => setCategory(v ?? DEFAULT_CATEGORY)}>
                <SelectTrigger size="sm" aria-label="Kind of change">
                  <SelectValue>
                    {(v) => (
                      <>
                        <CategoryDot category={String(v)} />
                        {categoryLabel(String(v))}
                      </>
                    )}
                  </SelectValue>
                </SelectTrigger>
                {/* The default category is the last in the list, and aligning the
                    popup to the selected item opened it upwards over the page
                    header. A composer's menu drops down. */}
                <SelectContent alignItemWithTrigger={false} align="start">
                  {CHANGE_LOG_CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      <CategoryDot category={c.value} />
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {canLink && (
                <ProjectPicker
                  value={projectId}
                  onChange={setPickedProject}
                  projects={projects}
                  current={defaultProject}
                  onOpen={onNeedProjects}
                />
              )}

              <RecordPicker
                kinds={RECORD_KINDS}
                value={about}
                onChange={setAbout}
                label="Part, file, ECO or release"
              />

              <input
                ref={fileInput}
                id="change-log-files"
                type="file"
                multiple
                className="hidden"
                accept={ATTACHMENT_ACCEPT}
                onChange={(e) => {
                  pickFiles(Array.from(e.target.files ?? []));
                  // Cleared so picking the same file again after removing it fires.
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Attach a file"
                disabled={files.length >= ATTACHMENTS_PER_POST}
                title={
                  files.length >= ATTACHMENTS_PER_POST
                    ? `A post can carry ${ATTACHMENTS_PER_POST} files`
                    : "Attach a file"
                }
                onClick={() => fileInput.current?.click()}
              >
                <Paperclip />
              </Button>

              {/* Nothing in this row comes and goes as the person types: a
                  hint that appeared with the first letter pushed Post onto a
                  line of its own and the whole feed down with it. */}
              <div className="ml-auto flex items-center gap-3">
                {overBy > 0 && (
                  <span className="text-xs text-destructive">{overBy} over the limit</span>
                )}
                <Button
                  type="submit"
                  disabled={!canSubmit}
                  title={`${isMac ? "⌘" : "Ctrl"} Enter posts too`}
                >
                  {posting ? <Loader2 className="animate-spin" /> : null}
                  Post
                </Button>
              </div>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
