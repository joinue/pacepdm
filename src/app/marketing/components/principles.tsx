import { Download, KeyRound, ShieldCheck, User } from "@/components/icons";
import { Section, SectionHeading } from "./section-heading";

const ITEMS = [
  {
    icon: User,
    title: "Roles",
    body: "Admin, Manager, Engineer and Viewer come with every workspace. You can add your own.",
  },
  {
    icon: KeyRound,
    title: "Single sign-on",
    body: "Connect your identity provider and people sign in with their work account.",
  },
  {
    icon: ShieldCheck,
    title: "Isolated workspaces",
    body: "Every request is checked against the workspace it came from.",
  },
  {
    icon: Download,
    title: "Export",
    body: "Files download as they were uploaded. Parts and BOMs export as CSV.",
  },
];

export function Principles() {
  return (
    <Section>
      <SectionHeading title="For whoever has to sign off on it" />
      <div className="mt-14 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
        {ITEMS.map(({ icon: Icon, title, body }) => (
          <div key={title} className="mk-reveal space-y-3">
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
