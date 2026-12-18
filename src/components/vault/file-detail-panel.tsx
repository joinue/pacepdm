"use client";

import { StatusBadge } from "@/components/ui/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { FormattedDate } from "@/components/ui/formatted-date";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ArrowLeft,
  ArrowRightLeft,
  Download,
  EcosIcon,
  Eye,
  FileText,
  GitBranch,
  ImagePlus,
  Link as LinkIcon,
  Loader2,
  LockOpen,
  LogIn,
  LogOut,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "@/components/icons";
import { useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fetchJson, errorMessage, isAbortError } from "@/lib/api-client";
import { downloadVaultFile } from "@/lib/file-download";
import { isObsoleteState, isReleasedState } from "@/lib/lifecycle-states";
import { fileRoleLabel } from "@/lib/file-roles";
import { releaseStanding, type ReleasedVersionInfo } from "@/lib/released-version";
import { RecordHistory } from "@/components/history/record-history";
import {
  REVISION_AND_VERSION_HELP,
  revisionAndVersion,
  revisionAndVersionShort,
} from "@/lib/revision-label";
import { useRealtimeTable } from "@/hooks/use-realtime-table";
import { FileLifecycleBar } from "./file-lifecycle-bar";
import { CorrectRevisionDialog } from "./correct-revision-dialog";
import { ECO_REASON_LABELS } from "@/lib/status-flows";
import { startOf } from "@/lib/release-change";
import type { FileLifecycle, FileTransitionOption } from "@/lib/file-lifecycle";
import { useRealtimeEchoGuard } from "@/hooks/use-realtime-echo-guard";
import { useWarnBeforeUnload } from "@/hooks/use-warn-before-unload";
import { UnsavedChangesBar } from "@/components/ui/unsaved-changes-bar";
import { WhereUsedSection } from "@/components/where-used-section";
import type { FileWhereUsed } from "@/lib/where-used";
import { FileViewer } from "@/components/vault/file-viewer";
import { NeutralCopyNotice, type FileCopy } from "@/components/vault/neutral-copy-notice";
import { useFetch } from "@/hooks/use-fetch";
import {
  isSolidWorks as isSolidWorksExt,
  isUnreadableDrawing,
  type PreviewKind,
} from "@/lib/file-preview";
import { ShareDialog } from "@/components/share/share-dialog";

import {
  dirtyFields,
  discardChanges,
  markSaved,
  mergeRefresh,
  propertiesFromFile,
  type FileProperties,
  type PropertiesForm,
} from "./file-properties-draft";

// Labels, the category list, and the extension mapping all come from
// lib/file-categories.ts. They used to be restated here and in the upload
// dialog, which is how a .SLDDRW ended up labelled "3D Model".
import {
  CATEGORY_LABELS as FILE_CATEGORY_LABELS,
  FILE_CATEGORIES,
  categoryLabel,
} from "@/lib/file-categories";

// --- Preview components ---

/**
 * The preview of a file, and for a SOLIDWORKS file its exported PDF or STEP
 * copy (docs/plans/file-viewing.md, Stage 3). A drawing with one PDF beside
 * it under its own name shows the PDF; any other copy is offered. Only for
 * the current version: a copy is matched to the file as it is now.
 */
function PreviewWithCopies(props: React.ComponentProps<typeof FilePreview> & { fileType: string }) {
  const { fileId, fileName, fileType, version, ...rest } = props;
  const wantsCopies = version === undefined && isSolidWorksExt(fileType);
  const { data, loading } = useFetch<{ copies: FileCopy[]; showFirst: boolean }>(
    wantsCopies ? `/api/files/${fileId}/copies` : null
  );
  // undefined until someone picks: the server's default stands until then.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);

  if (!wantsCopies) return <FilePreview {...props} />;
  if (loading) return <Skeleton className={cn("min-h-100 w-full rounded-xl", rest.className)} />;

  const copies = data?.copies ?? [];
  const shownId = picked !== undefined ? picked : data?.showFirst ? (copies[0]?.id ?? null) : null;
  const shown = copies.find((c) => c.id === shownId) ?? null;

  return (
    <>
      <NeutralCopyNotice
        sourceName={fileName}
        copies={copies}
        shownId={shown?.id ?? null}
        onShow={setPicked}
      />
      {shown ? (
        <FilePreview
          key={shown.id}
          fileId={shown.id}
          fileName={shown.name}
          className={rest.className}
        />
      ) : (
        <FilePreview {...props} />
      )}
    </>
  );
}

