"use client";

import { RouteError } from "@/components/ui/route-error";

export default function ProjectsError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <RouteError error={error} retry={retry} title="The project board could not be loaded" />;
}
