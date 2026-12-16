import { ArrowRight, Check } from "@/components/icons";
import { REGISTER_URL } from "@/components/marketing/links";
import { Section, SectionHeading } from "./section-heading";

const INCLUDED = [
  "Unlimited parts, BOMs and ECOs",
  "File vault with check-out and revisions",
  "In-browser CAD viewer",
  "Approval workflows and lifecycles",
  "Release packages and share links",
  "Roles, permissions and audit history",
];

export function Pricing() {
  return (
    <Section id="pricing">
      <div className="grid items-center gap-14 lg:grid-cols-2">
        <SectionHeading eyebrow="Pricing" title="Free while we build it.">
          Everything is open to everyone during the beta: no tiers, no seat limits, no card. When
          paid plans arrive, workspaces that joined in the beta keep a permanent discount, and
          you&apos;ll hear about it well before anything changes.
        </SectionHeading>

        <div className="relative">
          <div
            aria-hidden="true"
            className="absolute -inset-px rounded-2xl bg-gradient-to-b from-primary/40 via-foreground/10 to-transparent"
          />
          <div className="relative rounded-2xl bg-panel p-8">
            <div className="flex items-baseline gap-2">
              <span className="text-5xl font-semibold tracking-tighter">$0</span>
              <span className="text-sm text-muted-foreground">during the beta</span>
            </div>
            <ul className="mt-8 space-y-3">
              {INCLUDED.map((item) => (
                <li key={item} className="flex items-center gap-3 text-sm">
                  <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            <a
              href={REGISTER_URL}
              className="group mt-8 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-foreground text-sm font-medium text-frame transition-opacity hover:opacity-90"
            >
              Create a free workspace
              <ArrowRight
                className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </a>
          </div>
        </div>
      </div>
    </Section>
  );
}
