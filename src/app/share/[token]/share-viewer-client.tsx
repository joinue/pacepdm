"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { AlertTriangle, Loader2, Lock } from "@/components/icons";
import { fetchJson, errorMessage, ApiError } from "@/lib/api-client";
import type { ResolvedMetadata, Content } from "./share-types";
import { FileContentView } from "./file-content-view";
import { BomContentView } from "./bom-content-view";
import { ReleaseContentView } from "./release-content-view";
import { PartContentView } from "./part-content-view";
import { RevisedNotice } from "./revised-notice";
import { PackageContentView } from "./package-content-view";
import { WorkspaceLogo } from "@/components/ui/workspace-logo";

export function ShareViewerClient({ token }: { token: string }) {
  const [metadata, setMetadata] = useState<ResolvedMetadata | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const loadContent = useCallback(async () => {
    try {
      const data = await fetchJson<Content>(`/api/public/share/${token}/content`);
      setContent(data);
      setNeedsPassword(false);
    } catch (err) {
      // 401 with "password_required" → show the unlock form instead of a
      // fatal error. Any other failure is surfaced in the error state.
      if (err instanceof ApiError && err.status === 401) {
        setNeedsPassword(true);
        return;
      }
      setFatalError(errorMessage(err));
    }
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const meta = await fetchJson<ResolvedMetadata>(`/api/public/share/${token}`);
        if (cancelled) return;
        setMetadata(meta);
        if (meta.status !== "ok") {
          setLoading(false);
          return;
        }
        // Always try to load content — if a password is required, the
        // content endpoint returns 401 and we flip into the unlock form.
        // This saves a round-trip for already-unlocked sessions.
        await loadContent();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, loadContent]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setUnlocking(true);
    setUnlockError(null);
    try {
      await fetchJson(`/api/public/share/${token}/unlock`, {
        method: "POST",
        body: { password },
      });
      await loadContent();
    } catch (err) {
      setUnlockError(errorMessage(err));
    } finally {
      setUnlocking(false);
    }
  }

  // ─── Header ─────────────────────────────────────────────────────────────
  const resourceLabel =
    metadata?.resourceType === "bom"
      ? "BOM"
      : metadata?.resourceType === "release"
        ? "release"
        : metadata?.resourceType === "part"
          ? "part"
          : metadata?.resourceType === "package"
            ? "package"
            : "file";
  const header = (
    <header className="bg-card/60 backdrop-blur">
      <div className="max-w-5xl mx-auto px-6 py-3 flex items-center gap-3">
        <div className="font-semibold text-sm tracking-tight">PACE PDM</div>
        <div className="size-1 rounded-full bg-muted-foreground/40" />
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          {metadata?.sharedByTenantLogoUrl && (
            <WorkspaceLogo
              name={metadata.sharedByTenantName}
              logoUrl={metadata.sharedByTenantLogoUrl}
              size="sm"
            />
          )}
          <span>
            Shared {resourceLabel}
            {metadata?.sharedByTenantName && <> &middot; from {metadata.sharedByTenantName}</>}
          </span>
        </div>
      </div>
    </header>
  );

  // ─── Loading ────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen flex flex-col">
        {header}
        <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading…
        </div>
      </div>
    );
  }

  // ─── Error states: not-found / revoked / expired ───────────────────────
  if (metadata && metadata.status !== "ok") {
    const copy = {
      not_found: {
        title: "Link not found",
        body: "This share link doesn't exist or has been deleted.",
      },
      revoked: {
        title: "Link revoked",
        body: "This share link has been revoked by the person who created it.",
      },
      expired: {
        title: "Link expired",
        body: "This share link is past its expiry date.",
      },
    }[metadata.status];
    return (
      <div className="min-h-screen flex flex-col">
        {header}
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-muted-foreground mx-auto" />
            <h1 className="text-lg font-semibold">{copy.title}</h1>
            <p className="text-sm text-muted-foreground">{copy.body}</p>
          </div>
        </div>
      </div>
    );
  }

  if (fatalError) {
    return (
      <div className="min-h-screen flex flex-col">
        {header}
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-destructive mx-auto" />
            <h1 className="text-lg font-semibold">Something went wrong</h1>
            <p className="text-sm text-muted-foreground">{fatalError}</p>
          </div>
        </div>
      </div>
    );
  }

  // ─── Password gate ──────────────────────────────────────────────────────
  if (needsPassword) {
    return (
      <div className="min-h-screen flex flex-col">
        {header}
        <div className="flex-1 flex items-center justify-center p-6">
          <form
            onSubmit={handleUnlock}
            className="w-full max-w-sm space-y-4 rounded-sheet bg-card p-6 shadow-sheet"
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Lock className="w-4 h-4" />
              Password required
            </div>
            <p className="text-xs text-muted-foreground">
              The person who shared this {resourceLabel} has set a password. Enter it below to
              continue.
            </p>
            <Field label="Password" htmlFor="share-pw">
              <Input
                id="share-pw"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                autoComplete="off"
              />
            </Field>
            {unlockError && <div className="text-xs text-destructive">{unlockError}</div>}
            <Button type="submit" disabled={unlocking || !password} className="w-full">
              {unlocking ? "Checking…" : "Unlock"}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  // ─── Content ────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen flex flex-col">
      {header}
      <main className="flex-1 max-w-5xl w-full mx-auto p-6">
        {content && content.kind !== "release" && content.revisedSince && (
          <RevisedNotice since={content.revisedSince} />
        )}
        {content?.kind === "file" && <FileContentView content={content} />}
        {content?.kind === "bom" && <BomContentView content={content} />}
        {content?.kind === "release" && <ReleaseContentView content={content} token={token} />}
        {content?.kind === "part" && <PartContentView content={content} token={token} />}
        {content?.kind === "package" && <PackageContentView content={content} token={token} />}
      </main>
      <footer className="text-center py-3 text-2xs text-muted-foreground">
        Powered by <span className="font-semibold">PACE PDM</span>
      </footer>
    </div>
  );
}
