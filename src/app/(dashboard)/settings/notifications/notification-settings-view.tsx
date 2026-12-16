"use client";

import { EmailPrefsCard } from "./components/email-prefs-card";
import { ReminderPauseCard } from "./components/reminder-pause-card";

export function NotificationSettingsView() {
  return (
    <div className="space-y-6">
      <EmailPrefsCard />
      <ReminderPauseCard />
    </div>
  );
}
