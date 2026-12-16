import { Section, SectionHeading } from "./section-heading";
import { IsoPart } from "./iso-part";

const RENDERS = ["STEP", "STP", "IGES", "IGS", "STL", "OBJ"];
const STORES = ["SLDPRT", "SLDASM", "DWG", "DXF", "PDF", "PNG", "XLSX", "ZIP"];

export function ViewerSection() {
  return (
    <Section>
      <div className="grid items-center gap-14 lg:grid-cols-2">
        <div className="space-y-8">
          <SectionHeading eyebrow="In the browser" title="Open a STEP file in a browser tab.">
            Click a model in the vault and turn it around. The engineer who drew it, the reviewer
            approving the change and the machinist on the floor all see the same part, with nothing
            to install.
          </SectionHeading>
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs text-muted-foreground">Renders in 3D</p>
              <div className="flex flex-wrap gap-1.5">
                {RENDERS.map((f) => (
                  <span
                    key={f}
                    className="rounded-md border border-primary/25 bg-primary/10 px-2 py-1 font-mono text-2xs text-primary"
                  >
                    .{f.toLowerCase()}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs text-muted-foreground">Versions anything else</p>
              <div className="flex flex-wrap gap-1.5">
                {STORES.map((f) => (
                  <span
                    key={f}
                    className="rounded-md border border-foreground/10 bg-foreground/3 px-2 py-1 font-mono text-2xs text-muted-foreground"
                  >
                    .{f.toLowerCase()}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="relative aspect-square overflow-hidden rounded-2xl border border-foreground/8 bg-panel/60">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(to_right,var(--color-foreground)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-foreground)_1px,transparent_1px)] bg-[size:2rem_2rem] opacity-[0.04]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,color-mix(in_oklab,var(--color-primary)_20%,transparent),transparent_60%)]"
          />
          <IsoPart className="relative h-full w-full p-16" />
          <div className="absolute inset-x-4 bottom-4 flex items-center justify-between rounded-lg border border-foreground/8 bg-frame/70 px-3 py-2 backdrop-blur">
            <span className="text-xs">Motor mount bracket.step</span>
            <span className="font-mono text-2xs text-muted-foreground">Rev C · v4</span>
          </div>
        </div>
      </div>
    </Section>
  );
}
