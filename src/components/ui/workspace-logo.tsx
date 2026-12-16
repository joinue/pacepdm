"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/avatars";

/**
 * A workspace: its logo, or its initials when it has none.
 *
 * A rounded square rather than a circle, so a workspace never reads as a
 * person. Like `UserAvatar`, the initials are always drawn and the logo is
 * laid over them, so a logo that fails to load leaves the initials showing.
 */
const SIZES = {
  sm: "size-5 rounded-sm text-xs leading-none",
  default: "size-8 rounded-md text-xs",
  xl: "size-16 rounded-lg text-xl",
} as const;

export function WorkspaceLogo({
  name,
  logoUrl,
  size = "default",
  className,
}: {
  name: string | null | undefined;
  logoUrl: string | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden border border-border bg-muted font-medium text-muted-foreground",
        SIZES[size],
        className
      )}
      aria-hidden="true"
    >
      {initials(name)}
      {logoUrl && logoUrl !== failedSrc && (
        // A small WebP served with a year's cache: the optimizer has nothing to add.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt=""
          className="absolute inset-0 size-full object-cover"
          onError={() => setFailedSrc(logoUrl)}
        />
      )}
    </span>
  );
}