function FilePreview({
  fileId,
  fileName,
  version,
  className,
  // Enables the CAD viewer's opportunistic thumbnail capture on the
  // first successful render. Default false so we never auto-capture
  // for files that already have a good thumbnail (manual, extracted,
  // or SolidWorks-embedded). The parent passes `!file.thumbnailKey`.
  shouldCaptureCadThumbnail = false,
  onCadThumbnailCaptured,
}: {
  fileId: string;
  fileName: string;
  /**
   * A version other than the current one: the released version of a file
   * under revision. The thumbnail tools below act on the file, which means
   * its current version, so they are not offered for it.
   */
  version?: number;
  className?: string;
  shouldCaptureCadThumbnail?: boolean;
  onCadThumbnailCaptured?: () => void;
}) {
  const [preview, setPreview] = useState<{
    canPreview: boolean;
    previewType?: string;
    fileType?: string;
    url?: string;
    reason?: string;
    fileSize?: number | null;
    posterUrl?: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  // Bumped after a successful thumbnail regenerate so the preview effect
  // re-fetches and shows the new image instead of cached state.
  const [refreshKey, setRefreshKey] = useState(0);
  const [regenerating, setRegenerating] = useState(false);
  const [uploadingThumb, setUploadingThumb] = useState(false);
  // Set true when the <img> for an image-type preview fails to load. The
  // preview endpoint returns canPreview:true whenever the file has a
  // thumbnailKey, but the bytes behind that key can be corrupt — a
  // broken-img placeholder with no recovery affordance is a dead end for
  // the user. When this flips on we render the canPreview=false branch
  // so "Try auto-extract" / "Upload thumbnail" become reachable.
  const [imageBroken, setImageBroken] = useState(false);
  const thumbInputRef = useRef<HTMLInputElement>(null);

  const previewPath = `/api/files/${fileId}/preview${version ? `?version=${version}` : ""}`;

  // Note: setLoading(true) is omitted from the effect body because the lint
  // rule react-hooks/set-state-in-effect forbids synchronous setState in
  // effects. We rely on the initial useState(true) and on the caller keying
  // the panel by fileId (see vault-browser.tsx), which remounts it — and this
  // preview with it — whenever the selected file changes.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    fetch(previewPath, {
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error(`Preview failed: ${r.status}`);
        return r.json();
      })
      .then((d) => {
        if (!cancelled) {
          setPreview(d);
          // New URL → assume the image will load again; the onError
          // handler will flip this back on if it doesn't.
          setImageBroken(false);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (cancelled || err?.name === "AbortError") return;
        setPreview(null);
        setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [previewPath, refreshKey]);

  // Re-runs the server-side extractor against the file already in storage.
  // Uses /api/files/[fileId]/thumbnail/regenerate which downloads the file,
  // runs the same extractor used at upload time, and updates thumbnailKey.
  // Critical for files uploaded before the extraction pipeline was working.
  async function handleRegenerate() {
    setRegenerating(true);
    try {
      const res = await fetch(`/api/files/${fileId}/thumbnail/regenerate`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to regenerate thumbnail");
        return;
      }
      if (data.regenerated) {
        toast.success("Thumbnail regenerated");
        setRefreshKey((k) => k + 1);
      } else {
        toast.warning(data.reason || "No thumbnail could be extracted from this file");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to regenerate thumbnail");
    } finally {
      setRegenerating(false);
    }
  }

  // Manual thumbnail upload — the escape hatch for files whose format
  // has no embedded preview that we can extract (e.g., newer SolidWorks
  // files saved without "Save preview picture", or any non-image CAD
  // format). User picks a PNG/JPEG, we normalise it through the image
  // branch of the dispatcher and store it as the thumbnail.
  async function handleThumbnailUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingThumb(true);
    try {
      const formData = new FormData();
      formData.append("image", file);
      const res = await fetch(`/api/files/${fileId}/thumbnail/set`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to upload thumbnail");
        return;
      }
      toast.success("Thumbnail updated");
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload thumbnail");
    } finally {
      setUploadingThumb(false);
      // Reset so selecting the same file twice in a row still fires onChange
      if (thumbInputRef.current) thumbInputRef.current.value = "";
    }
  }

  // The preview's own box, not a line of text that the 400px viewer or the
  // image then pushed down.
  if (loading) return <Skeleton className={cn("min-h-100 w-full rounded-xl", className)} />;
  // Treat a broken <img> the same as canPreview:false so the user gets
  // the action buttons. Same branch covers the legitimate "no preview"
  // case, so the failure modes converge on one recoverable UI.
  if (!preview || !preview.canPreview || (preview.previewType === "image" && imageBroken)) {
    // Message distinguishes three real cases so we don't mislead users
    // into thinking a supported format is unsupported:
    //
    //   1. SolidWorks files — extraction is supported, but this specific
    //      file has no embedded preview (or hasn't been processed yet).
    //      Both "Try auto-extract" and "Upload thumbnail" are useful.
    //
    //   2. Other CAD formats (step/stl/dwg/dxf/iges) — pure-JS preview
    //      isn't possible. Only "Upload thumbnail" is useful.
    //
    //   3. Anything else unsupported for preview — generic fallback.
    const ext = (preview?.fileType || "").toLowerCase();
    const isSolidWorks = isSolidWorksExt(ext);
    // DWG and DXF fall through to the fallback because there's no
    // pure-JS renderer we trust for them yet. STL / OBJ / STEP / STP /
    // IGES / IGS are handled by the in-browser 3D viewer (FileViewer),
    // so they shouldn't hit this branch — but if the preview endpoint
    // ever stops recognising them we still want a sensible message.
    const isOtherCad = isUnreadableDrawing(ext);
    // An older version of a SolidWorks file: its saved thumbnail belongs to
    // the current version, so there is nothing honest to show.
    const olderVersion = version !== undefined;
    const headline =
      olderVersion && isSolidWorks
        ? "No preview for this version"
        : isSolidWorks
          ? "No preview extracted yet for this file"
          : isOtherCad
            ? `In-browser preview isn't supported for .${ext} files`
            : `Preview not available for .${ext || "unknown"} files`;
    return (
      <div className="text-center py-12">
        <FileText className="w-12 h-12 mx-auto mb-3 text-muted-foreground/30" />
        <p className="text-sm text-muted-foreground">{headline}</p>
        <div className="mt-3 flex gap-2 justify-center flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              downloadVaultFile(fileId, version).catch((err) => toast.error(errorMessage(err)));
            }}
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            {olderVersion ? `Download version ${version}` : "Download file"}
          </Button>
          {!olderVersion && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRegenerate}
                disabled={regenerating}
              >
                {regenerating ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                )}
                {regenerating ? "Regenerating..." : "Try auto-extract"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => thumbInputRef.current?.click()}
                disabled={uploadingThumb}
              >
                {uploadingThumb ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                ) : (
                  <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                )}
                {uploadingThumb ? "Uploading..." : "Upload thumbnail"}
              </Button>
              <input
                ref={thumbInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                className="hidden"
                onChange={handleThumbnailUpload}
              />
            </>
          )}
        </div>
        <p className="mt-3 text-xs text-muted-foreground/80 max-w-sm mx-auto">
          {olderVersion
            ? isSolidWorks
              ? "The saved thumbnail shows the current version, so it is not shown beside this one. Download the file to open it."
              : "Download the file to open this version."
            : isSolidWorks
              ? "Auto-extract reads an embedded preview from the SolidWorks file itself. If the file has no preview (the Save preview picture option was off when it was saved), upload one manually."
              : isOtherCad
                ? "This format has no embedded raster preview we can read. Upload a thumbnail image to represent the file in the vault."
                : "Auto-extract reads an embedded preview from the file. Upload thumbnail lets you set one manually."}
        </p>
      </div>
    );
  }

  return (
    <FileViewer
      previewType={preview.previewType as PreviewKind}
      url={preview.url!}
      fileType={preview.fileType || ""}
      fileName={fileName}
      fileSize={preview.fileSize}
      posterUrl={preview.posterUrl}
      className={className}
      onLinkExpired={async () => {
        const fresh = await fetchJson<{ url?: string }>(previewPath);
        return fresh.url ?? null;
      }}
      onImageBroken={() => setImageBroken(true)}
      fileId={fileId}
      autoCaptureThumbnail={shouldCaptureCadThumbnail}
      onThumbnailCaptured={onCadThumbnailCaptured}
    />
  );
}

// --- Types ---

interface MetadataFieldDef {
  id: string;
  name: string;
  fieldType: string;
  options: string[] | null;
  isRequired: boolean;
}

/** What the panel hands its caller about the file it is showing. */
export interface PanelFile {
  id: string;
  name: string;
  lifecycleId: string | null;
  lifecycleState: string;
}

