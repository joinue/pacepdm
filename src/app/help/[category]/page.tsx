import { notFound } from "next/navigation";
import { HelpContact } from "@/components/help/help-contact";
import { HelpArticleRows, HelpTrail, helpMetadata, helpTitle } from "@/components/help/help-chrome";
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

  return (
    <div className="px-6 pt-10 pb-24 sm:pt-14">
      <div className="mx-auto max-w-3xl">
        <HelpTrail trail={[]} />
        <div className="mt-8 flex items-start gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <category.icon className="size-5" />
          </span>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-balance">{category.title}</h1>
            <p className="mt-1.5 leading-relaxed text-muted-foreground">{category.blurb}</p>
          </div>
        </div>
        <div className="mt-8">
          <HelpArticleRows
            rows={category.articles.map((article) => ({
              href: helpArticleHref(category, article),
              title: article.title,
              detail: article.summary,
            }))}
          />
        </div>
        <div className="mt-12">
          <HelpContact />
        </div>
      </div>
    </div>
  );
}
