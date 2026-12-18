"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fetchJson, errorMessage, ApiError } from "@/lib/api-client";
import { AuthAlert, AuthFooter, AuthShell } from "@/components/auth/auth-shell";
import { AuthButton, AuthField } from "@/components/auth/auth-fields";
import { SetupProgress } from "./setup-progress";
import { forgetPersonInBrowser } from "@/lib/person-browser-state";

interface OnboardingClientProps {
  email: string;
  fullName: string;
  companyName: string;
  /**
   * Workspaces this person was a member of and is no longer active in. When
   * non-empty, the page explains that instead of offering a new workspace.
   */
  deactivatedFrom: string[];
}

/**
 * Creating a workspace is a couple of dozen writes; a few seconds is normal.
 * Past this the person is told and offered the form, rather than watching a
 * spinner that may never stop. Trying again is safe: a workspace that did
 * finish answers 409 and the person goes straight in.
 */
const CREATE_TIMEOUT_MS = 45_000;
/** Long enough to read "is ready" before Home replaces it. */
const READY_PAUSE_MS = 900;

type Phase = "form" | "creating" | "ready";

function SignedInAs({ email }: { email: string }) {
  const router = useRouter();
  async function signOut() {
    await createClient().auth.signOut();
    forgetPersonInBrowser();
    router.push("/login");
    router.refresh();
  }
  return (
    <p>
      Signed in as <span className="font-medium text-foreground">{email}</span>.{" "}
      <button type="button" onClick={signOut} className="font-medium text-primary hover:underline">
        Not you?
      </button>
    </p>
  );
}

export function OnboardingClient(props: OnboardingClientProps) {
  const deactivated = props.deactivatedFrom.length > 0;
  // Registration collected everything the workspace needs, so it is created
  // without a second form.
  const canAutoCreate = !deactivated && Boolean(props.fullName && props.companyName);

  const [companyName, setCompanyName] = useState(props.companyName);
  const [fullName, setFullName] = useState(props.fullName);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<Phase>(canAutoCreate ? "creating" : "form");
  // Only ever once per mount: React strict mode runs effects twice, and the
  // second POST would answer "already a member".
  const autoCreated = useRef(false);
  const router = useRouter();

  function enter() {
    setPhase("ready");
    window.setTimeout(() => {
      router.push("/");
      router.refresh();
    }, READY_PAUSE_MS);
  }

  async function createWorkspace(body: { companyName: string; fullName: string }) {
    setPhase("creating");
    setError("");
    const signal = AbortSignal.timeout(CREATE_TIMEOUT_MS);
    try {
      await fetchJson("/api/tenants", { method: "POST", body, signal });
      enter();
    } catch (err) {
      // Already a member (a refresh after a successful create, say): go in.
      if (err instanceof ApiError && err.status === 409) {
        enter();
        return;
      }
      setError(
        signal.aborted
          ? "Setting up is taking longer than it should. Try again: if it finished in the meantime, you'll go straight to your workspace."
          : errorMessage(err)
      );
      setPhase("form");
    }
  }

  useEffect(() => {
    if (!canAutoCreate || autoCreated.current) return;
    autoCreated.current = true;
    void createWorkspace({ companyName: props.companyName, fullName: props.fullName });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount by design
  }, []);

  if (phase !== "form") {
    const name = companyName.trim() || "your workspace";
    return (
      <AuthShell
        heading={phase === "ready" ? `${name} is ready` : `Setting up ${name}`}
        description={
          phase === "ready"
            ? "Taking you in…"
            : "This takes a few seconds. Please keep this tab open."
        }
      >
        <SetupProgress done={phase === "ready"} />
      </AuthShell>
    );
  }

  if (deactivated) {
    const names = props.deactivatedFrom.join(", ");
    return (
      <AuthShell heading="Your access has changed">
        <div className="space-y-4 text-sm">
          <p>
            Your account is no longer active in {names}. An admin of that workspace can reactivate
            you, and nothing you worked on has been lost.
          </p>
          <p className="text-muted-foreground">
            If you meant to start a separate workspace of your own, you can{" "}
            <Link href="/onboarding?create=1" className="font-medium text-primary hover:underline">
              create a new one
            </Link>
            .
          </p>
        </div>
        <AuthFooter>
          <SignedInAs email={props.email} />
        </AuthFooter>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      heading="Set up your workspace"
      description="Your team's files, parts and changes will live here."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void createWorkspace({ companyName, fullName });
        }}
        className="space-y-4"
      >
        {error && <AuthAlert tone="error">{error}</AuthAlert>}
        <AuthField
          label="Company name"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          required
          autoFocus
          autoComplete="organization"
          hint="Your workspace is named after it. You can change it later."
        />
        <AuthField
          label="Your name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          required
          autoComplete="name"
        />
        <AuthButton type="submit" className="mt-2">
          {error ? "Try again" : "Create workspace"}
        </AuthButton>
      </form>
      <AuthFooter>
        <SignedInAs email={props.email} />
        <p>Joining a team that already uses PACE PDM? Ask them to invite you instead.</p>
      </AuthFooter>
    </AuthShell>
  );
}
