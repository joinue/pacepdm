"use client";

import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ACTIVITY_PARAM, type ActivityScope } from "./activity-scope";

/**
 * Your work / Everyone else. Both feeds arrive rendered from the server; switching only
 * shows the other one. The choice is written with `history.replaceState`, not
 * a router navigation, which would render the whole page again on the server
 * for a feed that is already here (AGENTS.md, perceived performance).
 */
export function ActivityTabs({
  initial,
  serverDefault,
  mine,
  everyone,
}: {
  initial: ActivityScope;
  /** What the page shows with no parameter: the URL carries only a departure from it. */
  serverDefault: ActivityScope;
  mine: React.ReactNode;
  everyone: React.ReactNode;
}) {
  const [scope, setScope] = useState<ActivityScope>(initial);

  const choose = (next: ActivityScope) => {
    setScope(next);
    const url = new URL(window.location.href);
    if (next === serverDefault) url.searchParams.delete(ACTIVITY_PARAM);
    else url.searchParams.set(ACTIVITY_PARAM, next);
    window.history.replaceState(window.history.state, "", url);
  };

  return (
    <Tabs value={scope} onValueChange={(value) => choose(value as ActivityScope)}>
      <TabsList aria-label="Whose activity">
        <TabsTrigger value="mine">Your work</TabsTrigger>
        <TabsTrigger value="everyone">Everyone else</TabsTrigger>
      </TabsList>
      <TabsContent value="mine" className="pt-3">
        {mine}
      </TabsContent>
      <TabsContent value="everyone" className="pt-3">
        {everyone}
      </TabsContent>
    </Tabs>
  );
}
