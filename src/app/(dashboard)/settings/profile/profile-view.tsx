"use client";

import { AccountDetailsCard } from "./components/account-details-card";
import { AvatarCard } from "./components/avatar-card";
import { InstallAppCard } from "./components/install-app-card";
import { TimeZoneCard } from "./components/time-zone-card";

export function ProfileView() {
  return (
    <div className="space-y-6">
      <AvatarCard />
      <AccountDetailsCard />
      <TimeZoneCard />
      <InstallAppCard />
    </div>
  );
}
