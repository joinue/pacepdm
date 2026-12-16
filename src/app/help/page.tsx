import Link from "next/link";
import { HelpContact } from "@/components/help/help-contact";
import { HelpArticleRows, helpMetadata } from "@/components/help/help-chrome";
import { HelpSearch } from "@/components/help/help-search";
import {
  HELP_CATEGORIES,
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

export default function HelpHubPage() {
  const popular = popularHelpArticles();
  return (
    <div className="px-6 pt-16 pb-24 sm:pt-20">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Help center
        </h1>
        <p className="mx-auto mt-4 max-w-xl leading-relaxed text-balance text-muted-foreground">
          How PACE works, written from the app itself.
        </p>
      </div>

      <HelpSearch className="mx-auto mt-8 max-w-xl" />

      {popular.length > 0 ? (
        <section className="mx-auto mt-14 max-w-3xl">
          <h2 className="text-sm font-medium text-muted-foreground">Popular articles</h2>
          <div className="mt-3">
            <HelpArticleRows
              rows={popular.map(({ category, article }) => ({
                href: helpArticleHref(category, article),
                title: article.title,
                detail: category.title,
              }))}
            />
          </div>
        </section>
      ) : null}

      <section className="mx-auto mt-14 max-w-5xl">
        <h2 className="text-sm font-medium text-muted-foreground">Topics</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {HELP_CATEGORIES.map((category) => (
            <Link
              key={category.slug}
              href={helpCategoryHref(category)}
              className="group flex h-full flex-col rounded-2xl border border-border bg-card p-6 transition-colors hover:bg-muted"
            >
              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
                <category.icon className="size-5" />
              </span>
              <h3 className="mt-4 font-semibold tracking-tight">{category.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {category.blurb}
              </p>
              <p className="mt-3 text-xs text-muted-foreground">
                {category.articles.length} {category.articles.length === 1 ? "article" : "articles"}
              </p>
            </Link>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-14 max-w-3xl">
        <HelpContact />
      </section>
    </div>
  );
}
