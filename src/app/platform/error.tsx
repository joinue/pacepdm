"use client";

import { RouteError } from "@/components/ui/route-error";

/** A throw from a portal page; the portal's header stays. */
export default function PlatformError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <RouteError error={error} retry={retry} />;
}
