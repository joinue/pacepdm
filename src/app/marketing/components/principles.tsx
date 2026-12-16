import { Download, Globe, KeyRound, ShieldCheck } from "@/components/icons";
import { Section, SectionHeading } from "./section-heading";

const ITEMS = [
  {
    icon: Globe,
    title: "Nothing to install",
    body: "It runs in the browser on any machine, including the shop floor laptop.",
  },
  {
    icon: ShieldCheck,
    title: "Your workspace is yours",
    body: "Every workspace is isolated from every other, enforced on every request.",
  },
  {
    icon: KeyRound,
    title: "Roles you define",
    body: "Start from Admin, Manager, Engineer and Viewer, or build your own. Single sign-on if you use it.",
  },
  {
    icon: Download,
    title: "Your data leaves with you",
    body: "Files download as they went in. Parts and BOMs export as CSV whenever you like.",
  },
];

export function Principles() {
  return (
    <Section>
      <SectionHeading eyebrow="Built carefully" title="The boring parts, done properly." />
      <div className="mt-14 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
        {ITEMS.map(({ icon: Icon, title, body }) => (
          <div key={title} className="space-y-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-foreground/10 bg-foreground/5">
              <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
            </span>
            <h3 className="font-medium tracking-tight">{title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
