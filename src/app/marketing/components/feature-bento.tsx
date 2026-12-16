import { Check, Link2, Lock, Package } from "@/components/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";
import { Section, SectionHeading } from "./section-heading";

function Card({
  title,
  body,
  className,
  children,
}: {
  title: string;
  body: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl border border-foreground/8 bg-panel/60 transition-colors hover:border-foreground/15",
        className
      )}
    >
      <div className="relative flex min-h-48 flex-1 items-center justify-center overflow-hidden border-b border-foreground/5 bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--color-foreground)_5%,transparent),transparent_70%)] p-6">
        {children}
      </div>
      <div className="space-y-1.5 p-6">
        <h3 className="font-medium tracking-tight">{title}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

function Initials({ children, className }: { children: string; className?: string }) {
  return (
    <span
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-3xs font-medium",
        className
      )}
    >
      {children}
    </span>
  );
}

function Revisions() {
  const revs = [
    { label: "Rev A", sub: "v1–v3", state: "Obsolete" },
    { label: "Rev B", sub: "v1–v2", state: "Obsolete" },
    { label: "Rev C", sub: "v4", state: "Released" },
  ];
  return (
    <div className="flex w-full max-w-md items-center">
      {revs.map((r, i) => (
        <div key={r.label} className="flex flex-1 items-center last:flex-none">
          <div
            className={cn(
              "rounded-xl border px-3 py-2.5 text-center",
              i === revs.length - 1
                ? "border-primary/40 bg-primary/10 shadow-lg shadow-primary/10"
                : "border-foreground/10 bg-foreground/3 opacity-70"
            )}
          >
            <p className="font-mono text-sm font-medium">{r.label}</p>
            <p className="mb-1.5 font-mono text-3xs text-muted-foreground">{r.sub}</p>
            <StatusBadge kind="lifecycle" status={r.state} />
          </div>
          {i < revs.length - 1 && (
            <div className="mx-1 h-px flex-1 bg-gradient-to-r from-foreground/10 to-foreground/30" />
          )}
        </div>
      ))}
    </div>
  );
}

function Checkout() {
  return (
    <div className="w-full max-w-xs space-y-2">
      <div className="rounded-xl border border-foreground/10 bg-frame/60 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-xs font-medium">Main housing.sldprt</p>
          <Lock className="h-3.5 w-3.5 text-info" aria-hidden="true" />
        </div>
        <div className="mt-2 flex items-center gap-2 text-2xs text-muted-foreground">
          <Initials>PS</Initials>
          Checked out by Priya · 2h ago
        </div>
      </div>
      <div className="flex gap-2 text-2xs">
        <span className="flex-1 rounded-lg bg-foreground px-3 py-1.5 text-center font-medium text-frame">
          Check in v3
        </span>
        <span className="flex-1 rounded-lg bg-foreground/8 px-3 py-1.5 text-center text-muted-foreground">
          Undo check-out
        </span>
      </div>
    </div>
  );
}

