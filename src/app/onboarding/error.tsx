"use client";

import { RouteError } from "@/components/ui/route-error";

export default function OnboardingError({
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
      title="Your workspace could not be loaded"
      description="Nothing has been changed. Try again, and if it keeps happening, sign out and back in."
    />
  );
}
