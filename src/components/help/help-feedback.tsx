"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage, fetchJson } from "@/lib/api-client";
import { HELP_NOTE_MAX, HELP_SIGNALS_URL, type HelpSignal } from "@/lib/help/signals";

// "Was this helpful?" under an article. Yes is one click. No asks what was
// missing, and the note is optional: a bare No still tells us which article
// failed. What is sent carries no name, workspace or address (migration 087).

type Step = "ask" | "why" | "sending" | "done";

export function HelpFeedback({ articleRef }: { articleRef: string }) {
  const [step, setStep] = React.useState<Step>("ask");
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [helpful, setHelpful] = React.useState(true);

  async function send(signal: HelpSignal) {
    setStep("sending");
    setError(null);
    try {
      await fetchJson(HELP_SIGNALS_URL, { method: "POST", body: signal });
      setStep("done");
    } catch (err) {
      setError(errorMessage(err));
      setStep(signal.kind === "not_helpful" ? "why" : "ask");
    }
  }

  if (step === "done") {
    return (
      <Shell>
        <p className="text-sm text-muted-foreground" role="status">
          {helpful ? "Thanks for letting us know." : "Thanks. That tells us what to fix."}
        </p>
      </Shell>
    );
  }

  if (step === "why" || (step === "sending" && !helpful)) {
    return (
      <Shell>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send({ kind: "not_helpful", articleRef, note: note.trim() || undefined });
          }}
        >
          <label htmlFor="help-feedback-note" className="text-sm font-medium">
            What were you looking for?
          </label>
          <p className="mt-1 text-xs text-muted-foreground">
            Optional. It reaches us without your name or workspace.
          </p>
          <Textarea
            id="help-feedback-note"
            className="mt-3"
            rows={3}
            maxLength={HELP_NOTE_MAX}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          {error ? (
            <p className="mt-2 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="mt-3 flex gap-2">
            <Button type="submit" size="sm" disabled={step === "sending"}>
              Send
            </Button>
          </div>
        </form>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm font-medium">Was this helpful?</p>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={step === "sending"}
            onClick={() => {
              setHelpful(true);
              void send({ kind: "helpful", articleRef });
            }}
          >
            Yes
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={step === "sending"}
            onClick={() => {
              setHelpful(false);
              setStep("why");
            }}
          >
            No
          </Button>
        </div>
      </div>
      {error ? (
        <p className="mt-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <section aria-label="Feedback on this article">{children}</section>;
}
