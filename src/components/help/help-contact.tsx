import { CONTACT_URL } from "@/components/marketing/links";

/** The address "Still need a hand?" writes to, with a subject so it is easy to find. */
export const HELP_CONTACT_HREF = `${CONTACT_URL}?subject=${encodeURIComponent("PACE PDM help")}`;

/** The hand-off at the bottom of the hub, a topic and an article. */
export function HelpContact() {
  return (
    <div className="flex flex-col items-start gap-4 rounded-2xl border border-border bg-card p-6 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-semibold tracking-tight">Still need a hand?</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Write to us and say what you were trying to do. A person reads every message.
        </p>
      </div>
      <a
        href={HELP_CONTACT_HREF}
        className="inline-flex h-9 shrink-0 items-center rounded-full bg-foreground px-4 text-sm font-medium text-frame transition-opacity hover:opacity-90"
      >
        Email us
      </a>
    </div>
  );
}
