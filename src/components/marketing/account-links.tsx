"use client";

import { useSyncExternalStore } from "react";
import { APP_URL } from "./links";

// Set on the parent domain by the app's proxy (src/lib/supabase/middleware.ts)
// while someone is signed in there. A hint for these buttons, not a credential.
const MARKER = "pace_signed_in=1";

function readSignedIn() {
  return document.cookie.split("; ").includes(MARKER);
}

/**
 * Whether this browser is signed in to the app. False on the server and on
 * the first paint, so the static page renders the signed-out buttons and
 * swaps them after hydration.
 */
export function useSignedIn() {
  return useSyncExternalStore(
    () => () => {},
    readSignedIn,
    () => false
  );
}

/** "Open PACE PDM" for someone signed in, otherwise what the page passes. */
export function SignedInSwap({
  className,
  signedOut,
  listItem = false,
}: {
  className: string;
  signedOut: React.ReactNode;
  /** Wrap the link in an `<li>`, for use inside a list. */
  listItem?: boolean;
}) {
  if (!useSignedIn()) return signedOut;
  const link = (
    <a href={APP_URL} className={className}>
      Open PACE PDM
    </a>
  );
  return listItem ? <li>{link}</li> : link;
}