function Approvals() {
  const steps = [
    { who: "Engineering", name: "DK", state: "APPROVED" },
    { who: "Quality", name: "MR", state: "APPROVED" },
    { who: "Manufacturing", name: "JL", state: "PENDING" },
  ];
  return (
    <div className="w-full max-w-sm rounded-xl border border-foreground/10 bg-frame/60 p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="font-mono text-xs font-medium">ECO-0042</p>
        <StatusBadge kind="eco" status="IN_REVIEW" />
      </div>
      <p className="mb-4 text-xs text-muted-foreground">Thicken motor mount flange to 4 mm</p>
      <ol className="space-y-2.5">
        {steps.map((s, i) => (
          <li key={s.who} className="flex items-center gap-3 text-xs">
            <span className="w-4 font-mono text-3xs text-muted-foreground">{i + 1}</span>
            <Initials>{s.name}</Initials>
            <span className="flex-1">{s.who}</span>
            <StatusBadge kind="approval" status={s.state} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function Bom() {
  const lines = [
    { depth: 0, pn: "ASM-3000", name: "Drive module", qty: "", cost: "$412.80" },
    { depth: 1, pn: "HSG-2001", name: "Main housing", qty: "1", cost: "$186.00" },
    { depth: 1, pn: "ASM-3100", name: "Shaft sub-assembly", qty: "1", cost: "$94.40" },
    { depth: 2, pn: "SFT-0310", name: "Drive shaft", qty: "1", cost: "$61.20" },
    { depth: 2, pn: "BRG-6001", name: "Bearing, 6001-2RS", qty: "2", cost: "$33.20" },
    { depth: 1, pn: "BRK-1042", name: "Motor mount bracket", qty: "2", cost: "$132.40" },
  ];
  return (
    <div className="w-full max-w-sm rounded-xl border border-foreground/10 bg-frame/60 p-2 font-mono text-2xs">
      {lines.map((l) => (
        <div
          key={l.pn}
          className={cn(
            "flex items-center gap-2 rounded-md px-2 py-1.5",
            l.depth === 0 && "bg-foreground/5 font-medium"
          )}
        >
          <span
            style={{ paddingLeft: `${l.depth * 0.875}rem` }}
            className="flex flex-1 items-center gap-2 truncate"
          >
            {l.depth > 0 && <span className="text-muted-foreground">└</span>}
            <span className="text-muted-foreground">{l.pn}</span>
            <span className="truncate font-sans">{l.name}</span>
          </span>
          <span className="w-5 text-right text-muted-foreground">{l.qty && `×${l.qty}`}</span>
          <span className="w-14 text-right">{l.cost}</span>
        </div>
      ))}
    </div>
  );
}

function Audit() {
  const lines = [
    ["14:02", "Priya", "checked in", "HSG-2001 v3"],
    ["13:47", "Dana", "approved", "ECO-0042"],
    ["11:20", "Jun", "released", "BRK-1042 Rev C"],
    ["09:05", "Mo", "linked", "SFT-0310 → ASM-3100"],
  ];
  return (
    <div className="w-full max-w-xs space-y-1.5 font-mono text-2xs">
      {lines.map(([t, who, verb, what], i) => (
        <div key={t} className={cn("flex gap-2", i > 1 && "opacity-60", i > 2 && "opacity-35")}>
          <span className="text-muted-foreground">{t}</span>
          <span className="truncate">
            {who} <span className="text-muted-foreground">{verb}</span> {what}
          </span>
        </div>
      ))}
    </div>
  );
}

function Release() {
  return (
    <div className="w-full max-w-xs rounded-xl border border-foreground/10 bg-frame/60 p-4">
      <div className="mb-3 flex items-center gap-2">
        <Package className="h-4 w-4 text-primary" aria-hidden="true" />
        <p className="text-xs font-medium">Drive module · Release 3</p>
      </div>
      <div className="mb-3 grid grid-cols-3 gap-2 text-center">
        {[
          ["14", "files"],
          ["1", "BOM"],
          ["2", "ECOs"],
        ].map(([n, l]) => (
          <div key={l} className="rounded-lg bg-foreground/5 py-2">
            <p className="text-sm font-semibold">{n}</p>
            <p className="text-3xs text-muted-foreground">{l}</p>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1.5 text-2xs text-primary">
        <Link2 className="h-3 w-3" aria-hidden="true" />
        <span className="truncate">Share link for your vendor</span>
      </div>
    </div>
  );
}

function Lifecycle() {
  const transitions = [
    { from: "WIP", to: "In Review" },
    { from: "In Review", to: "Released", gated: true },
    { from: "Released", to: "Obsolete" },
  ];
  return (
    <div className="w-full max-w-xs space-y-1.5">
      {transitions.map((t) => (
        <div
          key={t.from + t.to}
          className="flex items-center gap-2 rounded-lg border border-foreground/8 bg-frame/60 px-3 py-2"
        >
          <StatusBadge kind="lifecycle" status={t.from} />
          <span className="text-xs text-muted-foreground">→</span>
          <StatusBadge kind="lifecycle" status={t.to} />
          {t.gated && (
            <span className="ml-auto flex items-center gap-1 text-3xs text-muted-foreground">
              <Check className="h-3 w-3 text-success" aria-hidden="true" />
              Approval
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export function FeatureBento() {
  return (
    <Section id="product">
      <SectionHeading eyebrow="The product" title="Everything a part goes through, in one place.">
        From the first upload to the release package your vendor builds from. Each piece works on
        its own and is better with the rest.
      </SectionHeading>

      <div className="mt-14 grid gap-4 md:grid-cols-6">
        <Card
          className="md:col-span-4"
          title="Revisions you can read"
          body="Rev C · v4: the revision is what you released, the version is how many times you saved it. Earlier ones stay a click away."
        >
          <Revisions />
        </Card>
        <Card
          className="md:col-span-2"
          title="Check out, check in"
          body="One person edits a file at a time. Nobody overwrites anybody."
        >
          <Checkout />
        </Card>
        <Card
          className="md:col-span-3"
          title="Change orders that route themselves"
          body="An ECO goes to the right reviewers, in order. Nobody chases signatures in email."
        >
          <Approvals />
        </Card>
        <Card
          className="md:col-span-3"
          title="Multi-level BOMs"
          body="Nest assemblies as deep as they go. Cost and weight roll up. Import and export as CSV."
        >
          <Bom />
        </Card>
        <Card
          className="md:col-span-2"
          title="Lifecycle your way"
          body="Name your own states and choose which transitions need a sign-off."
        >
          <Lifecycle />
        </Card>
        <Card
          className="md:col-span-2"
          title="Release packages"
          body="Implementing an ECO freezes the files and BOM into one handoff you can share."
        >
          <Release />
        </Card>
        <Card
          className="md:col-span-2"
          title="On the record"
          body="Who changed what, and when, for every file, part, BOM and ECO."
        >
          <Audit />
        </Card>
      </div>
    </Section>
  );
}
