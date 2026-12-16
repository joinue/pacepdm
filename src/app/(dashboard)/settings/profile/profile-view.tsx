"use client";

import { AccountDetailsCard } from "./components/account-details-card";
import { AvatarCard } from "./components/avatar-card";

export function ProfileView() {
  return (
    <div className="space-y-6">
      <AvatarCard />
      <AccountDetailsCard />
    </div>
  );
}
