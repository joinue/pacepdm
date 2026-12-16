"use client";

import { NotificationPrefsCard } from "./components/notification-prefs-card";
import { ReminderPauseCard } from "./components/reminder-pause-card";

export function NotificationSettingsView() {
  return (
    <div className="space-y-6">
      <NotificationPrefsCard />
      <ReminderPauseCard />
    </div>
  );
}
