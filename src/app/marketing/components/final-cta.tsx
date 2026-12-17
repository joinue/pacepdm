import { ArrowRight } from "@/components/icons";
import { SignedInSwap } from "@/components/marketing/account-links";
import { LOGIN_URL, REGISTER_URL } from "@/components/marketing/links";

export function FinalCta() {
  return (
    <section className="relative isolate overflow-hidden border-t border-foreground/8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--color-foreground)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-foreground)_1px,transparent_1px)] bg-[size:4rem_4rem] opacity-[0.04] [mask-image:radial-gradient(ellipse_60%_70%_at_50%_100%,black,transparent)]" />
        <div className="absolute -bottom-48 left-1/2 h-[28rem] w-[48rem] -translate-x-1/2 rounded-full bg-primary/20 blur-[8rem]" />
      </div>
      <div className="mx-auto max-w-6xl px-6 py-28 text-center lg:py-40">
        <h2 className="mk-reveal mx-auto max-w-3xl text-balance bg-gradient-to-b from-foreground to-foreground/60 bg-clip-text text-4xl font-semibold tracking-tighter text-transparent sm:text-6xl">
          Know which revision is the real one.
        </h2>
        <p className="mk-reveal mx-auto mt-6 max-w-lg text-lg text-muted-foreground">
          Setting up a workspace takes a couple of minutes.
        </p>
        <div className="mk-reveal mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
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
          <SignedInSwap
            className="inline-flex h-11 items-center rounded-full border border-foreground/10 bg-foreground/3 px-6 text-sm font-medium transition-colors hover:bg-foreground/8"
            signedOut={
              <a
                href={LOGIN_URL}
                className="inline-flex h-11 items-center rounded-full border border-foreground/10 bg-foreground/3 px-6 text-sm font-medium transition-colors hover:bg-foreground/8"
              >
                Sign in
              </a>
            }
          />
        </div>
      </div>
    </section>
  );
}
