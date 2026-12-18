"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";
import { errorMessage, fetchJson } from "@/lib/api-client";
import type { GettingStartedStep } from "@/lib/user-preferences";
import { GETTING_STARTED_COOKIE } from "./getting-started-cookie";
import {
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronUp,
  EcosIcon,
  type IconType,
  LayoutGrid,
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
  /** Whether this person may switch the workspace's sections on; the step is not shown otherwise. */
  canChooseSections?: boolean;
  /** A section is on, or the person has looked at them and chosen none. */
  hasChosenSections?: boolean;
  /** Greets a brand-new workspace by name until its first step is done. */
  workspaceName?: string;
  /** Steps the person said are not for them; each counts as done. */
  skipped?: GettingStartedStep[];
  /** Decided on the server, from the person's preferences or the older cookie. */
  dismissed: boolean;
}

const YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * Closes or reopens the card. Remembered on the person's account, so it
 * holds on every browser they use. The cookie is written as well: it is what
 * the page reads if the save does not land, and what it read before this was
 * stored. Customize Home reopens it through here too.
 */
export function rememberGettingStarted(
  dismissed: boolean,
  extra: { gettingStartedSkipped?: GettingStartedStep[] } = {}
): Promise<unknown> {
  document.cookie = dismissed
    ? `${GETTING_STARTED_COOKIE}=1; path=/; max-age=${YEAR_SECONDS}; samesite=lax`
    : `${GETTING_STARTED_COOKIE}=; path=/; max-age=0; samesite=lax`;
  return fetchJson("/api/profile/preferences", {
    method: "PATCH",
    body: { gettingStartedDismissed: dismissed, ...extra },
  });
}

/** Fire and forget: closing a card must not wait on, or fail with, a save. */
function rememberDismissal() {
  void rememberGettingStarted(true).catch(() => undefined);
}

interface Step {
  key: GettingStartedStep;
  done: boolean;
  label: string;
  /** Opens the action itself, not the list it is on. */
  href: string;
  icon: IconType;
  /** The article that walks through it, opened in the help panel. */
  help: { article: string; label: string };
}

/**
 * The first-run checklist, as one line on Home: how far along, and the next
 * step. "Show all" opens the full list, where a step that is not for this
 * team can be skipped. Closing it says how to bring it back (Customize Home).
 */
