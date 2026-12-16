"use client";

import * as React from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useAvatars } from "@/components/providers/avatar-provider";
import { initials } from "@/lib/avatars";

/**
 * A person: their profile picture, or their initials when they have none.
 *
 * Use this wherever a member of the workspace is drawn as a circle. Do not
 * compose `Avatar` and `AvatarFallback` by hand for a person: that is how
 * five screens came to draw initials four different ways, and how a picture
 * would have had to be added five times.
 *
 * The caller passes who (`userId`, `name`); where the picture comes from is
 * this component's business. See `AvatarProvider`.
 *
 * The initials are always drawn and the picture is laid over them, rather
 * than swapping one for the other when the image has loaded. A cached
 * picture then paints with the row it belongs to, with no frame of initials
 * first, and a picture that fails to load leaves the initials showing instead
 * of a broken image.
 */
interface UserAvatarProps extends Omit<React.ComponentProps<typeof Avatar>, "children"> {
  /** The `tenant_users` id. Null for a system event, or a person nobody can name. */
  userId: string | null | undefined;
  /** Their name, for the initials. */
  name: string | null | undefined;
  /** Drawn instead of initials when there is nobody: the bell on a system notification. */
  fallback?: React.ReactNode;
  /** Type size and tint of the initials, where a call site's row needs its own. */
  fallbackClassName?: string;
}

export function UserAvatar({
  userId,
  name,
  fallback,
  fallbackClassName,
  ...avatarProps
}: UserAvatarProps) {
  const src = useAvatars().urlFor(userId);
  // The address that failed, not a flag: a new picture gets its own attempt.
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);

  return (
    <Avatar {...avatarProps}>
      <AvatarFallback className={fallbackClassName}>{fallback ?? initials(name)}</AvatarFallback>
      {src && src !== failedSrc && (
        // Already a 256px WebP served with a year's cache: the optimizer has
        // nothing to add.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          // Empty: the initials underneath are still read out, and the name
          // itself is nearly always written beside the circle.
          alt=""
          className="absolute inset-0 size-full rounded-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      )}
    </Avatar>
  );
}
