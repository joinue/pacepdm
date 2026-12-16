"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** The sections of /settings, in the order the nav shows them. */
export const SETTINGS_SECTIONS = [
  { segment: "profile", label: "Profile" },
  { segment: "notifications", label: "Notifications" },
  { segment: "security", label: "Security" },
] as const;

/**
 * The section switcher under the Settings title.
 *
 * Each tab is a link, so a section has an address that can be opened in a new
 * tab or linked from an email. The selected tab is read from the URL rather
 * than kept in state: it is right after a reload, a back button or a link
 * from elsewhere, with nothing to keep in step.
 */
export function SettingsNav() {
  const segment = useSelectedLayoutSegment();
  return (
    <Tabs value={segment ?? SETTINGS_SECTIONS[0].segment}>
      <TabsList aria-label="Settings sections">
        {SETTINGS_SECTIONS.map((section) => (
          <TabsTrigger
            key={section.segment}
            value={section.segment}
            nativeButton={false}
            render={<Link href={`/settings/${section.segment}`} />}
          >
            {section.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
