"use client";

import { AccountDetailsCard } from "./components/account-details-card";
import { AvatarCard } from "./components/avatar-card";
import { InstallAppCard } from "./components/install-app-card";

export function ProfileView() {
  return (
    <div className="space-y-6">
      <AvatarCard />
      <AccountDetailsCard />
      <InstallAppCard />
    </div>
  );
}
