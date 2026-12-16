"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { errorMessage, fetchJson } from "@/lib/api-client";

type Scope = "type" | "all";

interface Result {
  scope: Scope;
  workspace: string | null;
}

/** The one question the unsubscribe page asks, and what it says once answered. */
export function UnsubscribeForm({ token, label }: { token: string; label: string }) {
  const [busy, setBusy] = useState<Scope | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function unsubscribe(scope: Scope) {
    setBusy(scope);
    setError(null);
    try {
      const params = new URLSearchParams({ token, scope });
      setDone(await fetchJson<Result>(`/api/public/unsubscribe?${params}`, { method: "POST" }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const where = done?.workspace ? ` from ${done.workspace}` : "";

  if (done) {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">
          {done.scope === "all" ? "Notification emails are off" : `${label} emails are off`}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {done.scope === "all"
            ? `You won't be emailed notifications${where}. They still appear in the app.`
            : `You won't be emailed about ${label.toLowerCase()}${where}. They still appear in the app.`}{" "}
          Turn any of them back on in your{" "}
          <Link href="/settings/notifications" className="underline underline-offset-4">
            notification settings
          </Link>
          .
        </p>
        {done.scope === "type" && (
          <Button
            variant="ghost"
            className="mt-4"
            disabled={busy !== null}
            onClick={() => unsubscribe("all")}
          >
            {busy === "all" ? "Turning off…" : "Stop all notification emails"}
          </Button>
        )}
        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
      </>
    );
  }

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Stop {label.toLowerCase()} emails?</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        They will still appear in the app. You can turn them back on in your notification settings.
      </p>
      <div className="mt-6 flex flex-col gap-2">
        <Button disabled={busy !== null} onClick={() => unsubscribe("type")}>
          {busy === "type" ? "Turning off…" : `Stop ${label.toLowerCase()} emails`}
        </Button>
        <Button variant="ghost" disabled={busy !== null} onClick={() => unsubscribe("all")}>
          {busy === "all" ? "Turning off…" : "Stop all notification emails"}
        </Button>
      </div>
      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
    </>
  );
}
