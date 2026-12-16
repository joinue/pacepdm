"use client";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { AvatarCard } from "./components/avatar-card";

export function ProfileView() {
  const user = useTenantUser();
  return (
    <div className="space-y-6">
      <AvatarCard />
      <Card>
        <CardHeader>
          <CardTitle>Account Details</CardTitle>
          <CardDescription>Your workspace and role information</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-y-3 text-sm">
            <span className="text-muted-foreground">Name</span>
            <span className="font-medium">{user.fullName}</span>
            <span className="text-muted-foreground">Email</span>
            <span className="font-medium">{user.email}</span>
            <span className="text-muted-foreground">Role</span>
            <span>
              <Badge variant="secondary">{user.role}</Badge>
            </span>
            <span className="text-muted-foreground">Workspace</span>
            <span className="font-medium">{user.tenantName}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
