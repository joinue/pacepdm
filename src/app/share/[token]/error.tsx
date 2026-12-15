"use client";

import { RouteError } from "@/components/ui/route-error";

/**
 * The share viewer is the one page an outsider sees, and it sits outside the
 * dashboard, so nothing stood between a crash in it and `global-error.tsx`:
 * a supplier opening a link was told "PACE PDM could not start".
 */
export default function ShareError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Couldn't show this shared item"
      description="Something went wrong while displaying it. Try again, or ask the person who shared it to send a new link."
    />
  );
}
