"use client";
import { HelpButton } from "@/components/help/help-button";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowRightLeft } from "@/components/icons";
import type { VaultBrowserState } from "@/hooks/use-vault-browser";
import { TransitionReasonDialog } from "./transition-reason-dialog";
import { listNames } from "@/lib/file-lifecycle";

interface VaultDialogsProps {
  vault: VaultBrowserState;
}

export function VaultDialogs({ vault }: VaultDialogsProps) {
  return (
    <>
      {/* Rename Dialog */}
      <Dialog
        open={!!vault.renameTarget}
        onOpenChange={(open) => !open && vault.setRenameTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename {vault.renameTarget?.type}</DialogTitle>
            <DialogDescription>
              Enter a new name for &ldquo;{vault.renameTarget?.name}&rdquo;
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="rename">New name</Label>
            <Input
              id="rename"
              value={vault.newName}
              onChange={(e) => vault.setNewName(e.target.value)}
              className="mt-2"
              onKeyDown={(e) => e.key === "Enter" && vault.handleRename()}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => vault.setRenameTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={vault.handleRename}
              disabled={!vault.newName.trim() || vault.newName === vault.renameTarget?.name}
            >
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <AlertDialog
        open={!!vault.deleteTarget}
        onOpenChange={(open) => !open && vault.setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {vault.deleteTarget?.type}?</AlertDialogTitle>
            <AlertDialogDescription>
              {/* Files are soft-deleted and restorable from the trash; folders
                  are not. Saying "cannot be undone" for both was wrong in one
                  direction and needlessly frightening in the other. */}
              {vault.deleteTarget?.type === "file" ? (
                <>
                  Delete &ldquo;{vault.deleteTarget?.name}&rdquo;? It moves to the trash, where you
                  can restore it later.
                </>
              ) : (
                <>
                  Are you sure you want to delete &ldquo;{vault.deleteTarget?.name}&rdquo;? This
                  action cannot be undone.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={vault.handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Download Confirm. Asked before anything is prepared, so it says
          what the page already knows; the size the server counts follows in
          the toast once the user has said yes. */}
      <AlertDialog
        open={!!vault.pendingDownload}
        onOpenChange={(open) => !open && vault.cancelDownload()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {vault.pendingDownload?.kind === "folder"
                ? `Download \u201c${vault.pendingDownload.name}\u201d?`
                : `Download ${vault.pendingDownload?.fileIds.length} files?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {vault.pendingDownload?.kind === "folder"
                ? "This folder and everything inside it, as one ZIP. A large folder can take a few minutes to prepare."
                : `${vault.pendingDownload?.fileIds.length} files, ${vault.pendingDownload?.size}, as one ZIP.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void vault.confirmDownload()}>
              Download
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Transition Dialog */}
      <Dialog
        open={!!vault.transitionTarget}
        onOpenChange={(open) => !open && vault.setTransitionTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <div className="flex items-center gap-1.5">
              <DialogTitle>Change Lifecycle State</DialogTitle>
              <HelpButton article="vault/lifecycle-states" label="How lifecycle states work" />
            </div>
            <DialogDescription>
              Select a transition for &ldquo;{vault.transitionTarget?.fileName}&rdquo;
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-2">
            {vault.transitions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No transitions available from the current state.
              </p>
            ) : (
              vault.transitions.map((t) => (
                <div key={t.id}>
                  <Button
                    variant="outline"
                    className="w-full justify-start"
                    onClick={() => vault.handleTransition(t.id)}
                  >
                    <ArrowRightLeft className="w-4 h-4 mr-2" />
                    {t.name} &rarr; {t.toState.name}
                  </Button>
                  {/* Said before the click: this one starts an approval, and
                      with whom. It used to be a surprise in a toast. */}
                  {t.approval && (
                    <p className="mt-1 ml-1 text-xs text-muted-foreground">
                      Needs approval
                      {t.approval.groups.length > 0 ? ` from ${listNames(t.approval.groups)}` : ""}.
                      The file moves once it is approved.
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Reopening a released file, or making one obsolete: what it will do,
          and why. Keyed by the target so a reason never carries over. */}
      {vault.reasonTarget && (
        <TransitionReasonDialog
          key={`${vault.reasonTarget.fileId}:${vault.reasonTarget.toState}`}
          target={vault.reasonTarget}
          submitting={vault.submittingReason}
          onCancel={() => vault.setReasonTarget(null)}
          onConfirm={(reason) => void vault.confirmTransitionWithReason(reason)}
        />
      )}

      {/* Move Dialog */}
      <Dialog open={!!vault.moveTarget} onOpenChange={(open) => !open && vault.setMoveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move File</DialogTitle>
            <DialogDescription>
              Select a destination folder for &ldquo;{vault.moveTarget?.name}&rdquo;
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Label>Destination folder</Label>
            <Select
              value={vault.moveDestination}
              onValueChange={(v) => vault.setMoveDestination(v ?? "")}
            >
              <SelectTrigger className="mt-2">
                <SelectValue placeholder="Select folder...">
                  {(v) => {
                    const f = vault.moveFolders.find((x) => x.id === v);
                    return f ? f.path || f.name : "Select folder...";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {vault.moveFolders.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.path || f.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => vault.setMoveTarget(null)}>
              Cancel
            </Button>
            <Button onClick={vault.handleMove} disabled={!vault.moveDestination}>
              Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Confirm */}
      <AlertDialog open={vault.showBulkDeleteConfirm} onOpenChange={vault.setShowBulkDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {vault.selectedFiles.size} file(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              The selected files move to the trash, where you can restore them later. Released files
              and files checked out by someone else will be skipped.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={vault.handleBulkDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete All
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
