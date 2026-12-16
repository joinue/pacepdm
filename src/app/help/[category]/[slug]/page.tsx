import { notFound } from "next/navigation";
import { HelpArticleBody } from "@/components/help/article-body";
import { HelpContact } from "@/components/help/help-contact";
import { HelpArticleRows, HelpTrail, helpMetadata, helpTitle } from "@/components/help/help-chrome";
import { HelpToc } from "@/components/help/help-toc";
import {
  allHelpArticles,
  getHelpArticle,
  helpArticleHref,
  helpCategoryHref,
  resolveHelpRef,
} from "@/lib/help";
import { HELP_TOC_MIN_SECTIONS, articleHeadings } from "@/lib/help/blocks";

// One page per article, prerendered at build. Any other slug is a real 404
// before a byte streams, not a page that answers 200 and says "not found".
export const dynamicParams = false;

export function generateStaticParams() {
  return allHelpArticles().map(({ category, article }) => ({
    category: category.slug,
    slug: article.slug,
  }));
}

type Params = Promise<{ category: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { category, slug } = await params;
  const found = getHelpArticle(category, slug);
  if (!found) return {};
  return helpMetadata({
    path: helpArticleHref(found.category, found.article),
    title: helpTitle(found.article.title),
    description: found.article.summary,
  });
}

export default async function HelpArticlePage({ params }: { params: Params }) {
  const { category: categorySlug, slug } = await params;
  const found = getHelpArticle(categorySlug, slug);
  if (!found) notFound();
  const { category, article } = found;

  const related = (article.related ?? [])
    .map(resolveHelpRef)
    .filter((r): r is NonNullable<typeof r> => r != null);
  const headings = articleHeadings(article);

  return (
    <div className="px-6 pt-10 pb-24 sm:pt-14">
      <div className="mx-auto max-w-2xl">
        <HelpTrail trail={[{ href: helpCategoryHref(category), label: category.title }]} />
        <article className="mt-8">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">{article.title}</h1>
          <p className="mt-3 text-lg leading-relaxed text-muted-foreground">{article.summary}</p>
          {headings.length >= HELP_TOC_MIN_SECTIONS ? <HelpToc headings={headings} /> : null}
          <div className="mt-8">
            <HelpArticleBody blocks={article.body} />
          </div>
        </article>

        {related.length > 0 ? (
          <section className="mt-14">
            <h2 className="text-sm font-medium text-muted-foreground">Related articles</h2>
            <div className="mt-3">
              <HelpArticleRows
                rows={related.map((r) => ({
                  href: helpArticleHref(r.category, r.article),
                  title: r.article.title,
                  detail: r.category.title,
                }))}
              />
            </div>
          </section>
        ) : null}

        <div className="mt-12">
          <HelpContact />
        </div>
      </div>
    </div>
  );
}
