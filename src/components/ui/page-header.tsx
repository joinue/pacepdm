import { Button } from "@/components/ui/button";
import { Loader2, type IconType } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * The title block at the top of a page.
 *
 * Every dashboard page uses this. Before it existed, each page hand-rolled the
 * same three-level nest — a flex row, a div, an `<h2 className="text-2xl
 * font-bold">` and a muted `<p>` — which is how six pages ended up with four
 * different action-row alignments.
 *
 *   <PageHeader
 *     title="Roles & Permissions"
 *     description="Define what each role can do"
 *     actions={<Button size="sm">New Role</Button>}
 *   />
 *
 * Two deliberate differences from the markup it replaces:
 *
 *   - It renders an `<h1>`, not an `<h2>`. The app shell provides no page
 *     heading, so every dashboard page previously started its outline at level
 *     2 with nothing above it. Visually identical; correct for screen readers.
 *   - `actions` share the title's row at every width, phones included, and
 *     stay there. They used to drop to a row of their own below `sm`,
 *     leaving the space beside a short title ("Vendors") empty and pushing
 *     the page down a row. A long title is never cut off to make room for
 *     them, and they never fall under it either, which read as a stray row:
 *     the title wraps in the space left beside them. That only works while
 *     the actions are small, which is what `HeaderAction` is for. The
 *     description sits under both, full width.
 *
 * Fill `actions` with `HeaderAction`, below, so a phone gets icons for the
 * secondary actions and a short word for the primary one.
 */
export interface PageHeaderProps extends Omit<React.ComponentProps<"header">, "title"> {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Buttons or menus, beside the title at every width: build them with `HeaderAction`. */
  actions?: React.ReactNode;
  /** Rendered above the title. Usually a <Breadcrumb> or a back link. */
  breadcrumb?: React.ReactNode;
  /** Rendered inline after the title — a status badge, a count. */
  badge?: React.ReactNode;
  /** A `HelpButton` to the article that explains this page, after the title. */
  help?: React.ReactNode;
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
  badge,
  help,
  className,
  ...props
}: PageHeaderProps) {
  return (
    <header className={cn("space-y-2", className)} {...props}>
      {breadcrumb}
      <div className="flex items-start justify-between gap-4">
        {/* The help button and badge ride inline after the title's last
            word, so a title that wraps keeps them beside its end instead of
            floating halfway down two lines. No `min-w-0`: the title may wrap
            between words but never narrower than its longest one
            ("Ven/dor/s"). When the row is that tight it is the buttons that
            give, wrapping among themselves in the corner. */}
        <div className="break-words">
          <h1 className="inline text-2xl font-bold tracking-tight">{title}</h1>
          {help || badge ? (
            <span className="ml-2 inline-flex items-center gap-2 align-middle">
              {help}
              {badge}
            </span>
          ) : null}
        </div>
        {/* `mt-0.5` centres the 28px buttons on the title's 32px first line. */}
        {actions ? (
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center justify-end gap-2">
            {actions}
          </div>
        ) : null}
      </div>
      {/* Tucked to the title the way it sat when they shared a column. */}
      {description ? <p className="-mt-1 text-sm text-muted-foreground">{description}</p> : null}
    </header>
  );
}

export interface HeaderActionProps extends Omit<React.ComponentProps<typeof Button>, "children"> {
  icon: IconType;
  /** The full label: on the button from `sm` up, and its accessible name. */
  label: string;
  /**
   * What a phone shows instead of the icon alone. Give it on the page's
   * primary action ("New" for "New Vendor": the title already names the
   * thing). Leave it out on secondary actions, which go icon-only on a phone.
   */
  shortLabel?: string;
  /** Working: a spinner in place of the icon, and the button disabled. */
  busy?: boolean;
}

/**
 * A button for `PageHeader`'s action slot.
 *
 * On a phone the actions share the title's row, so they have to be small: a
 * secondary action (Import CSV, Export, Board setup) shows only its icon, and
 * the primary one keeps a short word, because a lone "+" is the button most
 * often misread and the one that most needs to be found. From `sm` up both
 * show their full label. The label is always the accessible name.
 *
 * More than two secondary actions belong in a "⋯" menu, not in a row of
 * icons nobody can tell apart.
 */
export function HeaderAction({
  icon: Icon,
  label,
  shortLabel,
  busy,
  disabled,
  variant,
  size = "sm",
  className,
  ...props
}: HeaderActionProps) {
  const primary = (variant ?? "default") === "default";
  return (
    <Button
      variant={variant}
      size={size}
      aria-label={label}
      disabled={disabled || busy}
      // Icon-only on a phone: square, so it reads as a button and not a
      // clipped pill. Tailwind's `w-7` matches the `sm` button's height.
      className={cn(!shortLabel && !primary && "max-sm:w-7 max-sm:px-0", className)}
      {...props}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Icon aria-hidden="true" />}
      {shortLabel ? (
        <>
          <span className="sm:hidden">{shortLabel}</span>
          <span className="max-sm:hidden">{label}</span>
        </>
      ) : (
        <span className={cn(!primary && "max-sm:hidden")}>{label}</span>
      )}
    </Button>
  );
}
