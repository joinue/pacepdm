"use client";

import { useState, useCallback } from "react";
import { toast } from "sonner";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { downloadVaultFile } from "@/lib/file-download";
import type { FileItem, FolderItem, TransitionOption } from "@/components/vault/vault-types";
import type { ReasonTarget } from "@/components/vault/transition-reason-dialog";
import { transitionNeedsReason } from "@/lib/file-reopen";
import { WORK_IN_PROGRESS_STATE } from "@/lib/lifecycle-states";

interface DialogTarget {
  id: string;
  name: string;
  type: "file" | "folder";
}

/** Applies a local edit and returns the rollback for the failure path. */
type Rollback = () => void;

interface UseFileActionsOptions {
  refresh: () => void;
  selectedFile: string | null;
  onSelectedFileDeleted: () => void;
  rootFolderId: string;
  /** The signed-in user, used to render an optimistic check-out locally. */
  currentUser: { id: string; fullName: string | null };
  patchFile: (fileId: string, patch: Partial<FileItem>) => Rollback;
  removeFile: (fileId: string) => Rollback;
  patchFolder: (folderId: string, patch: Partial<FolderItem>) => Rollback;
  removeFolder: (folderId: string) => Rollback;
}

/**
 * Single-file mutations and the dialog state that drives them.
 *
 * Each action follows the same shape: open dialog → user confirms → apply the
 * expected result locally → call the API → reconcile with a refresh on
 * success, roll the local edit back and surface the error on failure.
 *
 * The optimistic step matters because the alternative is two sequential
 * round-trips (the mutation, then the refetch) before the row visibly
 * changes, which is what made every vault action feel laggy.
 *
 * Dialogs (rename / delete / transition / move) live here because their state
 * is tightly coupled to the action handlers.
 */