interface FileDetail {
  id: string;
  name: string;
  partNumber: string | null;
  description: string | null;
  fileType: string;
  category: string;
  currentVersion: number;
  revision: string;
  isFrozen: boolean;
  lifecycleState: string;
  lifecycleId?: string | null;
  isCheckedOut: boolean;
  checkedOutById: string | null;
  checkedOutBy: { fullName: string; email: string } | null;
  checkedOutAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Present when the file has an extracted or manually-uploaded thumbnail. */
  thumbnailKey?: string | null;
  /** Migration 074: the version current the last time the file was Released. */
  releasedVersion?: number | null;
  /** That version, with the letter it was checked in under. Null: never released. */
  released?: ReleasedVersionInfo | null;
  folder: { name: string; path: string };
  versions: {
    id: string;
    version: number;
    fileSize: number;
    comment: string | null;
    createdAt: string;
    uploadedBy: { fullName: string };
  }[];
  metadata: {
    id: string;
    fieldId: string;
    value: string;
    field: { name: string; fieldType: string };
  }[];
}

// --- Main component ---

export function FileDetailPanel({
  fileId,
  metadataFields,
  onClose,
  onRefresh,
  refreshSignal,
  onCheckIn,
  onChangeState,
  onStartRevision,
  onTransition,
  onRename,
  onDelete,
  userId,
  isAdmin = false,
  layout = "full",
  onDirtyChange,
}: {
  fileId: string;
  metadataFields: MetadataFieldDef[];
  onClose: () => void;
  onRefresh: () => void;
  /**
   * Moves whenever the page changed this file from outside the panel: a
   * check-in, a state change, a rename. The panel re-reads when it does.
   * Realtime alone was not enough: after "Checked in as version 2" the header
   * and the Versions tab still showed version 1.
   */
  refreshSignal?: number;
  /**
   * Told whenever the panel starts or stops holding unsaved property edits, so
   * the page can ask before navigating away from them. Called with `false` on
   * unmount.
   */
  onDirtyChange?: (dirty: boolean) => void;
  onCheckIn?: () => void;
  /**
   * These three are handed the file the panel loaded. The caller used to look
   * it up in the folder listing on screen, so for a file opened by a link
   * (`/vault?fileId=…`, from an approval or a search) from any other folder
   * the lookup missed and the menu items did nothing.
   */
  onChangeState?: (file: PanelFile) => void;
  /**
   * Reopen this released file for its next revision. The page shows what that
   * will do and asks why (TransitionReasonDialog) before anything changes.
   */
  onStartRevision?: (file: { id: string; name: string }) => void;
  /**
   * Make one of the file's lifecycle moves, from the buttons under the
   * header. The page runs it exactly as it runs a choice in Change State.
   */
  onTransition?: (file: PanelFile, transition: FileTransitionOption) => void;
  onRename?: (file: PanelFile) => void;
  onDelete?: (file: PanelFile) => void;
  userId?: string;
  /** When true, shows an "Unlock" option for files checked out by others. */
  isAdmin?: boolean;
  layout?: "full" | "compact";
}) {
  const [file, setFile] = useState<FileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Part Number, Description, Category and custom properties: what the inputs
  // show, and what the server last said. See file-properties-draft.ts for why
  // a refresh no longer simply overwrites them.
  const [form, setForm] = useState<PropertiesForm | null>(null);
  const draft = form?.draft;
  const dirty = dirtyFields(form).length > 0;
  const [whereUsedData, setWhereUsedData] = useState<FileWhereUsed | null>(null);
  const [linkedParts, setLinkedParts] = useState<
    {
      id: string;
      role: string;
      isPrimary: boolean;
      part: {
        id: string;
        partNumber: string;
        name: string;
        lifecycleState: string;
        category: string;
      };
    }[]
  >([]);
  const router = useRouter();
  // Inline "link to part" state inside the panel
  const [showLinkPart, setShowLinkPart] = useState(false);
  const [linkPartSearch, setLinkPartSearch] = useState("");
  const [linkPartResults, setLinkPartResults] = useState<
    { id: string; partNumber: string; name: string }[]
  >([]);
  const [linkPartSearching, setLinkPartSearching] = useState(false);
  const [linkPartRole, setLinkPartRole] = useState("DRAWING");
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [correctingRevision, setCorrectingRevision] = useState(false);
  const [cancellingReopen, setCancellingReopen] = useState(false);
  // The preview shows the current version unless the released one was asked
  // for from the banner. Not kept across files: the panel remounts per file.
  const [showingReleased, setShowingReleased] = useState(false);
  // Where the file can go next, and the approval it is waiting on.
  const [lifecycle, setLifecycle] = useState<FileLifecycle | null>(null);
  // Per-version revision history with linked ECO. Lives alongside `file.versions`
  // (which is the lightweight summary embedded in the file fetch) — this one
  // is the richer view rendered in the Versions tab so engineers can see
  // "v3 (rev B) — released by ECO-0042".
  const [revisions, setRevisions] = useState<
    {
      id: string;
      version: number;
      revision: string | null;
      fileSize: number;
      comment: string | null;
      createdAt: string;
      ecoId: string | null;
      uploadedBy: { fullName: string };
      eco: {
        id: string;
        ecoNumber: string;
        title: string;
        status: string;
        reason?: string | null;
        description?: string | null;
      } | null;
    }[]
  >([]);

  // Reusable refresh function — called after mutations (save, transition, etc).
  // Returns a promise so callers can await completion.
  const refreshFile = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [data, wu, revs, parts, moves] = await Promise.all([
          fetchJson<FileDetail>(`/api/files/${fileId}`, { signal }),
          fetchJson<FileWhereUsed>(`/api/files/${fileId}/where-used`, { signal }),
          fetchJson<typeof revisions>(`/api/files/${fileId}/revisions`, { signal }),
          fetchJson<typeof linkedParts>(`/api/files/${fileId}/parts`, { signal }),
          fetchJson<FileLifecycle>(`/api/files/${fileId}/transitions`, { signal }),
        ]);
        if (signal?.aborted) return;
        setFile(data);
        setLifecycle(moves && Array.isArray(moves.transitions) ? moves : null);
        // Fields the user is editing keep their text; everything else takes
        // the server's value.
        setForm((prev) => mergeRefresh(prev, fileId, propertiesFromFile(data)));
        setWhereUsedData(wu ?? null);
        setRevisions(Array.isArray(revs) ? revs : []);
        setLinkedParts(Array.isArray(parts) ? parts : []);
      } catch (err) {
        if (isAbortError(err)) return;
        toast.error(errorMessage(err) || "Failed to load file details");
      }
    },
    [fileId]
  );

  // Initial load — abort on unmount or fileId change so stale responses
  // can't overwrite the panel after the user has navigated away. The async
  // IIFE pushes all state updates past the synchronous effect body, which
  // satisfies the react-hooks/set-state-in-effect rule.
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        await refreshFile(controller.signal);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [refreshFile]);

  // ─── Realtime ────────────────────────────────────────────────────────
  //
  // An engineer can stare at the detail panel for minutes deciding
  // whether to use a part — this is the worst possible place for stale
  // data. Subscribe to the *one* files row and its file_versions so
  // checkout toggles, renames, lifecycle transitions, and ECO-driven
  // revision releases all land in the panel within 250ms.
  //
  // Filters are by id/fileId so only events for the currently-open
  // file wake this component. When the user navigates away (fileId
  // changes or panel unmounts), the channels tear down automatically.
  // Mutations in this panel go through `refreshAfterWrite`, which marks the
  // write so the realtime replay of it is ignored. Without that, a check-out
  // from this panel re-fetched the file twice — once explicitly, once when
  // Postgres echoed the row back to the subscription above.
  const { markLocalWrite, isEcho } = useRealtimeEchoGuard();

  const refreshAfterWrite = useCallback(() => {
    markLocalWrite();
    return refreshFile();
  }, [markLocalWrite, refreshFile]);

  const refreshFromRemote = useCallback(() => {
    if (isEcho()) return;
    void refreshFile();
  }, [isEcho, refreshFile]);

  // A change the page made from outside the panel. Not run on mount: the
  // initial load above has that.
  const seenSignal = useRef(refreshSignal);
  useEffect(() => {
    if (seenSignal.current === refreshSignal) return;
    seenSignal.current = refreshSignal;
    void refreshAfterWrite();
  }, [refreshSignal, refreshAfterWrite]);

  useRealtimeTable({
    table: "files",
    filter: `id=eq.${fileId}`,
    onChange: refreshFromRemote,
  });
  useRealtimeTable({
    table: "file_versions",
    filter: `fileId=eq.${fileId}`,
    onChange: refreshFromRemote,
  });
  // A request on this file being raised, decided or recalled. A rejection or
  // a recall leaves the file row untouched, so the banner would otherwise
  // keep saying "waiting" until the page was reloaded.
  useRealtimeTable({
    table: "approval_requests",
    filter: `entityId=eq.${fileId}`,
    onChange: refreshFromRemote,
  });

  // Tell the page whether there is anything to lose, so leaving the file (the
  // back button, a breadcrumb, Cmd-K to another file) can ask first. Read
  // through a ref so a parent passing a fresh callback each render does not
  // re-run this.
  const onDirtyChangeRef = useRef(onDirtyChange);
  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  }, [onDirtyChange]);
  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);
  useEffect(() => () => onDirtyChangeRef.current?.(false), []);

  // Closing the tab or reloading the page with edits in the panel.
  useWarnBeforeUnload(dirty);

  const updateDraft = useCallback((change: (draft: FileProperties) => FileProperties) => {
    setForm((prev) => (prev ? { ...prev, draft: change(prev.draft) } : prev));
  }, []);

  async function handleSaveMetadata() {
    if (!form) return;
    // What was sent becomes the server's value on success. Anything typed
    // while the request is out stays marked as unsaved.
    const sent = form.draft;
    setSaving(true);
    try {
      const metadata = Object.entries(sent.metadata)
        .filter(([, value]) => value !== "")
        .map(([fieldId, value]) => ({ fieldId, value }));

      await fetchJson(`/api/files/${fileId}/metadata`, {
        method: "PUT",
        body: {
          partNumber: sent.partNumber,
          description: sent.description,
          category: sent.category,
          metadata,
        },
      });
      setForm((prev) => (prev ? markSaved(prev, sent) : prev));
      toast.success("Properties saved");
      void refreshAfterWrite();
      onRefresh();
    } catch (err) {
      toast.error(`Could not save properties: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  }

  function handleDownload(version?: number) {
    downloadVaultFile(fileId, version).catch((err) => toast.error(errorMessage(err)));
  }

  function formatFileSize(bytes: number): string {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1048576).toFixed(1) + " MB";
  }

  async function handleRestore(version: number) {
    const res = await fetch(`/api/files/${fileId}/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version }),
    });
    if (!res.ok) {
      const d = await res.json();
      toast.error(d.error || "Failed to restore");
      return;
    }
    const d = await res.json();
    toast.success(`Restored version ${version}, as version ${d.newVersion}`);
    refreshAfterWrite();
    onRefresh();
  }

  async function handleCheckout() {
    const res = await fetch(`/api/files/${fileId}/checkout`, { method: "POST" });
    if (!res.ok) {
      const d = await res.json();
      toast.error(d.error);
      return;
    }
    toast.success("File checked out");
    refreshAfterWrite();
    onRefresh();
  }

  /** Take back a reopen nothing was checked in under: Released again, as it was. */
  async function handleCancelReopen() {
    setCancellingReopen(true);
    try {
      const d = await fetchJson<{ revision: string }>(`/api/files/${fileId}/cancel-revision`, {
        method: "POST",
      });
      toast.success(`Reopen cancelled. Rev ${d.revision} is the released version, as before.`);
      void refreshAfterWrite();
      onRefresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setCancellingReopen(false);
    }
  }

  async function handleAdminUnlock() {
    if (
      !confirm(
        `This will cancel ${file?.checkedOutBy?.fullName ?? "the user"}'s checkout and discard any pending changes. Continue?`
      )
    )
      return;
    try {
      // No upload token = undo the checkout.
      await fetchJson(`/api/files/${fileId}/checkin`, { method: "POST", body: {} });
    } catch (err) {
      toast.error(errorMessage(err));
      return;
    }
    toast.success("Checkout unlocked");
    refreshAfterWrite();
    onRefresh();
  }

  async function doLinkPartSearch(q: string) {
    if (q.length < 2) {
      setLinkPartResults([]);
      setLinkPartSearching(false);
      return;
    }
    setLinkPartSearching(true);
    // `GET /api/parts` answers `{ parts, total }`; eight is all this list shows.
    // It used to read a bare array and treat anything else as no results, so
    // when the shape changed every search came back empty with no error.
    try {
      const data = await fetchJson<{ parts: { id: string; partNumber: string; name: string }[] }>(
        `/api/parts?q=${encodeURIComponent(q)}&limit=8`
      );
      setLinkPartResults(data.parts);
    } catch (err) {
      setLinkPartResults([]);
      toast.error(errorMessage(err));
    }
    setLinkPartSearching(false);
  }

  async function handleLinkPart(partId: string) {
    const res = await fetch(`/api/files/${fileId}/parts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partId, role: linkPartRole }),
    });
    if (!res.ok) {
      const d = await res.json();
      toast.error(d.error);
      return;
    }
    toast.success("Part linked");
    setShowLinkPart(false);
    setLinkPartSearch("");
    setLinkPartResults([]);
    void refreshAfterWrite();
  }

  async function handleUnlinkPart(partId: string) {
    const res = await fetch(`/api/files/${fileId}/parts`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partId }),
    });
    if (!res.ok) {
      const d = await res.json();
      toast.error(d.error);
      return;
    }
    toast.success("Part unlinked");
    void refreshAfterWrite();
  }

  // The panel's own chrome — header, the Preview/Details tabs, the preview
  // box — rather than a centred "Loading...", because the panel remounts on
  // every file picked and this is what each click showed.
  if (loading || !file || !draft) {
    return (
      <div className="flex h-full flex-col" aria-busy="true">
        <div className="flex shrink-0 items-center gap-3 px-4 py-3">
          <Skeleton className="size-8 shrink-0 rounded-control" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-3 w-32" />
          </div>
          <Skeleton className="h-7 w-9 shrink-0 rounded-sm" />
          <Skeleton className="h-7 w-9 shrink-0 rounded-sm" />
        </div>
        <div className="shrink-0 px-4 pt-3">
          <Skeleton className="h-8 w-full rounded-control" />
        </div>
        <div className="flex-1 p-4">
          <Skeleton className="min-h-[50vh] w-full rounded-xl" />
        </div>
      </div>
    );
  }

  // Where the file stands against its own released version. Once a released
  // file is reopened, everything else on this panel describes the unapproved
  // work, so this is what says which version to build from.
  const standing = releaseStanding(file);
  const released = file.released ?? null;
  const releasedLabel = released ? revisionAndVersion(released.revision, released.version) : "";
  // In work, with an older released version to go and look at.
  const releasedIsOlder =
    standing.kind === "in-work" && standing.releasedVersion !== file.currentVersion;
  const previewVersion = showingReleased && releasedIsOlder ? standing.releasedVersion : undefined;
  const downloadLabel = releasedIsOlder
    ? `Download work in progress (v${file.currentVersion})`
    : "Download";

  // A frozen file (Released, Obsolete) cannot be checked out or renamed, and a
  // Released one cannot be deleted: the server refuses each, so the menu does
  // not offer them. A released file is offered the way to change it instead.
  const isReleased = isReleasedState(file.lifecycleState);
  const showCheckOut = !file.isCheckedOut && !file.isFrozen;
  const showStartRevision = !file.isCheckedOut && isReleased && !!onStartRevision;
  const showRename = !!onRename && !file.isFrozen;
  // An admin may fix the letter of a file that came in wrong, until it is
  // first released; after that the letter is part of the record.
  const showCorrectRevision =
    isAdmin &&
    !file.isCheckedOut &&
    !isReleased &&
    !isObsoleteState(file.lifecycleState) &&
    file.releasedVersion == null;
  const showDelete = !!onDelete && !isReleased;
  const showCheckIn = file.isCheckedOut && file.checkedOutById === userId && !!onCheckIn;
  // True when the file is checked out by a different user — disables editing
  // for properties, rename, change state, and linked parts (admins bypass).
  const lockedByOther = file.isCheckedOut && file.checkedOutById !== userId;
  const panelFile: PanelFile = {
    id: fileId,
    name: file.name,
    lifecycleId: file.lifecycleId ?? null,
    lifecycleState: file.lifecycleState,
  };
  const lifecycleBar = (
    <FileLifecycleBar
      lifecycle={lifecycle}
      checkedOut={file.isCheckedOut}
      onTransition={onTransition ? (t) => onTransition(panelFile, t) : undefined}
    />
  );
  const editDisabled = file.isFrozen || lockedByOther;

  // Share is always available when SHARE_CREATE is granted; lifecycle
  // actions are conditional. Dropdown is always rendered now that Share
  // is permanent.
  const actionsDropdown = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            aria-label={`Actions for ${file.name}`}
          >
            <MoreHorizontal className="w-4 h-4" />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => setShareDialogOpen(true)}>
          <LinkIcon className="w-4 h-4 mr-2" />
          Share link
        </DropdownMenuItem>
        {(showCheckOut || showCheckIn || onChangeState || showRename || showDelete) && (
          <DropdownMenuSeparator />
        )}
        {showCheckOut && (
          <DropdownMenuItem onClick={handleCheckout}>
            <LogOut className="w-4 h-4 mr-2" />
            Check Out
          </DropdownMenuItem>
        )}
        {showStartRevision && (
          <DropdownMenuItem
            onClick={() => onStartRevision?.({ id: fileId, name: file.name })}
            disabled={lockedByOther}
          >
            <GitBranch className="w-4 h-4 mr-2" />
            Start a revision…
          </DropdownMenuItem>
        )}
        {showCheckIn && (
          <DropdownMenuItem onClick={onCheckIn}>
            <LogIn className="w-4 h-4 mr-2" />
            Check In
          </DropdownMenuItem>
        )}
        {lockedByOther && isAdmin && (
          <DropdownMenuItem onClick={handleAdminUnlock} className="text-destructive">
            <LockOpen className="w-4 h-4 mr-2" />
            Unlock
          </DropdownMenuItem>
        )}
        {onChangeState && (
          <DropdownMenuItem onClick={() => onChangeState(panelFile)} disabled={lockedByOther}>
            <ArrowRightLeft className="w-4 h-4 mr-2" />
            Change State
          </DropdownMenuItem>
        )}
        {(showCheckOut || showCheckIn || onChangeState) && (showRename || showDelete) && (
          <DropdownMenuSeparator />
        )}
        {showCorrectRevision && (
          <DropdownMenuItem onClick={() => setCorrectingRevision(true)}>
            <Pencil className="w-4 h-4 mr-2" />
            Correct revision…
          </DropdownMenuItem>
        )}
        {showRename && (
          <DropdownMenuItem onClick={() => onRename?.(panelFile)} disabled={lockedByOther}>
            <Pencil className="w-4 h-4 mr-2" />
            Rename
          </DropdownMenuItem>
        )}
        {showDelete && (
          <DropdownMenuItem onClick={() => onDelete?.(panelFile)} className="text-destructive">
            <Trash2 className="w-4 h-4 mr-2" />
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // Who released it, why it was reopened, which ECO carried it: the file's own
  // record, readable by anyone who can see the file.
  const historyTab = (
    <TabsContent value="history" className="flex-1 overflow-auto mt-2 -mx-1 px-1 pb-1">
      {/* Keyed by what a new event changes, so it reads again after a
          check-in or a state change made while the tab is open. */}
      <RecordHistory
        key={`${file.currentVersion}:${file.lifecycleState}:${file.isCheckedOut}:${file.updatedAt}`}
        url={`/api/files/${fileId}/history`}
      />
    </TabsContent>
  );

  // --- Sidebar content (properties / versions) ---
  const sidebarContent = (
    <Tabs defaultValue="properties" className="flex flex-col min-h-0 h-full">
      <TabsList className="w-full shrink-0">
        <TabsTrigger value="properties" className="flex-1 text-xs">
          Properties
        </TabsTrigger>
        <TabsTrigger value="versions" className="flex-1 text-xs">
          Versions
        </TabsTrigger>
        <TabsTrigger value="history" className="flex-1 text-xs">
          History
        </TabsTrigger>
      </TabsList>

      <TabsContent value="properties" className="flex-1 overflow-auto mt-2 -mx-1 px-1 pb-1">
        <div className="space-y-4">
          {standing.kind === "in-work" && released && (
            <div
              role="status"
              className="rounded-lg bg-warning/10 p-2.5 text-xs space-y-2"
              data-testid="release-standing"
            >
              {releasedIsOlder ? (
                <p>
                  <span className="font-semibold">Released: {releasedLabel}.</span> You are looking
                  at work in progress (version {file.currentVersion}).
                  {released.releasedAt && (
                    <>
                      {" "}
                      Released <FormattedDate date={released.releasedAt} variant="date" />.
                    </>
                  )}
                </p>
              ) : (
                <>
                  <p>
                    <span className="font-semibold">Reopened for the next revision.</span> Nothing
                    has been checked in yet, so {releasedLabel} is still the released version. The
                    next revision starts at the first check-in.
                  </p>
                  {/* A reopen nothing was done with can be taken back: the
                      file is put back to Released exactly as it was. */}
                  {(onChangeState || onStartRevision) && !file.isCheckedOut && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      disabled={cancellingReopen}
                      onClick={handleCancelReopen}
                    >
                      <Undo2 className="w-3 h-3 mr-1" />
                      Cancel the reopen
                    </Button>
                  )}
                </>
              )}
              {releasedIsOlder && (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => setShowingReleased(true)}
                    disabled={showingReleased}
                  >
                    <Eye className="w-3 h-3 mr-1" />
                    Open released
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => handleDownload(standing.releasedVersion)}
                  >
                    <Download className="w-3 h-3 mr-1" />
                    Download released
                  </Button>
                </div>
              )}
            </div>
          )}
          {standing.kind === "released" && (
            <div
              role="status"
              className="rounded-lg bg-success/10 p-2.5 text-xs font-semibold text-success"
              data-testid="release-standing"
            >
              Released &middot; {released?.revision ? `Rev ${released.revision}` : releasedLabel}
              {released?.releasedAt && (
                <>
                  {" "}
                  &middot; <FormattedDate date={released.releasedAt} variant="date" />
                </>
              )}
            </div>
          )}
          {standing.kind === "obsolete" && (
            <div
              role="status"
              className="rounded-lg bg-destructive/10 p-2.5 text-xs font-semibold text-destructive"
              data-testid="release-standing"
            >
              Obsolete. Do not build from this.
            </div>
          )}

          {file.isFrozen && (
            <div className="bg-info/10 rounded-lg p-2 text-xs text-info">
              This file is {file.lifecycleState}. Properties are locked.
              {isReleased ? " Start a revision to change it." : ""}
            </div>
          )}

          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
            <span className="text-muted-foreground">Type</span>
            <span>{file.fileType.toUpperCase()}</span>
            <span className="text-muted-foreground">Revision</span>
            <span className="font-mono">{file.revision}</span>
            <span className="text-muted-foreground">Version</span>
            <span className="font-mono">{file.currentVersion}</span>
            <span className="col-span-2 text-xs text-muted-foreground">
              {REVISION_AND_VERSION_HELP}
            </span>
            <span className="text-muted-foreground">State</span>
            <Badge variant="secondary">{file.lifecycleState}</Badge>
            <span className="text-muted-foreground">Location</span>
            <span className="truncate">{file.folder.path}</span>
            <span className="text-muted-foreground">Created</span>
            <FormattedDate date={file.createdAt} variant="date" />
          </div>

          {file.isCheckedOut && file.checkedOutBy && (
            <div
              className={`rounded-lg p-2 text-sm ${lockedByOther ? "bg-destructive/10 text-destructive" : "bg-warning/10"}`}
            >
              {lockedByOther
                ? `Locked — checked out by ${file.checkedOutBy.fullName}. Properties are read-only.`
                : `Checked out by ${file.checkedOutBy.fullName}`}
            </div>
          )}

          <Separator />

          <div className="space-y-3">
            <Field label="Category">
              <Select
                value={draft.category}
                onValueChange={(v) => updateDraft((d) => ({ ...d, category: v ?? "" }))}
                disabled={editDisabled}
              >
                <SelectTrigger className="h-8 text-sm">
                  <SelectValue>{(v) => (v ? categoryLabel(v as string) : "")}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {FILE_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {FILE_CATEGORY_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {/* Linked Parts */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <Label className="text-xs">Linked Parts</Label>
                {!editDisabled && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Link a part"
                    onClick={() => {
                      setShowLinkPart((v) => !v);
                      setLinkPartSearch("");
                      setLinkPartResults([]);
                      setLinkPartRole("DRAWING");
                    }}
                  >
                    <Plus className="w-3 h-3" />
                  </Button>
                )}
              </div>

              {showLinkPart && (
                <div className="space-y-1.5 mb-2">
                  <Select
                    value={linkPartRole}
                    onValueChange={(v) => setLinkPartRole(v ?? "DRAWING")}
                  >
                    <SelectTrigger className="h-7 text-xs">
                      <SelectValue>{(v: string) => fileRoleLabel(v)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="DRAWING">Drawing</SelectItem>
                      <SelectItem value="MODEL_3D">3D Model</SelectItem>
                      <SelectItem value="SPEC_SHEET">Spec Sheet</SelectItem>
                      <SelectItem value="DATASHEET">Datasheet</SelectItem>
                      <SelectItem value="OTHER">Other</SelectItem>
                    </SelectContent>
                  </Select>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                    <Input
                      value={linkPartSearch}
                      onChange={(e) => {
                        setLinkPartSearch(e.target.value);
                        void doLinkPartSearch(e.target.value);
                      }}
                      placeholder="Search parts..."
                      className="pl-7 h-7 md:text-xs"
                    />
                  </div>
                  {linkPartSearching && (
                    <div className="flex justify-center py-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                    </div>
                  )}
                  {linkPartResults.length > 0 && (
                    <div className="rounded-lg bg-fill p-1 max-h-36 overflow-y-auto">
                      {linkPartResults.map((p) => (
                        <button
                          key={p.id}
                          className="w-full text-left px-2.5 py-1.5 text-xs rounded-lg hover:bg-accent transition-colors flex items-center gap-2"
                          onClick={() => handleLinkPart(p.id)}
                        >
                          <Package className="w-3 h-3 text-muted-foreground shrink-0" />
                          <span className="font-mono shrink-0">{p.partNumber}</span>
                          <span className="truncate text-muted-foreground">{p.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {linkPartSearch.length >= 2 &&
                    !linkPartSearching &&
                    linkPartResults.length === 0 && (
                      <p className="text-xs text-muted-foreground text-center py-1">
                        No parts found
                      </p>
                    )}
                </div>
              )}

              {linkedParts.length === 0 ? (
                <p className="text-xs text-muted-foreground">No parts linked.</p>
              ) : (
                <div className="space-y-1">
                  {linkedParts.map((lp) => (
                    <div key={lp.id} className="flex items-center gap-2 text-xs group">
                      <Package className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <Link
                        href={`/parts?partId=${lp.part.id}`}
                        className="font-mono hover:underline shrink-0"
                      >
                        {lp.part.partNumber}
                      </Link>
                      <span className="truncate text-muted-foreground flex-1">{lp.part.name}</span>
                      <span className="text-3xs text-muted-foreground shrink-0">
                        {fileRoleLabel(lp.role)}
                      </span>
                      {!editDisabled && (
                        <button
                          onClick={() => handleUnlinkPart(lp.part.id)}
                          className="opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 text-muted-foreground hover:text-destructive shrink-0"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <Field label="Part Number" htmlFor="pn">
              <Input
                id="pn"
                value={draft.partNumber}
                onChange={(e) => {
                  const partNumber = e.target.value;
                  updateDraft((d) => ({ ...d, partNumber }));
                }}
                disabled={editDisabled}
              />
            </Field>
            <Field label="Description" htmlFor="desc">
              <Textarea
                id="desc"
                value={draft.description}
                onChange={(e) => {
                  const description = e.target.value;
                  updateDraft((d) => ({ ...d, description }));
                }}
                rows={2}
                disabled={editDisabled}
              />
            </Field>
          </div>

          <Separator />
          <p className="text-xs font-semibold text-muted-foreground">Custom properties</p>

          <div className="space-y-3">
            {metadataFields.map((field) => (
              <div key={field.id} className="space-y-1">
                <Label htmlFor={`meta-${field.id}`} className="text-xs">
                  {field.name}
                </Label>
                {field.fieldType === "SELECT" && field.options ? (
                  <Select
                    items={field.options.map((opt) => ({ value: opt, label: opt }))}
                    value={draft.metadata[field.id] || ""}
                    onValueChange={(v) =>
                      updateDraft((d) => ({
                        ...d,
                        metadata: { ...d.metadata, [field.id]: v ?? "" },
                      }))
                    }
                  >
                    <SelectTrigger id={`meta-${field.id}`} className="h-8 text-sm">
                      <SelectValue placeholder="Select..." />
                    </SelectTrigger>
                    <SelectContent>
                      {field.options.map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={`meta-${field.id}`}
                    type={field.fieldType === "NUMBER" ? "number" : "text"}
                    value={draft.metadata[field.id] || ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      updateDraft((d) => ({
                        ...d,
                        metadata: { ...d.metadata, [field.id]: value },
                      }));
                    }}
                  />
                )}
              </div>
            ))}
          </div>

          {form?.changedElsewhere && (
            <div role="status" className="bg-warning/10 rounded-lg p-2 text-xs space-y-1.5">
              <p>
                Someone else changed this file&apos;s properties while you were editing. Your
                unsaved changes are still here; saving will overwrite theirs.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setForm((prev) => (prev ? discardChanges(prev) : prev))}
              >
                <RotateCcw className="w-3 h-3 mr-1" />
                Discard mine and reload
              </Button>
            </div>
          )}

          {/* Stuck to the bottom of the panel once there is an edit, so Save
              is not a scroll away below the custom properties. */}
          <UnsavedChangesBar
            dirty={dirty}
            saving={saving}
            canSave={!editDisabled}
            saveLabel="Save properties"
            onSave={() => void handleSaveMetadata()}
            onDiscard={() => setForm((prev) => (prev ? discardChanges(prev) : prev))}
          />

          {whereUsedData &&
            whereUsedData.boms.length +
              whereUsedData.representsBoms.length +
              (whereUsedData.partBoms?.length ?? 0) +
              whereUsedData.ecos.length >
              0 && (
              <>
                <Separator />
                <WhereUsedSection
                  boms={whereUsedData.boms}
                  representsBoms={whereUsedData.representsBoms}
                  // A drawing is used wherever the part it documents is.
                  partBoms={whereUsedData.partBoms}
                  ecos={whereUsedData.ecos}
                  onNavigateBom={(bomId) => router.push(`/boms/${bomId}`)}
                  onNavigateEco={(ecoId) => router.push(`/ecos/${ecoId}`)}
                />
              </>
            )}
          {/* The old scattered "Used in BOMs" and "Referenced in ECOs" blocks
              were merged into the WhereUsedSection above. The linkedParts
              section stays separate (higher up in this tab) because it has
              inline add/unlink management controls, not just display. */}
        </div>
      </TabsContent>

      <TabsContent value="versions" className="flex-1 overflow-auto mt-2 -mx-1 px-1 pb-1">
        <div className="space-y-3">
          {/* Prefer the richer /revisions response (includes ecoId + linked
              ECO) over the inline file.versions summary, but fall back to it
              if the revisions fetch hasn't returned yet. */}
          {(revisions.length > 0
            ? revisions
            : file.versions.map((v) => ({
                id: v.id,
                version: v.version,
                revision: null,
                fileSize: v.fileSize,
                comment: v.comment,
                createdAt: v.createdAt,
                ecoId: null,
                uploadedBy: v.uploadedBy,
                eco: null,
              }))
          ).map((v) => {
            const isCurrent = v.version === file.currentVersion;
            // Marked from `releasedVersion`, so a version released through the
            // lifecycle carries it as well as one an ECO released.
            const isReleasedVersion =
              released?.version === v.version && standing.kind !== "obsolete";
            return (
              <div
                key={v.id}
                className={`rounded-lg p-3 text-sm space-y-1 ${isCurrent ? "bg-primary-tint" : "bg-fill"}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">
                      {v.revision
                        ? revisionAndVersionShort(v.revision, v.version)
                        : `Version ${v.version}`}
                    </span>
                    {isCurrent && (
                      <Badge variant="secondary" className="text-3xs px-1.5 py-0">
                        Current
                      </Badge>
                    )}
                    {isReleasedVersion && (
                      <Badge variant="success" className="text-3xs px-1.5 py-0">
                        Released
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {!isCurrent && !file.isFrozen && !file.isCheckedOut && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => handleRestore(v.version)}
                      >
                        <RotateCcw className="w-3 h-3 mr-1" />
                        Restore
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7"
                      onClick={() => handleDownload(v.version)}
                    >
                      <Download className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
                <p className="text-muted-foreground">
                  {formatFileSize(v.fileSize)} &middot; {v.uploadedBy.fullName}
                </p>
                <p className="text-muted-foreground">
                  <FormattedDate date={v.createdAt} />
                </p>
                {v.eco && (
                  <Link
                    href={`/ecos/${v.eco.id}`}
                    className="flex items-center gap-1.5 text-xs text-primary hover:underline"
                  >
                    <EcosIcon className="w-3 h-3" />
                    Released by {v.eco.ecoNumber} &mdash; {v.eco.title}
                  </Link>
                )}
                {/* Why, beside what: the ECO's reason and the start of its
                    description, without opening the ECO. */}
                {v.eco && (v.eco.reason || v.eco.description) && (
                  <p className="text-xs text-muted-foreground" data-testid="version-reason">
                    {[
                      v.eco.reason ? (ECO_REASON_LABELS[v.eco.reason] ?? v.eco.reason) : null,
                      v.eco.description ? startOf(v.eco.description) : null,
                    ]
                      .filter(Boolean)
                      .join(": ")}
                  </p>
                )}
                {v.comment && (
                  <p className="text-muted-foreground italic">&ldquo;{v.comment}&rdquo;</p>
                )}
              </div>
            );
          })}
        </div>
      </TabsContent>
      {historyTab}
    </Tabs>
  );

  // Says which version is on screen whenever it is not the current one.
  const previewNotice =
    previewVersion !== undefined ? (
      <div
        role="status"
        className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-xs"
      >
        <span className="font-semibold text-success">
          Showing the released version: {releasedLabel}
        </span>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto h-7 text-xs"
          onClick={() => setShowingReleased(false)}
        >
          Back to work in progress (v{file.currentVersion})
        </Button>
      </div>
    ) : null;

  const shareDialog = (
    <>
      {correctingRevision && (
        <CorrectRevisionDialog
          fileId={fileId}
          fileName={file.name}
          current={file.revision}
          onClose={() => setCorrectingRevision(false)}
          onCorrected={() => {
            void refreshAfterWrite();
            onRefresh();
          }}
        />
      )}
      <ShareDialog
        open={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
        resourceType="file"
        resourceId={fileId}
        resourceName={file.name}
      />
    </>
  );

  // --- Full layout: preview left, sidebar right (desktop vault view) ---
  if (layout === "full") {
    return (
      <>
        <div className="flex flex-col h-full">
          {/* Header */}
          <div className="flex items-center gap-3 px-4 py-3 shrink-0">
            <Button variant="ghost" size="sm" onClick={onClose} className="shrink-0">
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold truncate">{file.name}</h3>
              <p className="text-xs text-muted-foreground truncate">
                {file.folder.path} &middot;{" "}
                {revisionAndVersionShort(file.revision, file.currentVersion)}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => handleDownload()}
            >
              <Download className="w-3.5 h-3.5 mr-1.5" />
              {downloadLabel}
            </Button>
            {actionsDropdown}
          </div>
          {lifecycleBar}

          {/* Preview left, sidebar right */}
          <div className="flex flex-1 min-h-0">
            <div className="flex flex-1 min-w-0 flex-col p-4 mb-4 ml-4 overflow-auto rounded-xl bg-fill">
              {previewNotice}
              {/* Keyed by version, so a check-in shows the new file and not
                  the preview fetched for the one it replaced. */}
              <PreviewWithCopies
                key={previewVersion ?? file.currentVersion}
                fileId={fileId}
                fileName={file.name}
                fileType={file.fileType}
                version={previewVersion}
                className="h-full"
                shouldCaptureCadThumbnail={
                  !file.thumbnailKey && !file.isFrozen && previewVersion === undefined
                }
                onCadThumbnailCaptured={() => {
                  void refreshAfterWrite();
                }}
              />
            </div>
            <div className="w-80 lg:w-96 p-4 overflow-auto shrink-0">{sidebarContent}</div>
          </div>
        </div>
        {shareDialog}
      </>
    );
  }

  // --- Compact layout: stacked tabs (mobile sheet) ---
  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3 shrink-0">
          <Button variant="ghost" size="sm" onClick={onClose} className="shrink-0">
            <X className="w-4 h-4" />
          </Button>
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold truncate">{file.name}</h3>
            {/* On a phone this header is all that shows above the preview: the
                revision and state were a tab away, behind "Details". */}
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="shrink-0 font-mono">
                {revisionAndVersionShort(file.revision, file.currentVersion)}
              </span>
              <StatusBadge
                status={file.lifecycleState}
                kind="lifecycle"
                className="shrink-0 px-1 py-0 text-4xs"
              />
              <span className="truncate">{file.folder.path}</span>
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            aria-label={downloadLabel}
            title={downloadLabel}
            onClick={() => handleDownload()}
          >
            <Download className="w-3.5 h-3.5" />
          </Button>
          {actionsDropdown}
        </div>
        {lifecycleBar}

        <Tabs defaultValue="preview" className="flex-1 flex flex-col min-h-0">
          <div className="px-4 pt-3 shrink-0">
            <TabsList className="w-full">
              <TabsTrigger value="preview" className="flex-1 text-xs">
                Preview
              </TabsTrigger>
              <TabsTrigger value="details" className="flex-1 text-xs">
                Details
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="preview" className="flex-1 overflow-auto p-4 mt-0">
            {previewNotice}
            <PreviewWithCopies
              key={previewVersion ?? file.currentVersion}
              fileId={fileId}
              fileName={file.name}
              fileType={file.fileType}
              version={previewVersion}
              className="min-h-[50vh]"
              shouldCaptureCadThumbnail={
                !file.thumbnailKey && !file.isFrozen && previewVersion === undefined
              }
              onCadThumbnailCaptured={() => {
                void refreshAfterWrite();
              }}
            />
          </TabsContent>
          <TabsContent value="details" className="flex-1 overflow-auto p-4 mt-0">
            {sidebarContent}
          </TabsContent>
        </Tabs>
      </div>
      {shareDialog}
    </>
  );
}
