import { getCurrentTenantUser } from "@/lib/auth";
import { PasswordCard } from "./components/password-card";

/**
 * /settings/security — how you sign in.
 *
 * A server component for the one thing the card cannot know: whether this
 * person signs in through their company, and so has no password to change.
 */
export default async function SettingsSecurityPage() {
  const tenantUser = await getCurrentTenantUser();
  return (
    <div className="space-y-6">
      <PasswordCard managedBySso={tenantUser.ssoProvisioned === true} />
    </div>
  );
}
