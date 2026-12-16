"use client";

import Link from "next/link";
import { ArrowRight, Hourglass } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { FormattedDate } from "@/components/ui/formatted-date";
import { isObsoleteState, isReleasedState } from "@/lib/lifecycle-states";
import { listNames, type FileLifecycle, type FileTransitionOption } from "@/lib/file-lifecycle";

/**
 * The file's next lifecycle moves as buttons, or what it is waiting on.
 *
 * Releasing a file used to mean ⋯ → Change State, twice, with no control
 * named for it, and once an approval was requested the panel said nothing:
 * only the row in the folder listing carried a "Pending" badge. Here the move
 * toward release is the first button, a move that needs approval says so and
 * names the group, and a file with a request open shows who it is waiting on
 * and who asked instead of buttons that would be refused.
 *
 * Nothing is drawn for a released or obsolete file. Leaving either state asks
 * for a reason (TransitionReasonDialog) and stays under the ⋯ menu, where
 * "Start a revision…" already is: those are not moves to make by reflex.
 */
export function FileLifecycleBar({
  lifecycle,
  checkedOut,
  onTransition,
}: {
  lifecycle: FileLifecycle | null;
  /** A checked-out file cannot change state; the buttons say so. */
  checkedOut: boolean;
  /** Absent for someone who may not change a file's state. */
  onTransition?: (transition: FileTransitionOption) => void;
}) {
  if (!lifecycle) return null;

  if (lifecycle.pending) {
    const { pending } = lifecycle;
    return (
      <div
        role="status"
        data-testid="approval-pending"
        className="mx-4 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-warning/10 px-3 py-2 text-sm"
      >
        <Hourglass className="w-4 h-4 shrink-0 text-warning" />
        <p className="min-w-0 flex-1">
          <span className="font-medium">
            Waiting for approval
            {pending.waitingOn.length > 0 ? ` from ${listNames(pending.waitingOn)}` : ""}.
          </span>{" "}
          <span className="text-muted-foreground">
            {pending.requestedBy ? `Requested by ${pending.requestedBy}` : "Requested"} on{" "}
            <FormattedDate date={pending.requestedAt} variant="date" />. The file cannot be changed
            until it is decided.
          </span>
        </p>
        <Link
          href="/approvals"
          className="shrink-0 text-sm font-medium text-primary hover:underline"
        >
          Open Approvals
        </Link>
      </div>
    );
  }

  if (!onTransition) return null;
  if (isReleasedState(lifecycle.fromState) || isObsoleteState(lifecycle.fromState)) return null;
  if (lifecycle.transitions.length === 0) return null;

  const needingApproval = lifecycle.transitions.filter((t) => t.approval);

  return (
    <div className="mx-4 mb-3 space-y-1" data-testid="lifecycle-moves">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{lifecycle.fromState}</span>
        <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" aria-hidden />
        {lifecycle.transitions.map((t) => (
          <Button
            key={t.id}
            size="sm"
            variant={t.towardRelease ? "default" : "outline"}
            disabled={checkedOut}
            title={`${t.name}: moves this file to ${t.toState.name}`}
            onClick={() => onTransition(t)}
          >
            {t.name}
          </Button>
        ))}
      </div>
      {checkedOut ? (
        <p className="text-xs text-muted-foreground">
          Check the file in before moving it to another state.
        </p>
      ) : (
        needingApproval.map((t) => (
          <p key={t.id} className="text-xs text-muted-foreground">
            {t.name} needs approval
            {t.approval!.groups.length > 0 ? ` from ${listNames(t.approval!.groups)}` : ""}: the
            file moves to {t.toState.name} once it is approved.
          </p>
        ))
      )}
    </div>
  );
}
