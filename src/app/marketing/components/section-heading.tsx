import { cn } from "@/lib/utils";

export function SectionHeading({
  eyebrow,
  title,
  children,
  center = false,
}: {
  eyebrow: string;
  title: React.ReactNode;
  children?: React.ReactNode;
  center?: boolean;
}) {
  return (
    <div className={cn("max-w-2xl space-y-4", center && "mx-auto text-center")}>
      <p className="font-mono text-xs uppercase tracking-widest text-primary">{eyebrow}</p>
      <h2 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {children && (
        <p className="text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
          {children}
        </p>
      )}
    </div>
  );
}

/** A full-bleed section with the site's hairline divider and rhythm. */
export function Section({
  id,
  children,
  className,
}: {
  id?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={cn("scroll-mt-14 border-t border-foreground/8", className)}>
      <div className="mx-auto max-w-6xl px-6 py-24 lg:py-32">{children}</div>
    </section>
  );
}
