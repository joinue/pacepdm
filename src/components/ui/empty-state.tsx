import { IconType } from "@/components/icons";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: IconType;
  title: string;
  description?: string;
  action?: React.ReactNode;
  /** A `HelpArticleLink` to how this list fills up, for someone who has
   * never used it. Shown under the description. */
  help?: React.ReactNode;
  className?: string;
}

/**
 * Standard empty-state component used across all list pages
 * (Approvals, Search, Notifications, Audit Log, etc.).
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
        <Icon
          className="w-10 h-10 mb-3 text-muted-foreground/40"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      )}
      <h3 className="text-sm font-medium">{title}</h3>
      {description && <p className="text-xs text-muted-foreground mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
      {help && <div className="mt-3 text-xs">{help}</div>}
    </div>
  );
}
