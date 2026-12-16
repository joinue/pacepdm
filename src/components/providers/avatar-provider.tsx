"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, ReactNode } from "react";
import { useFetch } from "@/hooks/use-fetch";
import { AVATARS_URL } from "@/lib/avatars";

/**
 * Who in the workspace has a profile picture, held once for the whole app.
 *
 * Every screen that draws a person already has their id, whatever query it
 * got them from. So the pictures are not threaded through each of those
 * queries: this provider loads one small `{ id: url }` list and `UserAvatar`
 * looks the id up. A screen added later shows faces without its endpoint
 * knowing pictures exist.
 *
 * The signed-in person's own picture arrives with the page, from the
 * dashboard layout, so the header never draws initials first and a face a
 * moment later. Everyone else's appears when the list lands; the layout
 * starts that request from the document so it is usually there by then.
 *
 * `setOwn` is what makes a change on the profile page show everywhere at
 * once, before the server has answered.
 */

interface AvatarDirectory {
  avatars: Record<string, string>;
}

interface AvatarContextValue {
  /**
   * False until `tenant_users.avatarKey` exists (migration 069). Nothing
   * offers an upload or asks for the list before then.
   */
  available: boolean;
  /** The address of a person's picture, or null when they have none. */
  urlFor: (tenantUserId: string | null | undefined) => string | null;
  /** Show this as the signed-in person's picture (null: none) wherever they appear. */
  setOwn: (url: string | null) => void;
}

/**
 * Outside the provider (the public share viewer, a component under test)
 * nobody has a picture and everything draws initials. That is a sensible
 * answer, so it is the default rather than a thrown error.
 */
const AvatarContext = createContext<AvatarContextValue>({
  available: false,
  urlFor: () => null,
  setOwn: () => {},
});

/** A tab left open is asked again when it is looked at, no more often than this. */
const STALE_AFTER_MS = 10 * 60 * 1000;

export function AvatarProvider({
  selfId,
  selfAvatarUrl,
  available,
  children,
}: {
  selfId: string;
  /** The signed-in person's picture as the server rendered the page. */
  selfAvatarUrl: string | null;
  available: boolean;
  children: ReactNode;
}) {
  const fetchedAt = useRef(0);
  const { data, refetch } = useFetch<AvatarDirectory>(available ? AVATARS_URL : null, {
    onSuccess: () => {
      fetchedAt.current = Date.now();
    },
  });

  // `undefined` until this tab changes the picture itself. After that it
  // wins over the list, which may have been fetched before the change.
  const [ownOverride, setOwn] = useState<string | null | undefined>(undefined);

  // A colleague's new picture reaches a tab that is already open the next
  // time someone looks at it. Never on a timer: a background tab stays quiet.
  useEffect(() => {
    if (!available) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - fetchedAt.current < STALE_AFTER_MS) return;
      fetchedAt.current = Date.now();
      void refetch();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [available, refetch]);

  const value = useMemo<AvatarContextValue>(
    () => ({
      available,
      setOwn,
      urlFor: (id) => {
        if (!id) return null;
        if (id === selfId && ownOverride !== undefined) return ownOverride;
        if (data) return data.avatars[id] ?? null;
        return id === selfId ? selfAvatarUrl : null;
      },
    }),
    [available, data, ownOverride, selfAvatarUrl, selfId]
  );

  return <AvatarContext.Provider value={value}>{children}</AvatarContext.Provider>;
}

export function useAvatars(): AvatarContextValue {
  return useContext(AvatarContext);
}
