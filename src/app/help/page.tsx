import Link from "next/link";
import { ArrowRight } from "@/components/icons";
import { HelpContact } from "@/components/help/help-contact";
import { helpMetadata } from "@/components/help/help-chrome";
import { HelpSearch } from "@/components/help/help-search";
import {
  HELP_CATEGORIES,
  allHelpArticles,
  helpArticleHref,
  helpCategoryHref,
  popularHelpArticles,
} from "@/lib/help";

export const metadata = helpMetadata({
  path: "/help",
  title: "Help center | PACE PDM",
  description:
    "How to use PACE PDM: the vault and check-out, parts and BOMs, ECOs and approvals, releases, projects, and running a workspace.",
});

// The hub reads like the contents page of a manual: a numbered index of every
// topic with every article in it, so most visits are one click from the answer.

function sectionNumber(index: number): string {
  return String(index + 1).padStart(2, "0");
}

export default function HelpHubPage() {
  const popular = popularHelpArticles();
  const articleCount = allHelpArticles().length;

  return (
    <div className="relative isolate">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-96 bg-[linear-gradient(to_right,var(--color-foreground)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-foreground)_1px,transparent_1px)] bg-[size:4rem_4rem] opacity-[0.04] [mask-image:radial-gradient(ellipse_60%_80%_at_20%_0%,black,transparent)]" />
        <div className="mk-breathe absolute -top-40 left-0 h-96 w-2/3 rounded-full bg-primary/10 blur-3xl" />
      </div>

      <header className="mx-auto grid max-w-6xl gap-14 px-6 pt-16 pb-16 sm:pt-24 lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-7">
          <h1 className="mk-enter bg-gradient-to-b from-foreground to-foreground/60 bg-clip-text text-5xl font-semibold tracking-tighter text-transparent sm:text-6xl">
            Help center
          </h1>
          <p className="mk-enter mt-5 max-w-lg text-lg leading-relaxed text-pretty text-muted-foreground [--mk-delay:120ms]">
            How PACE works, written from the app itself. {articleCount} articles in{" "}
            {HELP_CATEGORIES.length} topics.
          </p>
          <HelpSearch className="mk-enter mt-8 max-w-lg [--mk-delay:200ms]" />
        </div>

        {popular.length > 0 ? (
          <section
            aria-labelledby="help-start-here"
            className="mk-enter [--mk-delay:280ms] lg:col-span-5 lg:pt-4"
          >
            <h2 id="help-start-here" className="text-sm font-medium text-muted-foreground">
              Start here
            </h2>
            <ol className="mt-3 border-t border-foreground/10">
              {popular.map(({ category, article }) => (
                <li key={helpArticleHref(category, article)}>
                  <Link
                    href={helpArticleHref(category, article)}
                    className="group flex items-baseline gap-3 border-b border-foreground/10 py-3"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-foreground transition-colors group-hover:text-primary">
                        {article.title}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {category.title}
                      </span>
                    </span>
                    <ArrowRight
                      aria-hidden="true"
                      className="size-4 shrink-0 self-center text-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-primary group-hover:opacity-100"
                    />
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </header>

      <section aria-labelledby="help-topics" className="border-t border-foreground/8">
        <div className="mx-auto max-w-6xl px-6 pt-14 pb-8">
          <h2 id="help-topics" className="text-2xl font-semibold tracking-tight">
            Topics
          </h2>
          <ol className="mt-8">
            {HELP_CATEGORIES.map((category, index) => (
              <li
                key={category.slug}
                className="mk-reveal grid gap-x-10 gap-y-4 border-t border-foreground/8 py-8 lg:grid-cols-12"
              >
                <div className="flex gap-4 lg:col-span-5">
                  <span
                    aria-hidden="true"
                    className="pt-1 font-mono text-xs text-muted-foreground tabular-nums"
                  >
                    {sectionNumber(index)}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold tracking-tight">
                      <Link
                        href={helpCategoryHref(category)}
                        className="transition-colors hover:text-primary"
                      >
                        {category.title}
                      </Link>
                    </h3>
                    <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                      {category.blurb}
                    </p>
                  </div>
                </div>
                <ul className="gap-x-8 pl-8 sm:columns-2 lg:col-span-7 lg:pl-0">
                  {category.articles.map((article) => (
                    <li key={article.slug} className="break-inside-avoid">
                      <Link
                        href={helpArticleHref(category, article)}
                        className="group flex items-start gap-2 py-1.5 text-sm text-foreground/80 transition-colors hover:text-foreground"
                      >
                        <span className="mt-2.5 h-px w-2 shrink-0 bg-foreground/25 transition-all group-hover:w-3 group-hover:bg-primary" />
                        <span>{article.title}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-24">
        <HelpContact />
      </section>
    </div>
  );
}
