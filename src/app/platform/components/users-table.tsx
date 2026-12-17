"use client";

import { useMemo, useState } from "react";
import type { PlatformUser } from "@/lib/platform-data";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { FormattedDate } from "@/components/ui/formatted-date";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/** The users list, filtered as you type by name, email or workspace. */
export function UsersTable({ users }: { users: PlatformUser[] }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      [u.fullName, u.email, u.workspace ?? ""].some((v) => v.toLowerCase().includes(q))
    );
  }, [users, query]);

  return (
    <div className="space-y-3">
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by name, email or workspace"
        aria-label="Search users"
        className="w-full sm:max-w-sm"
      />
      {shown.length === 0 ? (
        <EmptyState title={users.length === 0 ? "No users yet" : "Nobody matches that"} />
      ) : (
        <Table variant="flat">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead className="hidden md:table-cell">Email</TableHead>
              <TableHead className="hidden md:table-cell">Workspace</TableHead>
              <TableHead className="hidden lg:table-cell">Role</TableHead>
              <TableHead className="hidden sm:table-cell">Joined</TableHead>
              <TableHead className="hidden sm:table-cell">Last sign-in</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((user) => (
              <TableRow key={user.id}>
                <TableCell className="max-w-0 font-medium md:max-w-none">
                  <span className="flex items-center gap-2">
                    <span className="truncate">{user.fullName}</span>
                    {!user.isActive && <Badge variant="muted">Deactivated</Badge>}
                  </span>
                  {/* On a phone the other columns are hidden, so who and where
                      ride under the name. */}
                  <span className="block truncate text-xs font-normal text-muted-foreground md:hidden">
                    {[user.email, user.workspace].filter(Boolean).join(" · ")}
                  </span>
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">
                  {user.email}
                </TableCell>
                <TableCell className="hidden md:table-cell">{user.workspace ?? "—"}</TableCell>
                <TableCell className="hidden lg:table-cell text-muted-foreground">
                  {user.role ?? "—"}
                </TableCell>
                <TableCell className="hidden sm:table-cell text-muted-foreground">
                  <FormattedDate date={user.createdAt} variant="date" />
                </TableCell>
                <TableCell className="hidden sm:table-cell text-muted-foreground">
                  {user.lastSignInAt ? <FormattedDate date={user.lastSignInAt} /> : "Never"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
