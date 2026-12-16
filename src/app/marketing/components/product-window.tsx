import {
  ApprovalsIcon,
  BomsIcon,
  EcosIcon,
  FileBox,
  HomeIcon,
  Lock,
  PartsIcon,
  ProjectsIcon,
  ReleasesIcon,
  Search,
  VaultIcon,
} from "@/components/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";
import { IsoPart } from "./iso-part";

/**
 * A drawing of the vault, built from the same tokens and status badges as the
 * app, for the hero. It is illustrative: the rows are made up, and nothing in
 * it is interactive.
 */

const NAV = [
  { icon: HomeIcon, label: "Home" },
  { icon: ProjectsIcon, label: "Projects" },
  { icon: VaultIcon, label: "Vault", active: true },
  { icon: PartsIcon, label: "Parts" },
  { icon: BomsIcon, label: "BOMs" },
  { icon: EcosIcon, label: "ECOs" },
  { icon: ApprovalsIcon, label: "Approvals", count: 3 },
  { icon: ReleasesIcon, label: "Releases" },
];

const ROWS = [
  {
    name: "Motor mount bracket.step",
    pn: "BRK-1042",
    rev: "C",
    v: 4,
    state: "Released",
    selected: true,
  },
  {
    name: "Main housing.sldprt",
    pn: "HSG-2001",
    rev: "B",
    v: 2,
    state: "In Review",
    lock: "Priya",
  },
  { name: "Drive shaft.step", pn: "SFT-0310", rev: "A", v: 7, state: "WIP", lock: "You" },
  { name: "Cover plate.dxf", pn: "PLT-0102", rev: "D", v: 1, state: "Released" },
  { name: "Assembly drawing.pdf", pn: "ASM-3000", rev: "B", v: 3, state: "In Review" },
  { name: "Spacer, 12 mm.stl", pn: "SPC-0012", rev: "A", v: 2, state: "Obsolete" },
];

export function ProductWindow() {
  return (
    <div className="overflow-hidden rounded-xl border border-foreground/10 bg-panel shadow-2xl shadow-frame ring-1 ring-frame">
      {/* Title bar */}
      <div className="flex h-10 items-center gap-2 border-b border-foreground/8 bg-frame/60 px-4">
        <span className="h-2.5 w-2.5 rounded-full bg-foreground/15" />
        <span className="h-2.5 w-2.5 rounded-full bg-foreground/15" />
        <span className="h-2.5 w-2.5 rounded-full bg-foreground/15" />
        <div className="mx-auto flex h-6 w-full max-w-xs items-center justify-center gap-1.5 rounded-md bg-foreground/5 text-2xs text-muted-foreground">
          <Lock className="h-3 w-3" aria-hidden="true" />
          app.pacepdm.com/vault
        </div>
        <span className="w-12" />
      </div>

      <div className="flex text-left">
        {/* Sidebar */}
        <aside className="hidden w-44 shrink-0 border-r border-foreground/8 bg-frame/40 p-3 md:block">
          <div className="mb-4 flex items-center gap-2 px-2 pt-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/pdm-mark-white.svg" alt="" className="h-4 w-4" />
            <span className="text-xs font-semibold">Acme Robotics</span>
          </div>
          <ul className="space-y-0.5">
            {NAV.map(({ icon: Icon, label, active, count }) => (
              <li
                key={label}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-xs",
                  active ? "bg-foreground/8 text-primary" : "text-muted-foreground"
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="flex-1">{label}</span>
                {count && (
                  <span className="rounded-full bg-primary px-1.5 text-3xs font-medium text-primary-foreground">
                    {count}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </aside>

        {/* File list */}
        <div className="min-w-0 flex-1 p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-2xs text-muted-foreground">Vault / Drivetrain</p>
              <p className="text-base font-semibold tracking-tight">Drivetrain</p>
            </div>
            <div className="hidden h-7 w-52 items-center gap-1.5 whitespace-nowrap rounded-md bg-foreground/5 px-2 text-2xs text-muted-foreground sm:flex">
              <Search className="h-3 w-3" aria-hidden="true" />
              Search name or part number
            </div>
          </div>
          <div className="overflow-hidden rounded-lg border border-foreground/8">
            <div className="grid grid-cols-12 gap-2 border-b border-foreground/8 bg-foreground/3 px-3 py-2 text-3xs font-medium uppercase tracking-wider text-muted-foreground">
              <span className="col-span-7 sm:col-span-5">Name</span>
              <span className="hidden sm:col-span-2 sm:block">Part #</span>
              <span className="col-span-2 hidden sm:block">Rev · version</span>
              <span className="col-span-5 text-right sm:col-span-3 sm:text-left">State</span>
            </div>
            {ROWS.map((r) => (
              <div
                key={r.name}
                className={cn(
                  "grid grid-cols-12 items-center gap-2 border-b border-foreground/5 px-3 py-2.5 last:border-0",
                  r.selected && "bg-primary/8"
                )}
              >
                <div className="col-span-7 flex min-w-0 items-center gap-2 sm:col-span-5">
                  <FileBox
                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs">{r.name}</p>
                    {r.lock && (
                      <p className="flex items-center gap-1 text-3xs text-info">
                        <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                        Checked out by {r.lock}
                      </p>
                    )}
                  </div>
                </div>
                <span className="hidden font-mono text-2xs text-muted-foreground sm:col-span-2 sm:block">
                  {r.pn}
                </span>
                <span className="col-span-2 hidden font-mono text-2xs text-muted-foreground sm:block">
                  Rev {r.rev} · v{r.v}
                </span>
                <span className="col-span-5 flex justify-end sm:col-span-3 sm:justify-start">
                  <StatusBadge kind="lifecycle" status={r.state} />
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Detail panel */}
        <aside className="hidden w-64 shrink-0 border-l border-foreground/8 p-5 lg:block">
          <p className="text-xs font-semibold">Motor mount bracket.step</p>
          <p className="mb-4 font-mono text-2xs text-muted-foreground">BRK-1042 · Rev C · v4</p>
          <div className="relative mb-4 aspect-square overflow-hidden rounded-lg border border-foreground/8 bg-frame bg-[radial-gradient(circle_at_50%_40%,color-mix(in_oklab,var(--color-primary)_18%,transparent),transparent_65%)]">
            <IsoPart className="h-full w-full p-5" />
            <span className="absolute bottom-2 left-2 rounded bg-foreground/8 px-1.5 py-0.5 font-mono text-4xs text-muted-foreground">
              STEP · drag to rotate
            </span>
          </div>
          <dl className="space-y-2 text-2xs">
            {[
              ["Material", "6061-T6 aluminum"],
              ["Mass", "84 g"],
              ["Vendor", "Northline Machining"],
              ["Used in", "2 assemblies"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="truncate">{v}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </div>
  );
}
