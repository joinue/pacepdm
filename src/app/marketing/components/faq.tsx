import Link from "next/link";
import { Plus } from "@/components/icons";
import { CONTACT_URL } from "@/components/marketing/links";
import { Section, SectionHeading } from "./section-heading";

const QUESTIONS = [
  {
    q: "Is it free?",
    a: "Yes, while it's in beta. Paid plans will come later, beta workspaces keep a discount, and nobody is moved onto a plan without being told first.",
  },
  {
    q: "How do we get our existing parts in?",
    a: "Parts, vendors and BOMs import from CSV, so the spreadsheet you have now is the starting point. Files upload by drag and drop.",
  },
  {
    q: "Does it need a CAD plugin?",
    a: "No. You check a file out, edit it in your CAD tool as usual, and check it back in.",
  },
  {
    q: "Can we get our data out?",
    a: "Yes. Files download exactly as they were uploaded, and parts and BOMs export to CSV.",
  },
  {
    q: "Who makes it?",
    a: "Joinue LLC. If something you need is missing, write to us.",
  },
];

export function Faq() {
  return (
    <Section id="questions">
      <div className="grid gap-14 lg:grid-cols-3">
        <div className="space-y-6">
          <SectionHeading title="Questions" />
          <p className="text-sm text-muted-foreground">
            How a feature works is in the{" "}
            <Link
              href="/help"
              className="text-foreground underline underline-offset-4 hover:text-primary"
            >
              help center
            </Link>
            . Anything else,{" "}
            <a
              href={CONTACT_URL}
              className="text-foreground underline underline-offset-4 hover:text-primary"
            >
              write to us
            </a>
            .
          </p>
        </div>
        <div className="mk-reveal divide-y divide-foreground/8 border-y border-foreground/8 lg:col-span-2">
          {QUESTIONS.map(({ q, a }) => (
            <details key={q} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left font-medium transition-colors hover:text-primary [&::-webkit-details-marker]:hidden">
                {q}
                <Plus
                  className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-45"
                  aria-hidden="true"
                />
              </summary>
              <p className="mk-answer -mt-1 pb-5 pr-10 text-sm leading-relaxed text-muted-foreground">
                {a}
              </p>
            </details>
          ))}
        </div>
      </div>
    </Section>
  );
}
