import { ArrowRight } from "@/components/icons";
import { REGISTER_URL } from "@/components/marketing/links";
import { Section, SectionHeading } from "./section-heading";

export function Pricing() {
  return (
    <Section id="pricing">
      <div className="grid items-center gap-14 lg:grid-cols-2">
        <SectionHeading title="Free while we build it">
          Every feature is free during the beta. When paid plans start, workspaces from the beta
          keep a discount, and you&apos;ll hear about it well before then.
        </SectionHeading>

        <div className="mk-reveal relative">
          <div
            aria-hidden="true"
            className="absolute -inset-px rounded-2xl bg-gradient-to-b from-primary/40 via-foreground/10 to-transparent"
          />
          <div className="relative rounded-2xl bg-panel p-8">
            <div className="flex items-baseline gap-2">
              <span className="text-5xl font-semibold tracking-tighter">$0</span>
              <span className="text-sm text-muted-foreground">during the beta</span>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              Any number of people, parts and files.
            </p>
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
