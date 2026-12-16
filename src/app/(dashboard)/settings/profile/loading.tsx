import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CardHeadSkeleton } from "../components/card-head-skeleton";

/** The profile section's two cards: the picture, then the account details. */
export default function SettingsProfileLoading() {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeadSkeleton />
        <CardContent className="flex items-center gap-4">
          <Skeleton className="size-16 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-8 w-32 rounded-control" />
            <Skeleton className="h-3 w-64" />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeadSkeleton />
        <CardContent>
          <div className="grid grid-cols-2 gap-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="contents">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-36" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