export function GettingStarted({
  hasFiles,
  hasParts,
  hasBoms,
  hasSubmittedEco,
  hasReleasedFile,
  hasTeammate,
  canInvite,
  canChooseSections = false,
  hasChosenSections = false,
  workspaceName = "",
  skipped: skippedOnServer = [],
  dismissed: dismissedOnServer,
}: GettingStartedProps) {
  const router = useRouter();
  const [dismissed, setDismissed] = useState(dismissedOnServer);
  const [expanded, setExpanded] = useState(false);
  const [skipped, setSkipped] = useState(() => new Set(skippedOnServer));
  // What is saved is the whole list; an Undo in a toast runs after later skips.
  const skippedNow = useRef(skipped);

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
  const allSteps: Step[] = [
    // First for the admin who just created the workspace: a new workspace
    // starts with Projects, Updates, Lead Times and Issues off, and nothing
    // else says they exist.
    ...(canChooseSections
      ? [
          {
            key: "sections" as const,
            done: hasChosenSections,
            label: "Choose the sections your team uses",
            href: "/admin/settings#sections",
            icon: LayoutGrid,
            help: {
              article: "workspace-admin/workspace-settings",
              label: "About workspace settings",
            },
          },
        ]
      : []),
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
            key: "invite" as const,
            done: hasTeammate,
            label: "Invite a teammate",
            href: "/admin/users?invite=1",
            icon: UserPlus,
            help: { article: "getting-started/invite-your-team", label: "How to invite your team" },
          },
        ]
      : []),
  ];

  const isSkipped = (s: Step) => !s.done && skipped.has(s.key);
  // A skipped step leaves the count: the card is about what this team does.
  const steps = allSteps.filter((s) => !isSkipped(s));
  const completedCount = steps.filter((s) => s.done).length;
  const allDone = completedCount === steps.length;
  const next = steps.find((s) => !s.done);

  // Finished is closed for good. Remembered like a dismissal, so the page
  // stops asking for the counts and stops drawing the card's placeholder,
  // only for it to fold away, on every visit.
  useEffect(() => {
    if (allDone && !dismissedOnServer) rememberDismissal();
  }, [allDone, dismissedOnServer]);

  if (dismissed || allDone) return null;

  const fresh = completedCount === 0 && workspaceName !== "";

  function handleDismiss() {
    setDismissed(true);
    // Refreshed once saved, so Customize Home shows it as off.
    void rememberGettingStarted(true)
      .catch(() => undefined)
      .then(() => router.refresh());
    toast("Getting started hidden", {
      description: "Bring it back any time from Customize Home, at the bottom of this page.",
      action: {
        label: "Undo",
        onClick: () => {
          setDismissed(false);
          rememberGettingStarted(false).then(
            () => router.refresh(),
            (err) => toast.error(errorMessage(err))
          );
        },
      },
    });
  }

  // Applied here first; only this step is put back if the save fails.
  async function setStepSkipped(step: Step, skip: boolean) {
    const apply = (on: boolean) => {
      const nextSet = new Set(skippedNow.current);
      if (on) nextSet.add(step.key);
      else nextSet.delete(step.key);
      skippedNow.current = nextSet;
      setSkipped(nextSet);
      return [...nextSet];
    };
    const list = apply(skip);
    try {
      // Bringing a step back reopens the card too: skipping the last one
      // finished it, which closed it.
      if (skip) {
        await fetchJson("/api/profile/preferences", {
          method: "PATCH",
          body: { gettingStartedSkipped: list },
        });
      } else {
        await rememberGettingStarted(false, { gettingStartedSkipped: list });
      }
      if (skip) {
        toast(`Skipped “${step.label}”`, {
          action: { label: "Undo", onClick: () => void setStepSkipped(step, false) },
        });
      }
    } catch (err) {
      apply(!skip);
      toast.error(errorMessage(err));
    }
  }

  const skippedSteps = allSteps.filter(isSkipped);

  return (
    <Card className="gap-0 bg-primary-tint py-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5 sm:gap-x-3">
        <ReleasesIcon className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <h2 className="text-sm font-semibold">
          {/* A brand-new workspace is greeted; after the first step it is a checklist. */}
          {fresh ? `Welcome to ${workspaceName}` : "Getting started"}
        </h2>
        <span
          role="progressbar"
          aria-label="Getting started progress"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={completedCount}
          className="text-xs tabular-nums text-muted-foreground"
        >
          {completedCount} of {steps.length}
          <span className="hidden sm:inline"> done</span>
        </span>
        {next && !expanded && (
          <Link
            href={next.href}
            // Its own line on a phone, so the controls stay on the first.
            className="order-last inline-flex w-full min-w-0 items-center gap-1 text-sm font-medium text-primary hover:underline sm:order-none sm:w-auto"
          >
            <span className="text-muted-foreground font-normal">Next:</span>
            <span className="truncate">{next.label}</span>
            <ArrowRight className="size-3.5 shrink-0" />
          </Link>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={expanded}
            aria-label={expanded ? "Show less" : "Show all"}
            onClick={() => setExpanded((v) => !v)}
          >
            {/* Only the arrow on a phone, so the line stays one line. */}
            <span className="hidden sm:inline">{expanded ? "Show less" : "Show all"}</span>
            {expanded ? (
              <ChevronUp data-icon="inline-end" />
            ) : (
              <ChevronDown data-icon="inline-end" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={handleDismiss}
            title="Hide getting started"
            aria-label="Hide getting started"
          >
            <X />
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-border/60 px-4 pb-3 pt-3">
          <ul className="grid gap-1 sm:grid-cols-2">
            {steps.map((step) => (
              <li
                key={step.key}
                className="group flex items-center gap-1 rounded-lg pr-1 hover:bg-fill"
              >
                <Link href={step.href} className="flex min-w-0 flex-1 items-center gap-3 p-2">
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full ${
                      step.done ? "bg-primary/10 text-primary" : "bg-card text-muted-foreground"
                    }`}
                  >
                    {step.done ? <Check className="size-3" /> : <step.icon className="size-3" />}
                  </span>
                  <span
                    className={`truncate text-sm ${step.done ? "text-muted-foreground line-through" : "font-medium"}`}
                  >
                    {step.label}
                  </span>
                </Link>
                {/* Beside the step, not inside its link: one opens the action,
                    the other the article that walks through it. */}
                <HelpButton article={step.help.article} label={step.help.label} />
                {!step.done && (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="text-muted-foreground"
                    aria-label={`Skip ${step.label}`}
                    onClick={() => void setStepSkipped(step, true)}
                  >
                    Skip
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {skippedSteps.length > 0 && (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              Skipped:
              {skippedSteps.map((step) => (
                <Button
                  key={step.key}
                  variant="ghost"
                  size="xs"
                  aria-label={`Bring back ${step.label}`}
                  title="Bring back"
                  onClick={() => void setStepSkipped(step, false)}
                >
                  <span className="line-through">{step.label}</span>
                  <span className="text-primary">Bring back</span>
                </Button>
              ))}
            </p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            New to PACE?{" "}
            <HelpArticleLink article="getting-started/how-it-fits-together">
              How files, parts, BOMs, ECOs and releases fit together
            </HelpArticleLink>
          </p>
        </div>
      )}
    </Card>
  );
}
