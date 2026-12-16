"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { GETTING_STARTED_COOKIE } from "./getting-started-cookie";
import { Upload, Package, ListTree, ClipboardList, Check, X, Rocket } from "lucide-react";

interface GettingStartedProps {
  hasFiles: boolean;
  hasParts: boolean;
  hasBoms: boolean;
  hasEcos: boolean;
  /** Read by the page from the dismissal cookie, so the card is decided on the server. */
  dismissed: boolean;
}

const YEAR_SECONDS = 60 * 60 * 24 * 365;

function rememberDismissal() {
  document.cookie = `${GETTING_STARTED_COOKIE}=1; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
}

export function GettingStarted({
  hasFiles,
  hasParts,
  hasBoms,
  hasEcos,
  dismissed: dismissedOnServer,
}: GettingStartedProps) {
  const [dismissed, setDismissed] = useState(dismissedOnServer);

  // A dismissal made before the cookie existed is in localStorage: carry it
  // over once. Remove after 2027-06-30, when any such browser has long since
  // been through here.
  useEffect(() => {
    if (dismissedOnServer || localStorage.getItem(GETTING_STARTED_COOKIE) !== "1") return;
    rememberDismissal();
    localStorage.removeItem(GETTING_STARTED_COOKIE);
    queueMicrotask(() => setDismissed(true));
  }, [dismissedOnServer]);

  const allDone = hasFiles && hasParts && hasBoms && hasEcos;

  if (dismissed || allDone) return null;

  const steps = [
    { done: hasFiles, label: "Upload a file to the vault", href: "/vault", icon: Upload },
    { done: hasParts, label: "Create your first part", href: "/parts", icon: Package },
    { done: hasBoms, label: "Build a bill of materials", href: "/boms", icon: ListTree },
    { done: hasEcos, label: "Submit an engineering change", href: "/ecos", icon: ClipboardList },
  ];

  const completedCount = steps.filter((s) => s.done).length;

  function handleDismiss() {
    rememberDismissal();
    setDismissed(true);
  }

  return (
    <Card className="relative overflow-hidden bg-primary-tint">
      <CardHeader className="flex flex-row items-start justify-between pb-3">
        <div className="flex items-center gap-2">
          <Rocket className="w-4 h-4 text-primary" />
          <CardTitle className="text-base">Getting started</CardTitle>
          <span className="text-xs text-muted-foreground ml-1">
            {completedCount}/{steps.length}
          </span>
        </div>
        <Button variant="ghost" size="icon-xs" onClick={handleDismiss} title="Dismiss">
          <X className="w-3.5 h-3.5" />
        </Button>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="grid sm:grid-cols-2 gap-2">
          {steps.map((step) => (
            <Link
              key={step.href}
              href={step.href}
              className={`flex items-center gap-3 rounded-lg p-3 transition-shadow ${
                step.done ? "bg-fill" : "bg-card shadow-soft hover:shadow-lift"
              }`}
            >
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  step.done ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                }`}
              >
                {step.done ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <step.icon className="w-3.5 h-3.5" />
                )}
              </div>
              <span
                className={`text-sm ${step.done ? "text-muted-foreground line-through" : "font-medium"}`}
              >
                {step.label}
              </span>
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
