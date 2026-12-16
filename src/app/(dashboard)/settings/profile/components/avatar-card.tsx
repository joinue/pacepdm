"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAvatars } from "@/components/providers/avatar-provider";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { errorMessage, fetchJson, uploadFile } from "@/lib/api-client";
import { AVATAR_ACCEPT, AVATAR_MAX_BYTES, PROFILE_AVATAR_URL } from "@/lib/avatars";

/**
 * Where someone sets, changes or removes their own profile picture.
 *
 * The change shows at once, here and in the header, from the file the
 * browser already holds; the upload follows. If the server refuses it, the
 * picture goes back to what it was and the server's reason is shown.
 */
export function AvatarCard() {
  const user = useTenantUser();
  const { urlFor, setOwn } = useAvatars();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const current = urlFor(user.id);

  async function handleSelect(file: File) {
    // Checked here as well as on the server, so nobody waits for a 30 MB
    // upload to finish to learn it was never going to be accepted.
    if (file.size > AVATAR_MAX_BYTES) {
      toast.error(`Image is too large (max ${Math.round(AVATAR_MAX_BYTES / 1024 / 1024)} MB)`);
      return;
    }

    const before = current;
    const preview = URL.createObjectURL(file);
    setOwn(preview);
    setBusy(true);
    try {
      const { avatarUrl } = await uploadFile<{ avatarUrl: string }>(PROFILE_AVATAR_URL, file);
      setOwn(avatarUrl);
      toast.success("Profile picture updated");
    } catch (err) {
      setOwn(before);
      toast.error(errorMessage(err));
    } finally {
      URL.revokeObjectURL(preview);
      setBusy(false);
    }
  }

  async function handleRemove() {
    const before = current;
    setOwn(null);
    setBusy(true);
    try {
      await fetchJson(PROFILE_AVATAR_URL, { method: "DELETE" });
      toast.success("Profile picture removed");
    } catch (err) {
      setOwn(before);
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile Picture</CardTitle>
        <CardDescription>
          Shown beside your name wherever you appear in the workspace
        </CardDescription>
      </CardHeader>
      <CardContent className="flex items-center gap-4">
        <UserAvatar userId={user.id} name={user.fullName} size="xl" />
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              {busy ? "Saving…" : current ? "Change picture" : "Upload picture"}
            </Button>
            {current && (
              <Button type="button" variant="ghost" disabled={busy} onClick={handleRemove}>
                Remove
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            PNG, JPEG, WebP or GIF, up to {Math.round(AVATAR_MAX_BYTES / 1024 / 1024)} MB. It is
            cropped to a square.
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={AVATAR_ACCEPT}
          aria-label="Choose a profile picture"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Reset first: picking the same file again after a failed upload must still fire.
            e.target.value = "";
            if (file) void handleSelect(file);
          }}
        />
      </CardContent>
    </Card>
  );
}
