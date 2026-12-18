import { IconType } from "@/components/icons";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: IconType;
  title: string;
  description?: string;
  /** The one thing to do about the emptiness, usually the create button.
   * While a list is empty this is the only place that button appears: the
   * page hides its header copy, so two of the same button never stand one
   * above the other. See the note on the component. */
  action?: React.ReactNode;
  /** A `HelpArticleLink` to how this list fills up, for someone who has
   * never used it. Shown under the description. */
  help?: React.ReactNode;
  className?: string;
}

/**
 * Standard empty-state component used across all list pages
 * (Approvals, Search, Notifications, Audit Log, etc.).
 *
 * One create button per screen. A list page usually has "New X" in its
 * header, and its empty state used to offer the same button again a hand's
 * width below, two identical primaries competing for one decision. While the
 * list is known to be empty, the page leaves the button out of its header
 * and hands it to `action` here, where the eye already is. Once the first
 * row exists the header takes it back. "Known" matters: a page whose list is
 * still loading keeps its header button, so a full workspace never sees the
 * header grow one when the rows land. Secondary actions (Import, Board setup)
 * stay in the header either way.
 *
 * Where the header button serves several tabs and only one of them is empty,
 * the header keeps it and `action` is left out instead.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  help,
  className,
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn("flex flex-col items-center justify-center text-center py-12 px-4", className)}
    >
      {Icon && (
        // A tile, like an alert dialog's icon: a bare outline icon at 40%
        // read as a missing image rather than a picture of the place.
        <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-fill text-muted-foreground">
          <Icon className="size-6" strokeWidth={1.5} aria-hidden="true" />
        </div>
      )}
      <h3 className="text-sm font-medium">{title}</h3>
      {description && <p className="text-xs text-muted-foreground mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
      {help && <div className="mt-3 text-xs">{help}</div>}
    </div>
  );
}
