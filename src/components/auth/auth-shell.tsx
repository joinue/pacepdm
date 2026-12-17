import { Logo } from "@/components/layout/logo";
import { cn } from "@/lib/utils";
import { homepageUrl } from "./site-urls";

/**
 * The frame every signed-out page shares: sign-in, sign-up, password reset,
 * invitation and email confirmation. The brand always links home, and the
 * page's own heading is the h1, so each page reads the same way.
 *
 * On a phone the brand takes the top of the screen and the form sits near the
 * thumb; from `sm` up the form is a card in the middle of the page.
 */
export function AuthShell({
  heading,
  description,
  children,
}: {
  heading: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh flex flex-col sm:items-center sm:justify-center bg-background">
      <div className="flex-1 flex flex-col items-center justify-end px-6 pb-8 pt-16 text-center sm:flex-none sm:pt-0">
        <a
          href={homepageUrl()}
          className="mb-6 flex items-center gap-2 rounded-control text-sm font-semibold tracking-tight sm:mb-5"
        >
          <Logo variant="tile" size={32} />
          PACE PDM
        </a>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-xl">{heading}</h1>
        {description && (
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">{description}</p>
        )}
      </div>

      <div className="shrink-0 sm:w-full sm:max-w-sm">
        <div className="w-full px-6 sm:rounded-sheet sm:bg-card sm:p-6 sm:shadow-sheet">
          {children}
        </div>
      </div>

      <div className="h-10 shrink-0 sm:h-8" />
    </div>
  );
}

/** A message at the top of an auth form: a failure, or news about what happened. */
export function AuthAlert({
  tone,
  children,
  className,
}: {
  tone: "error" | "notice";
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "space-y-2 rounded-lg p-3 text-sm",
        tone === "error" ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-foreground",
        className
      )}
    >
      {children}
    </div>
  );
}

/** The quiet line of links under an auth form. */
export function AuthFooter({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-6 space-y-2 text-center text-sm text-muted-foreground sm:mt-5">
      {children}
    </div>
  );
}

/** A divider with a word in it, between two ways of doing the same thing. */
export function AuthDivider({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      {children}
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  );
}
