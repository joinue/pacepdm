"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { forgetPersonInBrowser } from "@/lib/person-browser-state";

/**
 * Whether the emailed link that brought someone here signed them in. Pages
 * that set a password need that session, and should say so before the person
 * types a password twice, not after.
 *
 * The link signs in whoever it was sent to, who may not be who last used this
 * browser, so the last person's browser-held choices are forgotten here as on
 * the sign-in page (lib/person-browser-state.ts).
 */
export function useLinkSession(): "checking" | "signed-in" | "none" {
  const [state, setState] = useState<"checking" | "signed-in" | "none">("checking");
  useEffect(() => {
    let cancelled = false;
    forgetPersonInBrowser();
    createClient()
      .auth.getSession()
      .then(({ data: { session } }) => {
        if (!cancelled) setState(session ? "signed-in" : "none");
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
