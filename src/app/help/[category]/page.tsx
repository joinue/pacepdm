import { notFound } from "next/navigation";
import { HelpContact } from "@/components/help/help-contact";
import {
  HelpArticleRows,
  HelpRail,
  HelpTrail,
  helpMetadata,
  helpSectionNumber,
  helpTitle,
} from "@/components/help/help-chrome";
import { HELP_CATEGORIES, getHelpCategory, helpArticleHref, helpCategoryHref } from "@/lib/help";

// One page per topic, prerendered at build. Any other slug is a real 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return HELP_CATEGORIES.map((c) => ({ category: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }) {
  const category = getHelpCategory((await params).category);
  if (!category) return {};
  return helpMetadata({
    path: helpCategoryHref(category),
    title: helpTitle(category.title),
    description: category.blurb,
  });
}

export default async function HelpCategoryPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const category = getHelpCategory((await params).category);
  if (!category) notFound();

  const index = HELP_CATEGORIES.indexOf(category);

  return (
    <div className="mx-auto grid max-w-6xl gap-x-12 px-6 pt-10 pb-24 sm:pt-14 lg:grid-cols-12">
      <aside className="hidden lg:col-span-3 lg:block">
        <div className="sticky top-24 mt-24">
          <HelpRail
            label="Topics"
            items={HELP_CATEGORIES.map((c, i) => ({
              href: helpCategoryHref(c),
              title: c.title,
              number: helpSectionNumber(i),
              current: c.slug === category.slug,
            }))}
          />
        </div>
      </aside>

      <div className="min-w-0 lg:col-span-9 xl:col-span-8">
        <HelpTrail trail={[]} />
        <header className="mk-enter mt-10">
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            {helpSectionNumber(index)} / {helpSectionNumber(HELP_CATEGORIES.length - 1)}
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tighter text-balance sm:text-5xl">
            {category.title}
          </h1>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
            {category.blurb}
          </p>
        </header>
        <div className="mk-enter mt-10 [--mk-delay:120ms]">
          <HelpArticleRows
            rows={category.articles.map((article) => ({
              href: helpArticleHref(category, article),
              title: article.title,
              detail: article.summary,
            }))}
          />
        </div>
        <div className="mt-14">
          <HelpContact />
        </div>
      </div>
    </div>
  );
}
