import { Card, CardContent } from "@/components/ui/card";
import { NOTIFICATION_TYPES } from "@/lib/notification-types";
import { CardHeadSkeleton } from "../components/card-head-skeleton";
import { NotificationPrefsSkeleton } from "./components/notification-prefs-skeleton";
import { ReminderPauseSkeleton } from "./components/reminder-pause-skeleton";

/**
 * The notification section's cards: the per-type choices, then the project
 * board reminder pause for the people who are shown it.
 */
export default function SettingsNotificationsLoading() {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeadSkeleton />
        <CardContent className="space-y-3">
          <NotificationPrefsSkeleton rows={NOTIFICATION_TYPES.length} />
        </CardContent>
      </Card>
      <ReminderPauseSkeleton />
    </div>
  );
}
