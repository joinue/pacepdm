"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DisclosureChevron,
} from "@/components/ui/collapsible";

/**
 * What happened, as a sentence, with the row as stored one click away.
 *
 * The line used to be the first two keys of the stored details, which put raw
 * ids in front of the reader ("partId: c861…"). The sentence comes from the
 * server (lib/audit-log.ts); the stored row is still here for an auditor who
 * wants it, behind the chevron.
 */
export function AuditDetails({
  summary,
  detail,
  details,
}: {
  summary: string;
  detail: string | null;
  details: Record<string, unknown> | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const hasStored = !!details && Object.keys(details).length > 0;

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <div className="flex items-start gap-1">
        <span className="min-w-0">
          {summary || <span className="text-muted-foreground/40">--</span>}
          {detail && <span className="block text-xs italic">&ldquo;{detail}&rdquo;</span>}
        </span>
        {hasStored && (
          <CollapsibleTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={expanded ? "Hide the stored entry" : "Show the stored entry"}
              />
            }
          >
            <DisclosureChevron className="w-3 h-3" />
          </CollapsibleTrigger>
        )}
      </div>
      {hasStored && (
        <CollapsibleContent>
          <pre className="mt-1.5 p-2 rounded-md bg-muted text-xs font-mono overflow-x-auto max-w-sm">
            {JSON.stringify(details, null, 2)}
          </pre>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}
