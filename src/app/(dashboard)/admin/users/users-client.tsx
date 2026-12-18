"use client";
import { HelpButton } from "@/components/help/help-button";

import { useOpenOnQuery } from "@/hooks/use-open-on-query";
import { useMemo, useState } from "react";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSortHead,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { FormattedDate } from "@/components/ui/formatted-date";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AlertTriangle, MailPlus, MoreHorizontal, UserMinus, UserPlus } from "@/components/icons";
import { toast } from "sonner";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { DataToolbar, FilterSegments } from "@/components/ui/data-toolbar";
import { EmptyState } from "@/components/ui/empty-state";
import { UserAvatar } from "@/components/ui/user-avatar";
import { sortRows, useTableSort } from "@/hooks/use-table-sort";
import { SearchX } from "@/components/icons";

interface User {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
  createdAt: string;
  /**
   * When the person set their password (or was added with an account that
   * already worked). Null means invited and not yet in — which used to render
   * as "Active", "Joined <the day the email went out>".
   */
  acceptedAt: string | null;
  role: { id: string; name: string } | null;
}

/** Still holding an invitation rather than an account they can sign in to. */
export const isPending = (user: Pick<User, "acceptedAt">) => user.acceptedAt === null;

/** Which status filter a member falls under. */
function statusOf(u: User): "active" | "invited" | "inactive" {
  return !u.isActive ? "inactive" : isPending(u) ? "invited" : "active";
}

interface Role {
  id: string;
  name: string;
}

