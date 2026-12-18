"use client";

import { useEffect, useState } from "react";
import { Check } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * What a new workspace is given, as it is being made. The server builds it in
 * one request, so the list advances on a timer while that runs and the last
 * item waits for the answer: nothing is shown as finished before it is.
 */
const ITEMS = [
  "Your vault",
  "Roles: Admin, Manager, Engineer and Viewer",
  "A lifecycle from WIP to Released",
  "Approvals for releases and ECOs",
] as const;

const STEP_MS = 650;

export function SetupProgress({ done }: { done: boolean }) {
  const [ticked, setTicked] = useState(0);

  useEffect(() => {
    if (done) return;
    const timer = window.setInterval(
      () => setTicked((n) => Math.min(n + 1, ITEMS.length - 1)),
      STEP_MS
    );
    return () => window.clearInterval(timer);
  }, [done]);

  const shown = done ? ITEMS.length : ticked;

  return (
    <ul className="space-y-3" aria-live="polite">
      {ITEMS.map((item, i) => {
        const finished = i < shown;
        const current = i === shown;
        return (
          <li key={item} className="flex items-center gap-3 text-sm">
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full transition-colors duration-300",
                finished ? "bg-primary text-primary-foreground" : "bg-fill text-muted-foreground"
              )}
            >
              {finished ? (
                <Check className="size-3.5 motion-safe:animate-in motion-safe:zoom-in-50" />
              ) : (
                <span
                  className={cn(
                    "size-1.5 rounded-full bg-current",
                    current && "motion-safe:animate-pulse"
                  )}
                />
              )}
            </span>
            <span
              className={cn(
                "transition-colors duration-300",
                finished ? "text-foreground" : "text-muted-foreground"
              )}
            >
              {item}
              <span className="sr-only">
                {finished ? ", done" : current ? ", in progress" : ""}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
