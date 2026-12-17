"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Whether the emailed link that brought someone here signed them in. Pages
 * that set a password need that session, and should say so before the person
 * types a password twice, not after.
 */
export function useLinkSession(): "checking" | "signed-in" | "none" {
  const [state, setState] = useState<"checking" | "signed-in" | "none">("checking");
  useEffect(() => {
    let cancelled = false;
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
