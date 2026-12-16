import { Section, SectionHeading } from "./section-heading";

const STEPS = [
  {
    n: "01",
    title: "Bring your parts in",
    body: "Import your parts, vendors and BOMs from the spreadsheets you already keep, as CSV. Nothing is retyped.",
  },
  {
    n: "02",
    title: "Upload the files",
    body: "Drop CAD, drawings and datasheets into the vault. Each one gets a revision, a lifecycle state and a history.",
  },
  {
    n: "03",
    title: "Invite the team",
    body: "Give people a role, set who approves what, and start the first change order. Most teams are running within a week.",
  },
];

export function HowItWorks() {
  return (
    <Section id="how">
      <SectionHeading eyebrow="How it works" title="Live by the end of the week." center>
        No consultants and no migration project. A small team can set it up in an afternoon.
      </SectionHeading>
      <ol className="mt-16 grid gap-px overflow-hidden rounded-2xl border border-foreground/8 bg-foreground/8 md:grid-cols-3">
        {STEPS.map((s) => (
          <li key={s.n} className="space-y-3 bg-frame p-8">
            <p className="font-mono text-sm text-primary">{s.n}</p>
            <h3 className="text-lg font-medium tracking-tight">{s.title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{s.body}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
