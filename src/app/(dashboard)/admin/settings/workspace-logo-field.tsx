"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { WorkspaceLogo } from "@/components/ui/workspace-logo";
import { errorMessage, fetchJson, uploadFile } from "@/lib/api-client";
import {
  WORKSPACE_LOGO_ACCEPT,
  WORKSPACE_LOGO_MAX_BYTES,
  WORKSPACE_LOGO_SETTINGS_URL,
} from "@/lib/workspace-logo";

/**
 * Where an admin sets, changes or removes the workspace's logo.
 *
 * The change shows here at once, from the file the browser already holds;
 * the upload follows. If the server refuses it, the logo goes back to what it
 * was. Once it lands, the page's server data is refreshed so the header shows
 * it too.
 */
export function WorkspaceLogoField({
  name,
  initialLogoUrl,
}: {
  name: string;
  initialLogoUrl: string | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [logoUrl, setLogoUrl] = useState(initialLogoUrl);
  const [busy, setBusy] = useState(false);
  const maxMb = Math.round(WORKSPACE_LOGO_MAX_BYTES / 1024 / 1024);

  async function handleSelect(file: File) {
    if (file.size > WORKSPACE_LOGO_MAX_BYTES) {
      toast.error(`Image is too large (max ${maxMb} MB)`);
      return;
    }
    const before = logoUrl;
    const preview = URL.createObjectURL(file);
    setLogoUrl(preview);
    setBusy(true);
    try {
      const res = await uploadFile<{ logoUrl: string }>(WORKSPACE_LOGO_SETTINGS_URL, file);
      setLogoUrl(res.logoUrl);
      toast.success("Workspace logo updated");
      router.refresh();
    } catch (err) {
      setLogoUrl(before);
      toast.error(errorMessage(err));
    } finally {
      URL.revokeObjectURL(preview);
      setBusy(false);
    }
  }

  async function handleRemove() {
    const before = logoUrl;
    setLogoUrl(null);
    setBusy(true);
    try {
      await fetchJson(WORKSPACE_LOGO_SETTINGS_URL, { method: "DELETE" });
      toast.success("Workspace logo removed");
      router.refresh();
    } catch (err) {
      setLogoUrl(before);
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label>Logo</Label>
      <div className="flex items-center gap-4">
        <WorkspaceLogo name={name} logoUrl={logoUrl} size="xl" />
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              {busy ? "Saving…" : logoUrl ? "Change logo" : "Upload logo"}
            </Button>
            {logoUrl && (
              <Button type="button" variant="ghost" disabled={busy} onClick={handleRemove}>
                Remove
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            PNG, JPEG, WebP or GIF, up to {maxMb} MB. Shown beside the workspace name for everyone
            in it.
          </p>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={WORKSPACE_LOGO_ACCEPT}
        aria-label="Choose a workspace logo"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handleSelect(file);
        }}
      />
    </div>
  );
}
