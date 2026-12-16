import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CardHeadSkeleton } from "../components/card-head-skeleton";

/** The password card: its three fields and the button. */
export default function SettingsSecurityLoading() {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeadSkeleton />
        <CardContent className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-8 w-full rounded-control" />
            </div>
          ))}
          <Skeleton className="h-8 w-36 rounded-control" />
        </CardContent>
      </Card>
    </div>
  );
}
