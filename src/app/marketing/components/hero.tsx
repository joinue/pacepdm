import { ArrowRight } from "@/components/icons";
import { LOGIN_URL, REGISTER_URL } from "@/components/marketing/links";
import { ProductWindow } from "./product-window";

export function Hero() {
  return (
    <section className="relative isolate">
      {/* Backdrop: a faint grid that fades out, and a glow behind the window. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--color-foreground)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-foreground)_1px,transparent_1px)] bg-[size:4rem_4rem] opacity-[0.04] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,black,transparent)]" />
        <div className="absolute left-1/2 top-[28rem] h-[36rem] w-[64rem] -translate-x-1/2 rounded-full bg-primary/15 blur-[8rem]" />
      </div>

      <div className="mx-auto max-w-6xl px-6 pt-20 text-center sm:pt-28">
        <a
          href="#pricing"
          className="group mx-auto mb-8 inline-flex items-center gap-2 rounded-full border border-foreground/10 bg-foreground/5 py-1 pl-1 pr-3 text-xs text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
        >
          <span className="rounded-full bg-primary/15 px-2 py-0.5 font-medium text-primary">
            Beta
          </span>
          Free while we build it
          <ArrowRight
            className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </a>

        <h1 className="mx-auto max-w-4xl text-balance bg-gradient-to-b from-foreground to-foreground/60 bg-clip-text text-5xl font-semibold tracking-tighter text-transparent sm:text-6xl lg:text-7xl">
          Product data, without the PLM rollout.
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-pretty text-lg leading-relaxed text-muted-foreground">
          A file vault with check-out, revisions that make sense, BOMs, change orders with routed
          approvals, and a CAD viewer in the browser. Built for hardware teams that have outgrown
          the shared drive and the spreadsheet.
        </p>

        <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href={REGISTER_URL}
            className="group inline-flex h-11 items-center gap-2 rounded-full bg-foreground px-6 text-sm font-medium text-frame transition-opacity hover:opacity-90"
          >
            Create a free workspace
            <ArrowRight
              className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </a>
          <a
            href={LOGIN_URL}
            className="inline-flex h-11 items-center rounded-full border border-foreground/10 bg-foreground/3 px-6 text-sm font-medium transition-colors hover:bg-foreground/8"
          >
            Sign in
          </a>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          No credit card. No install. Bring your parts in from a CSV.
        </p>
      </div>

      <div className="mx-auto mt-16 max-w-6xl px-4 sm:mt-20 sm:px-6">
        <div className="relative">
          <div
            aria-hidden="true"
            className="absolute -inset-px rounded-xl bg-gradient-to-b from-foreground/20 via-foreground/5 to-transparent"
          />
          <div className="relative [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
            <ProductWindow />
          </div>
        </div>
      </div>
    </section>
  );
}
