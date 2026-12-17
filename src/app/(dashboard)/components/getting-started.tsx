"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";
import { fetchJson } from "@/lib/api-client";
import { GETTING_STARTED_COOKIE } from "./getting-started-cookie";
import {
  BadgeCheck,
  Check,
  EcosIcon,
  type IconType,
  ListTree,
  Package,
  ReleasesIcon,
  Upload,
  UserPlus,
  X,
} from "@/components/icons";

interface GettingStartedProps {
  hasFiles: boolean;
  hasParts: boolean;
  hasBoms: boolean;
  /** An ECO has been submitted, not only drafted. */
  hasSubmittedEco: boolean;
  /** A file has reached the released state: the job the app is for. */
  hasReleasedFile: boolean;
  /** Someone besides the first person is in the workspace. */
  hasTeammate: boolean;
  /** Whether this person may invite people; the step is not shown otherwise. */
  canInvite: boolean;
  /** Decided on the server, from the person's preferences or the older cookie. */
  dismissed: boolean;
}

const YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * Remembered on the person's account, so the card stays closed on every
 * browser they use. The cookie is written as well: it is what the page reads
 * if the save does not land, and what it read before this was stored.
 */
function rememberDismissal() {
  document.cookie = `${GETTING_STARTED_COOKIE}=1; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
  // Fire and forget: closing a card must not wait on, or fail with, a save.
  void fetchJson("/api/profile/preferences", {
    method: "PATCH",
    body: { gettingStartedDismissed: true },
  }).catch(() => undefined);
}

interface Step {
  key: string;
  done: boolean;
  label: string;
  /** Opens the action itself, not the list it is on. */
  href: string;
  icon: IconType;
  /** The article that walks through it, opened in the help panel. */
  help: { article: string; label: string };
}

export function GettingStarted({
  hasFiles,
  hasParts,
  hasBoms,
  hasSubmittedEco,
  hasReleasedFile,
  hasTeammate,
  canInvite,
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

  // In the order the work goes: get a file in, release it, then the records
  // around it. Each link opens the action (`?upload=1`, `?new=1`).
  const steps: Step[] = [
    {
      key: "upload",
      done: hasFiles,
      label: "Upload a file to the vault",
      href: "/vault?upload=1",
      icon: Upload,
      help: {
        article: "getting-started/your-first-upload",
        label: "How to upload your first file",
      },
    },
    {
      key: "release",
      done: hasReleasedFile,
      label: "Release your first file",
      // Releasing is done from the file itself: its panel has the buttons.
      href: "/vault",
      icon: BadgeCheck,
      help: { article: "releases/release-a-revision", label: "How to release a file" },
    },
    {
      key: "part",
      done: hasParts,
      label: "Create your first part",
      href: "/parts?new=1",
      icon: Package,
      help: { article: "parts-and-boms/create-a-part", label: "How to create a part" },
    },
    {
      key: "bom",
      done: hasBoms,
      label: "Build a bill of materials",
      href: "/boms?new=1",
      icon: ListTree,
      help: { article: "parts-and-boms/build-a-bom", label: "How to build a BOM" },
    },
    {
      key: "eco",
      done: hasSubmittedEco,
      label: "Submit an engineering change",
      href: "/ecos?new=1",
      icon: EcosIcon,
      help: { article: "changes-and-approvals/raise-an-eco", label: "How to raise an ECO" },
    },
    ...(canInvite
      ? [
          {
            key: "invite",
            done: hasTeammate,
            label: "Invite a teammate",
            href: "/admin/users?invite=1",
            icon: UserPlus,
            help: { article: "getting-started/invite-your-team", label: "How to invite your team" },
          },
        ]
      : []),
  ];

  const completedCount = steps.filter((s) => s.done).length;
  if (dismissed || completedCount === steps.length) return null;

  function handleDismiss() {
    rememberDismissal();
    setDismissed(true);
  }

  return (
    <Card className="relative overflow-hidden bg-primary-tint">
      <CardHeader className="flex flex-row items-start justify-between pb-3">
        <div className="flex items-center gap-2">
          <ReleasesIcon className="w-4 h-4 text-primary" />
          <CardTitle className="text-base">Getting started</CardTitle>
          <span className="text-xs text-muted-foreground ml-1">
            {completedCount}/{steps.length}
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={handleDismiss}
          title="Dismiss"
          aria-label="Dismiss getting started"
        >
          <X className="w-3.5 h-3.5" />
        </Button>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="grid sm:grid-cols-2 gap-2">
          {steps.map((step) => (
            <div
              key={step.key}
              className={`flex items-center gap-1 rounded-lg pr-2 transition-shadow ${
                step.done ? "bg-fill" : "bg-card shadow-soft hover:shadow-lift"
              }`}
            >
              <Link href={step.href} className="flex min-w-0 flex-1 items-center gap-3 p-3">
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
              {/* Beside the step, not inside its link: one opens the action,
                  the other the article that walks through it. */}
              <HelpButton article={step.help.article} label={step.help.label} />
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          New to PACE?{" "}
          <HelpArticleLink article="getting-started/how-it-fits-together">
            How files, parts, BOMs, ECOs and releases fit together
          </HelpArticleLink>
        </p>
      </CardContent>
    </Card>
  );
}
