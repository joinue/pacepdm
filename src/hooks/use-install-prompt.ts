"use client";

import { useSyncExternalStore } from "react";

/**
 * Installing PACE as an app on this computer.
 *
 * Chrome and Edge fire `beforeinstallprompt` once per page load, usually
 * before the person has reached settings. So the root layout listens from the
 * start (`InstallPromptListener`) and keeps the event here, and the settings
 * card reads it whenever it mounts. Safari and Firefox never fire it; the card
 * says how to add the app there instead.
 */

/** Chromium's event. Not in the DOM types, because it is not a standard. */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallState =
  /** Running as the installed app now. */
  | "installed"
  /** The browser will install it when asked. */
  | "available"
  /** This browser has no install prompt, or has not offered one. */
  | "unavailable";

let deferred: BeforeInstallPromptEvent | null = null;
let installedThisSession = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    // Safari on iOS, which has no display-mode for a home screen app.
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function onBeforeInstallPrompt(event: Event) {
  // Keep the browser's own mini-bar from showing; the button asks instead.
  event.preventDefault();
  deferred = event as BeforeInstallPromptEvent;
  emit();
}

function onAppInstalled() {
  deferred = null;
  installedThisSession = true;
  emit();
}

/** Start listening. Called once, from the root layout. Returns a cleanup. */
export function listenForInstallPrompt(): () => void {
  window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
  window.addEventListener("appinstalled", onAppInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.removeEventListener("appinstalled", onAppInstalled);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): InstallState {
  if (installedThisSession || isStandalone()) return "installed";
  return deferred ? "available" : "unavailable";
}

/**
 * Ask the browser to install the app. Resolves to whether the person said
 * yes. The event can be used only once, so it is dropped either way.
 */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  emit();
  return outcome === "accepted";
}

export function useInstallState(): InstallState {
  // On the server nothing is known; "unavailable" renders the instructions,
  // which the client corrects on hydration.
  return useSyncExternalStore(subscribe, snapshot, () => "unavailable");
}

/** For tests: forget any captured event. */
export function resetInstallPromptForTests() {
  deferred = null;
  installedThisSession = false;
  emit();
}
