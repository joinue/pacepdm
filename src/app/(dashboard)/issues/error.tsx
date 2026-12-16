"use client";

import { RouteError } from "@/components/ui/route-error";

export default function IssuesError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <RouteError error={error} retry={retry} title="Could not load the issues" />;
}
