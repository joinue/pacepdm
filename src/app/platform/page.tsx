import { getServiceClient } from "@/lib/db";
import { platformPageMetadata } from "@/lib/platform-admin";
import { countSignedInWithin, listPlatformUsers, platformCounts } from "@/lib/platform-data";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card";
import { UsersTable } from "./components/users-table";

export const generateMetadata = platformPageMetadata("Users");

const ACTIVE_WINDOW_DAYS = 30;

/**
 * Everyone on PACE, across every workspace. The layout has already checked
 * the caller is a platform admin, which is what makes the service client and
 * a cross-tenant read right here.
 */
export default async function PlatformUsersPage() {
  const db = getServiceClient();
  const [users, counts] = await Promise.all([listPlatformUsers(db), platformCounts(db)]);

  const recentlyActive = countSignedInWithin(users, ACTIVE_WINDOW_DAYS);

  const stats = [
    {
      label: "Users",
      value: users.length,
      note: `${users.filter((u) => u.isActive).length} active accounts`,
    },
    {
      label: "Signed in lately",
      value: recentlyActive,
      note: `In the last ${ACTIVE_WINDOW_DAYS} days`,
    },
    { label: "Workspaces", value: counts.workspaces, note: "Tenants on PACE" },
    {
      label: "Open feedback",
      value: counts.openBugs + counts.openFeatures,
      note: `${counts.openBugs} bugs, ${counts.openFeatures} requests`,
    },
  ];

  return (
    <PageContainer>
      <PageHeader title="Users" description="Everyone in every workspace, newest first." />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader className="pb-2">
              <CardDescription>{stat.label}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1">
              <p className="text-2xl font-semibold tabular-nums">{stat.value.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">{stat.note}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <UsersTable users={users} />
    </PageContainer>
  );
}