export function useFileActions({
  refresh,
  selectedFile,
  onSelectedFileDeleted,
  rootFolderId,
  currentUser,
  patchFile,
  removeFile,
  patchFolder,
  removeFolder,
}: UseFileActionsOptions) {
  // Rename
  const [renameTarget, setRenameTarget] = useState<DialogTarget | null>(null);
  const [newName, setNewName] = useState("");

  // Delete
  const [deleteTarget, setDeleteTarget] = useState<DialogTarget | null>(null);

  // Transition
  const [transitionTarget, setTransitionTarget] = useState<{
    fileId: string;
    fileName: string;
    /** The state the file is in, so a transition out of Released is recognised. */
    fromState: string;
  } | null>(null);
  const [transitions, setTransitions] = useState<TransitionOption[]>([]);

  // Reopening a released file, or making one obsolete, asks why first
  // (lib/file-reopen.ts). `transitionId` is absent for "Start a revision",
  // which lets the server find the reopen transition itself.
  const [reasonTarget, setReasonTarget] = useState<
    (ReasonTarget & { transitionId?: string }) | null
  >(null);
  const [submittingReason, setSubmittingReason] = useState(false);

  // Move
  const [moveTarget, setMoveTarget] = useState<{ id: string; name: string } | null>(null);
  const [moveFolders, setMoveFolders] = useState<FolderItem[]>([]);
  const [moveDestination, setMoveDestination] = useState<string>("");

  const handleCheckout = useCallback(
    async (fileId: string) => {
      const rollback = patchFile(fileId, {
        isCheckedOut: true,
        checkedOutById: currentUser.id,
        checkedOutBy: { fullName: currentUser.fullName ?? "You" },
      });
      try {
        await fetchJson(`/api/files/${fileId}/checkout`, { method: "POST" });
        toast.success("File checked out");
        refresh();
      } catch (err) {
        rollback();
        toast.error(errorMessage(err));
      }
    },
    [refresh, patchFile, currentUser.id, currentUser.fullName]
  );

  const handleDownload = useCallback(async (fileId: string) => {
    try {
      await downloadVaultFile(fileId);
    } catch (err) {
      toast.error(errorMessage(err) || "Failed to download");
    }
  }, []);

  const handleRename = useCallback(async () => {
    if (!renameTarget || !newName.trim()) return;
    const trimmed = newName.trim();
    // Enter on an unchanged name just closes the dialog.
    if (trimmed === renameTarget.name) {
      setRenameTarget(null);
      return;
    }
    const isFile = renameTarget.type === "file";
    const url = isFile ? `/api/files/${renameTarget.id}/rename` : `/api/folders/${renameTarget.id}`;

    // Close the dialog and show the new name before the request resolves —
    // the rollback restores both if the server rejects it.
    const rollback = isFile
      ? patchFile(renameTarget.id, { name: trimmed })
      : patchFolder(renameTarget.id, { name: trimmed });
    setRenameTarget(null);

    try {
      const result = await fetchJson<{ stalePaths?: number }>(url, {
        method: "PUT",
        body: { name: trimmed },
      });
      if (result?.stalePaths) {
        // The rename landed; some subfolders' stored paths did not follow.
        // Search and the trash show the old path for those until the next
        // rename above them rebuilds it.
        toast.warning(
          `Folder renamed, but ${result.stalePaths} subfolder${result.stalePaths === 1 ? "" : "s"} ` +
            `may show the old path in search. Renaming the folder again will fix it.`
        );
      } else {
        toast.success(`${isFile ? "File" : "Folder"} renamed`);
      }
      refresh();
    } catch (err) {
      rollback();
      toast.error(errorMessage(err));
    }
  }, [renameTarget, newName, refresh, patchFile, patchFolder]);

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    const isFile = deleteTarget.type === "file";
    const url = isFile ? `/api/files/${deleteTarget.id}/delete` : `/api/folders/${deleteTarget.id}`;
    const wasSelected = isFile && selectedFile === deleteTarget.id;

    const rollback = isFile ? removeFile(deleteTarget.id) : removeFolder(deleteTarget.id);
    setDeleteTarget(null);
    if (wasSelected) onSelectedFileDeleted();

    try {
      await fetchJson(url, { method: "DELETE" });
      toast.success(`${isFile ? "File" : "Folder"} deleted`);
      refresh();
    } catch (err) {
      rollback();
      toast.error(errorMessage(err));
    }
  }, [deleteTarget, selectedFile, onSelectedFileDeleted, refresh, removeFile, removeFolder]);

  /**
   * Ask the server to move the file, showing the expected state at once.
   *
   * `toStateName` is where the file is headed, so the row can show it before
   * the answer. If the server comes back with `pendingApproval` the state did
   * *not* change, and the optimistic state is swapped for a PENDING badge.
   * Resolves false when the server refused (the message has been shown).
   */
  const runTransition = useCallback(
    async (
      fileId: string,
      toStateName: string | null,
      url: string,
      body: Record<string, unknown>
    ): Promise<boolean> => {
      const rollback = toStateName ? patchFile(fileId, { lifecycleState: toStateName }) : () => {};
      try {
        // Two possible response shapes: an immediate state change
        // ({ newState }) or a gated approval request ({ pendingApproval }).
        // Pick the toast accordingly so we never render "undefined".
        const d = await fetchJson<{
          newState?: string;
          pendingApproval?: boolean;
          message?: string;
        }>(url, { method: "POST", body });
        if (d.pendingApproval) {
          rollback();
          patchFile(fileId, { approvalStatus: "PENDING" });
          toast.success(d.message || "Approval requested — waiting for reviewers");
        } else if (d.newState) {
          toast.success(`State changed to ${d.newState}`);
        } else {
          toast.success("Transition submitted");
        }
        refresh();
        return true;
      } catch (err) {
        rollback();
        toast.error(errorMessage(err));
        return false;
      }
    },
    [refresh, patchFile]
  );

  /**
   * Make one lifecycle move: from the Change State dialog, or straight from a
   * button on the file's panel.
   */
  const requestTransition = useCallback(
    async (fileId: string, fileName: string, fromState: string, target: TransitionOption) => {
      // Out of the released state, or into Obsolete: the reason dialog first.
      if (transitionNeedsReason(fromState, target.toState.name)) {
        setReasonTarget({
          fileId,
          fileName,
          toState: target.toState.name,
          transitionId: target.id,
        });
        return;
      }
      // A move known to need approval does not change the state yet, so the
      // row is not shown in the new state first only to be put back.
      await runTransition(
        fileId,
        target.approval ? null : target.toState.name,
        `/api/files/${fileId}/transition`,
        { transitionId: target.id }
      );
    },
    [runTransition]
  );

  const handleTransition = useCallback(
    async (transitionId: string) => {
      if (!transitionTarget) return;
      const { fileId, fileName, fromState } = transitionTarget;
      const target = transitions.find((t) => t.id === transitionId);
      setTransitionTarget(null);
      if (!target) return;
      await requestTransition(fileId, fileName, fromState, target);
    },
    [transitionTarget, transitions, requestTransition]
  );

  /** "Start a revision" on a released file: straight to the reason. */
  const startRevision = useCallback((fileId: string, fileName: string) => {
    setReasonTarget({ fileId, fileName, toState: WORK_IN_PROGRESS_STATE });
  }, []);

  const confirmTransitionWithReason = useCallback(
    async (reason: string) => {
      if (!reasonTarget) return;
      const { fileId, toState, transitionId } = reasonTarget;
      setSubmittingReason(true);
      const ok = transitionId
        ? await runTransition(fileId, toState, `/api/files/${fileId}/transition`, {
            transitionId,
            reason,
          })
        : await runTransition(fileId, toState, `/api/files/${fileId}/start-revision`, { reason });
      setSubmittingReason(false);
      // A refusal keeps the dialog, with what was typed, so it can be fixed.
      if (ok) setReasonTarget(null);
    },
    [reasonTarget, runTransition]
  );

  const openTransitionDialog = useCallback(
    async (fileId: string, fileName: string, lifecycleId: string | null) => {
      if (!lifecycleId) {
        toast.error("No lifecycle assigned");
        return;
      }
      try {
        // One read, about the file: the state it is in now, the moves out of
        // it, and which of them need approval and from whom. This used to be
        // two requests in a row, the file and then its lifecycle.
        const data = await fetchJson<{ fromState: string; transitions: TransitionOption[] }>(
          `/api/files/${fileId}/transitions`
        );
        setTransitions(Array.isArray(data.transitions) ? data.transitions : []);
        setTransitionTarget({ fileId, fileName, fromState: data.fromState });
      } catch (err) {
        toast.error(errorMessage(err) || "Failed to load transitions");
      }
    },
    []
  );

  const openMoveDialog = useCallback(
    async (fileId: string, fileName: string) => {
      try {
        const data = await fetchJson<FolderItem[]>(`/api/folders?parentId=${rootFolderId}`);
        setMoveFolders(Array.isArray(data) ? data : []);
        setMoveTarget({ id: fileId, name: fileName });
        setMoveDestination("");
      } catch (err) {
        toast.error(errorMessage(err) || "Failed to load folders");
      }
    },
    [rootFolderId]
  );

  const handleMove = useCallback(async () => {
    if (!moveTarget || !moveDestination) return;
    const { id } = moveTarget;

    // The file is leaving the folder we're looking at, so drop it from the
    // list rather than patching it.
    const rollback = removeFile(id);
    setMoveTarget(null);

    try {
      await fetchJson(`/api/files/${id}/move`, {
        method: "PUT",
        body: { folderId: moveDestination },
      });
      toast.success("File moved");
      refresh();
    } catch (err) {
      rollback();
      toast.error(errorMessage(err));
    }
  }, [moveTarget, moveDestination, refresh, removeFile]);

  return {
    // Rename
    renameTarget,
    setRenameTarget,
    newName,
    setNewName,
    handleRename,

    // Delete
    deleteTarget,
    setDeleteTarget,
    handleDelete,

    // Transition
    transitionTarget,
    setTransitionTarget,
    transitions,
    handleTransition,
    requestTransition,
    openTransitionDialog,
    reasonTarget,
    setReasonTarget,
    submittingReason,
    confirmTransitionWithReason,
    startRevision,

    // Move
    moveTarget,
    setMoveTarget,
    moveFolders,
    moveDestination,
    setMoveDestination,
    handleMove,
    openMoveDialog,

    // Direct actions
    handleCheckout,
    handleDownload,
  };
}

export type FileActions = ReturnType<typeof useFileActions>;
