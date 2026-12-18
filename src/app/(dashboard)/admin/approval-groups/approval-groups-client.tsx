"use client";
import { HelpButton } from "@/components/help/help-button";

import { HelpArticleLink } from "@/components/help/help-article-link";
import { useState, useMemo } from "react";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { Archive, ArchiveRestore, Plus, Shield, Trash2, UsersIcon, X } from "@/components/icons";
import { toast } from "sonner";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { CardStackSkeleton } from "@/components/ui/page-skeleton";
import { PageContainer } from "@/components/ui/page-container";

interface User {
  id: string;
  fullName: string;
  email: string;
}

interface GroupMember {
  id: string;
  userId: string;
  user: { id: string; fullName: string; email: string };
}

interface ApprovalGroup {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  usageCount: number;
  members: GroupMember[];
}

export function ApprovalGroupsClient({ users }: { users: User[] }) {
  const {
    data: groupData,
    error,
    refetch: loadGroups,
  } = useFetch<ApprovalGroup[]>("/api/approval-groups");
  const groups = useMemo(() => groupData ?? [], [groupData]);

  const [showCreate, setShowCreate] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ApprovalGroup | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [addMemberGroup, setAddMemberGroup] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const { activeGroups, archivedGroups } = useMemo(
    () => ({
      activeGroups: groups.filter((g) => g.isActive),
      archivedGroups: groups.filter((g) => !g.isActive),
    }),
    [groups]
  );

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await fetchJson("/api/approval-groups", {
        method: "POST",
        body: { name, description },
      });
      toast.success("Group created");
      setShowCreate(false);
      setName("");
      setDescription("");
      loadGroups();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      const result = await fetchJson<{ archived?: boolean }>(
        `/api/approval-groups/${deleteTarget.id}`,
        { method: "DELETE" }
      );
      toast.success(result.archived ? "Group archived" : "Group deleted");
      setDeleteTarget(null);
      loadGroups();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function handleRestore(groupId: string) {
    try {
      await fetchJson(`/api/approval-groups/${groupId}`, {
        method: "PATCH",
        body: { isActive: true },
      });
      toast.success("Group restored");
      loadGroups();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function handleAddMember() {
    if (!addMemberGroup || !selectedUser) return;
    try {
      await fetchJson(`/api/approval-groups/${addMemberGroup}/members`, {
        method: "POST",
        body: { userId: selectedUser },
      });
      toast.success("Member added");
      setAddMemberGroup(null);
      setSelectedUser("");
      loadGroups();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function handleRemoveMember(groupId: string, userId: string) {
    try {
      await fetchJson(`/api/approval-groups/${groupId}/members`, {
        method: "DELETE",
        body: { userId },
      });
      toast.success("Member removed");
      loadGroups();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  function renderGroupCard(group: ApprovalGroup, archived = false) {
    return (
      <Card key={group.id} className={archived ? "opacity-70" : undefined}>
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between">
            <div className="min-w-0 flex-1">
              <CardTitle className="text-base flex items-center gap-2">
                <Shield className="w-4 h-4 text-primary shrink-0" />
                <span className="truncate">{group.name}</span>
                {group.usageCount > 0 && (
                  <Badge variant="secondary" className="text-xs font-normal">
                    {group.usageCount} step{group.usageCount === 1 ? "" : "s"}
                  </Badge>
                )}
              </CardTitle>
              {group.description && (
                <CardDescription className="mt-1">{group.description}</CardDescription>
              )}
            </div>
            {archived ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                title="Restore"
                onClick={() => handleRestore(group.id)}
              >
                <ArchiveRestore className="w-3.5 h-3.5" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0 text-destructive"
                title={group.usageCount > 0 ? "Archive" : "Delete"}
                onClick={() => setDeleteTarget(group)}
              >
                {group.usageCount > 0 ? (
                  <Archive className="w-3.5 h-3.5" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-muted-foreground">Members</p>
              {!archived && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 text-xs px-2"
                  onClick={() => {
                    setAddMemberGroup(group.id);
                    setSelectedUser("");
                  }}
                >
                  <Plus className="w-3 h-3 mr-1" />
                  Add
                </Button>
              )}
            </div>
            {group.members.length === 0 ? (
              <p className="text-xs text-muted-foreground italic py-2">No members yet</p>
            ) : (
              <div className="space-y-1">
                {group.members.map((member) => (
                  <div key={member.id} className="flex items-center justify-between py-1">
                    <div>
                      <span className="text-sm">{member.user.fullName}</span>
                      <span className="text-xs text-muted-foreground ml-2">
                        {member.user.email}
                      </span>
                    </div>
                    {!archived && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        onClick={() => handleRemoveMember(group.id, member.userId)}
                      >
                        <X className="w-3 h-3" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  const willArchive = (deleteTarget?.usageCount ?? 0) > 0;

  return (
    <PageContainer>
      <PageHeader
        help={
          <HelpButton
            article="changes-and-approvals/approval-workflows"
            label="How approval groups and workflows work"
          />
        }
        title="Approval Groups"
        description={
          <>
            Manage groups of users. Attach groups to approval steps in Admin → Workflows.{" "}
            <HelpArticleLink article="changes-and-approvals/approval-workflows">
              How groups and workflows fit
            </HelpArticleLink>
          </>
        }
        actions={
          <>
            <HeaderAction
              icon={Plus}
              label="New Group"
              shortLabel="New"
              onClick={() => setShowCreate(true)}
            />
          </>
        }
      />

      {/* Active groups */}
      {error ? (
        <Card>
          <CardContent className="py-8 text-center text-destructive text-sm">
            {errorMessage(error)}
          </CardContent>
        </Card>
      ) : groupData === null ? (
        // Nothing has loaded yet. Without this the page said "No active
        // approval groups" until the first request came back.
        <CardStackSkeleton count={4} columns="two" />
      ) : activeGroups.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            <UsersIcon className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <p className="text-sm">
              No active approval groups. Create one to set up approval workflows.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {activeGroups.map((g) => renderGroupCard(g))}
        </div>
      )}

      {/* Archived groups */}
      {archivedGroups.length > 0 && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setShowArchived((s) => !s)}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>
              {showArchived ? "Hide" : "Show"} archived ({archivedGroups.length})
            </span>
          </button>
          {showArchived && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {archivedGroups.map((g) => renderGroupCard(g, true))}
            </div>
          )}
        </div>
      )}

      {/* Create dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Approval Group</DialogTitle>
            <DialogDescription>
              Create a group of users who can approve transitions.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate}>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Group Name</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder='e.g., "Quality Review"'
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>Description (optional)</Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What does this group approve?"
                  rows={2}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={loading || !name.trim()}>
                {loading ? "Creating..." : "Create"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add member dialog */}
      <Dialog open={!!addMemberGroup} onOpenChange={(open) => !open && setAddMemberGroup(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Member</DialogTitle>
            <DialogDescription>Select a user to add to this approval group.</DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Select value={selectedUser} onValueChange={(v) => setSelectedUser(v ?? "")}>
              <SelectTrigger>
                <SelectValue placeholder="Select user...">
                  {(v) => {
                    const u = users.find((x) => x.id === v);
                    return u ? `${u.fullName} (${u.email})` : "Select user...";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {users.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.fullName} ({u.email})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddMemberGroup(null)}>
              Cancel
            </Button>
            <Button onClick={handleAddMember} disabled={!selectedUser}>
              Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete / archive confirm — copy adapts to whether the group is in use */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {willArchive ? "Archive approval group?" : "Delete approval group?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {willArchive ? (
                <>
                  &quot;{deleteTarget?.name}&quot; is referenced by {deleteTarget?.usageCount}{" "}
                  workflow step
                  {deleteTarget?.usageCount === 1 ? "" : "s"}, so it will be archived instead of
                  deleted to preserve the audit trail. It will no longer appear in workflow pickers
                  and can be restored later from the archived section.
                </>
              ) : (
                <>
                  This group has never been used. It will be permanently deleted along with its
                  members.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className={
                willArchive
                  ? undefined
                  : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
              }
            >
              {willArchive ? "Archive" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
