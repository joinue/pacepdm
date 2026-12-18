"use client";

import { useEffect } from "react";
import { listenForInstallPrompt } from "@/hooks/use-install-prompt";

/**
 * Catches the browser's offer to install the app, which arrives once and
 * early, so that the button in settings can use it later.
 */
export function InstallPromptListener() {
  useEffect(() => listenForInstallPrompt(), []);
  return null;
}
