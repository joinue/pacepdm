import { Plus } from "@/components/icons";
import { CONTACT_URL } from "@/components/marketing/links";
import { Section, SectionHeading } from "./section-heading";

const QUESTIONS = [
  {
    q: "Is it really free?",
    a: "Yes, for now. PACE PDM is in beta and every feature is open. Paid plans will come later, beta workspaces keep a permanent discount, and nobody is moved onto a plan without being told first.",
  },
  {
    q: "Do I need to install anything, or a CAD plugin?",
    a: "No. It runs in the browser. STEP, IGES, STL and OBJ models open in a 3D viewer right in the page, and every other file type is stored and versioned as it is.",
  },
  {
    q: "Who is it for?",
    a: "Small and medium hardware teams: a handful to a few dozen people who design parts, buy them from vendors and need to know which revision is the real one. If you are running parts out of a spreadsheet and a shared drive, it is for you.",
  },
  {
    q: "How is it different from a full PLM system?",
    a: "It covers what most teams actually use (a vault, revisions, BOMs, change orders, approvals, releases) without the months of setup, the consultants or the per-seat bill.",
  },
  {
    q: "Can I get my data back out?",
    a: "Always. Files download exactly as they were uploaded, and parts and BOMs export to CSV.",
  },
  {
    q: "Who is behind it?",
    a: "PACE PDM is made by Joinue LLC, alongside the teams that use it. If something you need is missing, tell us: that is how the roadmap gets written.",
  },
];

export function Faq() {
  return (
    <Section id="questions">
      <div className="grid gap-14 lg:grid-cols-3">
        <div className="space-y-6">
          <SectionHeading eyebrow="Questions" title="Asked and answered." />
          <p className="text-sm text-muted-foreground">
            Something else?{" "}
            <a
              href={CONTACT_URL}
              className="text-foreground underline underline-offset-4 hover:text-primary"
            >
              Write to us
            </a>
            .
          </p>
        </div>
        <div className="divide-y divide-foreground/8 border-y border-foreground/8 lg:col-span-2">
          {QUESTIONS.map(({ q, a }) => (
            <details key={q} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left font-medium transition-colors hover:text-primary [&::-webkit-details-marker]:hidden">
                {q}
                <Plus
                  className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-45"
                  aria-hidden="true"
                />
              </summary>
              <p className="-mt-1 pb-5 pr-10 text-sm leading-relaxed text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </Section>
  );
}