export function UsersClient({
  users: initialUsers,
  roles,
  currentUserId,
}: {
  users: User[];
  roles: Role[];
  currentUserId: string;
}) {
  const [users, setUsers] = useState(initialUsers);
  const [showInvite, setShowInvite] = useState(false);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [roleId, setRoleId] = useState("");
  const [loading, setLoading] = useState(false);

  // Deactivation confirmation
  const [deactivateTarget, setDeactivateTarget] = useState<User | null>(null);

  // Removal confirmation — distinct from deactivation. The row is kept for
  // their history but hidden; inviting them again brings it back.
  const [removeTarget, setRemoveTarget] = useState<User | null>(null);
  const [removing, setRemoving] = useState(false);

  const [resendingId, setResendingId] = useState<string | null>(null);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);

    try {
      const data = await fetchJson<{ alreadyExisted: boolean; resent: boolean; user: User }>(
        "/api/users/invite",
        {
          method: "POST",
          body: { email, fullName, roleId },
        }
      );

      const withRole = { ...data.user, role: roles.find((r) => r.id === roleId) || null };

      if (data.resent) {
        // The address already had a pending invitation, so this was a resend
        // and the row already exists; it takes the restated name and role.
        toast.success(`Invitation re-sent to ${email}`);
        setUsers((prev) => prev.map((u) => (u.id === withRole.id ? withRole : u)));
      } else {
        toast.success(
          data.alreadyExisted
            ? `Added to workspace. ${fullName} already has an account, so we emailed them how to sign in.`
            : `Invitation email sent to ${email}`
        );
        setUsers((prev) => [...prev, withRole]);
      }
      resetAndClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function resendInvite(user: User) {
    setResendingId(user.id);
    try {
      await fetchJson(`/api/users/${user.id}/resend-invite`, { method: "POST" });
      toast.success(`Invitation re-sent to ${user.email}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setResendingId(null);
    }
  }

  function resetAndClose() {
    setShowInvite(false);
    setEmail("");
    setFullName("");
    setRoleId("");
  }

  function handleStatusClick(user: User) {
    if (!user.isActive) {
      // Reactivation — no confirmation needed
      void setActive(user.id, true);
      return;
    }
    // Deactivation — show confirmation dialog
    setDeactivateTarget(user);
  }

  async function confirmDeactivate() {
    if (!deactivateTarget) return;
    await setActive(deactivateTarget.id, false);
    setDeactivateTarget(null);
  }

  async function setActive(userId: string, isActive: boolean) {
    try {
      const data = await fetchJson<{ releasedCheckouts?: number }>(`/api/users/${userId}`, {
        method: "PATCH",
        body: { isActive },
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, isActive } : u)));
      if (!isActive && (data.releasedCheckouts ?? 0) > 0) {
        toast.success(
          `User deactivated. ${data.releasedCheckouts} checked-out file${data.releasedCheckouts === 1 ? "" : "s"} released.`
        );
      } else {
        toast.success(`User ${isActive ? "activated" : "deactivated"}`);
      }
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function confirmRemove() {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const data = await fetchJson<{ releasedCheckouts?: number }>(
        `/api/users/${removeTarget.id}`,
        { method: "DELETE" }
      );
      setUsers((prev) => prev.filter((u) => u.id !== removeTarget.id));
      if ((data.releasedCheckouts ?? 0) > 0) {
        toast.success(
          `${removeTarget.fullName} removed. ${data.releasedCheckouts} checked-out file${data.releasedCheckouts === 1 ? "" : "s"} released.`
        );
      } else {
        toast.success(`${removeTarget.fullName} removed from workspace`);
      }
      setRemoveTarget(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemoving(false);
    }
  }

  async function changeRole(user: User, newRoleId: string) {
    if (user.role?.id === newRoleId) return;
    const newRole = roles.find((r) => r.id === newRoleId);
    if (!newRole) return;

    // Optimistically swap; revert on failure so the dropdown reflects
    // server truth (e.g., privilege ceiling rejected the change).
    const previousRole = user.role;
    setUsers((prev) =>
      prev.map((u) =>
        u.id === user.id ? { ...u, role: { id: newRole.id, name: newRole.name } } : u
      )
    );

    try {
      await fetchJson(`/api/users/${user.id}`, {
        method: "PATCH",
        body: { roleId: newRoleId },
      });
      toast.success(`${user.fullName} is now ${newRole.name}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, role: previousRole } : u)));
    }
  }

  // `/admin/users?invite=1`, from the getting-started checklist, opens Invite.
  useOpenOnQuery("invite", () => setShowInvite(true));

  // The whole workspace is here (the page reads every member), so search,
  // the status filter and the sort all run in the browser.
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "invited" | "inactive">("all");
  const { sort, toggle: toggleSort } = useTableSort<"name" | "role" | "joined">({
    key: "name",
    dir: "asc",
  });
  const statusCounts = useMemo(() => {
    const counts = { all: users.length, active: 0, invited: 0, inactive: 0 };
    for (const u of users) counts[statusOf(u)] += 1;
    return counts;
  }, [users]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = users.filter(
      (u) =>
        (status === "all" || statusOf(u) === status) &&
        (!q || u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    );
    return sortRows(matching, sort, {
      name: (u) => u.fullName,
      role: (u) => u.role?.name,
      joined: (u) => Date.parse(u.createdAt),
    });
  }, [users, query, status, sort]);

  return (
    <PageContainer>
      <PageHeader
        help={
          <HelpButton article="workspace-admin/users-and-roles" label="How users and roles work" />
        }
        title="Users"
        actions={
          <>
            <HeaderAction
              icon={UserPlus}
              label="Invite User"
              shortLabel="Invite"
              onClick={() => setShowInvite(true)}
            />
          </>
        }
      />

      <DataToolbar
        search={{
          value: query,
          onChange: setQuery,
          placeholder: "Search people",
          label: "Search by name or email",
        }}
        filters={
          <FilterSegments
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "All", count: statusCounts.all },
              { value: "active", label: "Active", count: statusCounts.active },
              { value: "invited", label: "Invited", count: statusCounts.invited },
              { value: "inactive", label: "Inactive", count: statusCounts.inactive },
            ]}
          />
        }
      />

      {shown.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="Nobody matches"
          description="Try another name or email, or choose All."
        />
      ) : (
        <Table variant="flat" className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableSortHead sortKey="name" sort={sort} onSort={toggleSort}>
                Name
              </TableSortHead>
              <TableSortHead
                sortKey="role"
                sort={sort}
                onSort={toggleSort}
                className="w-36 sm:w-52"
              >
                Role
              </TableSortHead>
              <TableHead className="hidden w-28 sm:table-cell">Status</TableHead>
              <TableSortHead
                sortKey="joined"
                sort={sort}
                onSort={toggleSort}
                firstDir="desc"
                className="hidden w-40 lg:table-cell"
              >
                Joined
              </TableSortHead>
              <TableHead className="w-10 text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((user) => {
              // Self-row uses a read-only badge — the API rejects
              // self-role-change anyway, no point showing an input that
              // would only ever 400.
              const isSelf = user.id === currentUserId;
              return (
                <TableRow key={user.id}>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar userId={user.id} name={user.fullName} />
                      <div className="min-w-0">
                        <p className="truncate font-medium" title={user.fullName}>
                          {user.fullName}
                        </p>
                        <p className="truncate text-xs text-muted-foreground" title={user.email}>
                          {user.email}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    {isSelf ? (
                      <Badge variant="secondary">{user.role?.name}</Badge>
                    ) : (
                      <Select
                        value={user.role?.id ?? ""}
                        onValueChange={(v) => v && changeRole(user, v)}
                      >
                        <SelectTrigger className="w-full" aria-label={`Role for ${user.fullName}`}>
                          <SelectValue placeholder="—">
                            {(value) => roles.find((r) => r.id === value)?.name ?? "—"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {roles.map((role) => (
                            <SelectItem key={role.id} value={role.id}>
                              {role.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    {isPending(user) && user.isActive ? (
                      // Nothing to toggle yet: revoking a pending invitation
                      // is "Remove from workspace" in the row's menu.
                      <Badge variant="outline" title="Invited — has not set a password yet">
                        Invited
                      </Badge>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="-ml-2 h-auto px-2 py-0.5"
                        onClick={() => handleStatusClick(user)}
                      >
                        <Badge variant={user.isActive ? "default" : "destructive"}>
                          {user.isActive ? "Active" : "Inactive"}
                        </Badge>
                      </Button>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">
                    {isPending(user) ? (
                      <span>
                        Invited <FormattedDate date={user.createdAt} variant="date" />
                      </span>
                    ) : (
                      <FormattedDate date={user.createdAt} variant="date" />
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {!isSelf && (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button variant="ghost" size="icon-xs">
                              <MoreHorizontal className="h-4 w-4" />
                              <span className="sr-only">Open actions</span>
                            </Button>
                          }
                        />
                        <DropdownMenuContent align="end">
                          {isPending(user) && user.isActive && (
                            <DropdownMenuItem
                              onClick={() => resendInvite(user)}
                              disabled={resendingId === user.id}
                            >
                              <MailPlus className="h-4 w-4" />
                              {resendingId === user.id ? "Sending…" : "Resend invitation"}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => setRemoveTarget(user)}
                          >
                            <UserMinus className="h-4 w-4" />
                            {isPending(user) ? "Revoke invitation" : "Remove from workspace"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={showInvite}
        onOpenChange={(open) => {
          if (!open) resetAndClose();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <div className="flex items-center gap-1.5">
              <DialogTitle>Invite User</DialogTitle>
              <HelpButton article="getting-started/invite-your-team" label="How inviting works" />
            </div>
            <DialogDescription>
              They&apos;ll receive an email with a link to set their password. Inviting an address
              that is already invited sends the link again.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleInvite}>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="invName">Full Name</Label>
                <Input
                  id="invName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jane Smith"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="invEmail">Email</Label>
                <Input
                  id="invEmail"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="jane@company.com"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="invRole">Role</Label>
                <Select value={roleId} onValueChange={(v) => setRoleId(v ?? "")}>
                  <SelectTrigger id="invRole">
                    <SelectValue placeholder="Select role...">
                      {(value) => roles.find((r) => r.id === value)?.name ?? "Select role..."}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {roles.map((role) => (
                      <SelectItem key={role.id} value={role.id}>
                        {role.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={resetAndClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={loading || !roleId}>
                {loading ? "Inviting..." : "Invite"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Deactivation confirmation */}
      <Dialog
        open={!!deactivateTarget}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate user</DialogTitle>
            <DialogDescription>
              Are you sure you want to deactivate {deactivateTarget?.fullName}?
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="flex items-start gap-3 rounded-lg bg-warning/10 p-3">
              <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
              <div className="text-sm space-y-1">
                <p>This user will be immediately logged out and unable to sign back in.</p>
                <p>
                  Any files they have checked out will be automatically released so other team
                  members can edit them.
                </p>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              Their data (files, parts, BOMs, ECOs) will be preserved. You can reactivate them at
              any time.
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeactivateTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDeactivate}>
              Deactivate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Removal confirmation. Distinct copy from deactivation so admins
          don't conflate the two. */}
      <Dialog
        open={!!removeTarget}
        onOpenChange={(open) => {
          if (!open && !removing) setRemoveTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {removeTarget && isPending(removeTarget)
                ? "Revoke invitation"
                : "Remove user from workspace"}
            </DialogTitle>
            <DialogDescription>
              {removeTarget && isPending(removeTarget)
                ? `Withdraw the invitation to ${removeTarget.fullName}?`
                : `Are you sure you want to remove ${removeTarget?.fullName}?`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {removeTarget && isPending(removeTarget) ? (
              <p className="text-sm text-muted-foreground">
                Their invitation link will stop working. You can invite them again at any time.
              </p>
            ) : (
              <>
                <div className="flex items-start gap-3 rounded-lg bg-destructive/10 p-3">
                  <AlertTriangle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                  <div className="text-sm space-y-1">
                    <p>
                      They lose access to this workspace and leave the user list and their approval
                      groups.
                    </p>
                    <p>
                      Any files they have checked out will be released. To restore access, invite
                      them again.
                    </p>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">
                  Their name stays on everything they did here: files, parts, BOMs, ECOs, approvals
                  and the audit log.
                </p>
              </>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={removing}
              onClick={() => setRemoveTarget(null)}
            >
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={removing} onClick={confirmRemove}>
              {removing
                ? "Removing..."
                : removeTarget && isPending(removeTarget)
                  ? "Revoke"
                  : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
