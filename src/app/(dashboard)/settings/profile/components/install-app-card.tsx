"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Download } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { promptInstall, useInstallState } from "@/hooks/use-install-prompt";

/**
 * Install PACE as an app on this computer: its own window, its own icon in
 * the dock or taskbar. Chrome and Edge install on a click; Safari and Firefox
 * have no prompt a page can open, so the card says where the browser keeps it.
 */
export function InstallAppCard() {
  const state = useInstallState();
  const [asking, setAsking] = useState(false);

  async function handleInstall() {
    setAsking(true);
    try {
      if (await promptInstall()) toast.success("PACE is installed");
    } finally {
      setAsking(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Desktop App</CardTitle>
        <CardDescription>Open PACE in its own window, from your dock or taskbar</CardDescription>
      </CardHeader>
      <CardContent>
        {state === "installed" && (
          <p className="text-sm text-muted-foreground">PACE is installed on this device.</p>
        )}
        {state === "available" && (
          <Button onClick={handleInstall} disabled={asking}>
            <Download />
            {asking ? "Installing…" : "Install app"}
          </Button>
        )}
        {state === "unavailable" && (
          <div className="space-y-1 text-sm text-muted-foreground">
            <p>This browser has not offered to install PACE. You can add it yourself:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Chrome or Edge: the install icon at the right of the address bar. If it is missing,
                PACE may already be installed; look for it in your apps.
              </li>
              <li>Safari on a Mac: File, then Add to Dock.</li>
              <li>iPhone or iPad: Share, then Add to Home Screen.</li>
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
