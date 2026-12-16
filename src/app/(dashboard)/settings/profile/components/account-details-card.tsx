"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { NAME_MAX_LENGTH, tidyName } from "@/lib/person-name";

export const PROFILE_URL = "/api/profile";

/**
 * Who you are in this workspace. The name is yours to change; the email, the
 * role and the workspace are shown, and are an admin's to change.
 *
 * The header and every avatar read the name from the server-rendered layout,
 * so a saved name is followed by a refresh of that, not by patching a copy.
 */
export function AccountDetailsCard() {
  const user = useTenantUser();
  const router = useRouter();
  // What the server last agreed to. The layout's copy catches up a moment
  // after a save, and comparing against that one would re-enable the button
  // in between.
  const [saved, setSaved] = useState(user.fullName);
  const [name, setName] = useState(user.fullName);
  const [saving, setSaving] = useState(false);

  const tidied = tidyName(name);
  const changed = tidied !== saved;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!changed || tidied.length === 0) return;

    setSaving(true);
    try {
      const result = await fetchJson<{ fullName: string }>(PROFILE_URL, {
        method: "PATCH",
        body: { fullName: tidied },
      });
      setSaved(result.fullName);
      setName(result.fullName);
      toast.success("Name updated");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Account Details</CardTitle>
        <CardDescription>Your name, and your place in this workspace</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={handleSubmit} className="space-y-2">
          <Label htmlFor="fullName">Name</Label>
          <div className="flex gap-2">
            <Input
              id="fullName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={NAME_MAX_LENGTH}
              autoComplete="name"
              required
            />
            <Button type="submit" disabled={saving || !changed || tidied.length === 0}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Shown wherever you appear: approvals, comments, the audit log.
          </p>
        </form>
        <div className="grid grid-cols-2 gap-y-3 text-sm">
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
  );
}
