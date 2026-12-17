import Link from "next/link";
import { notFound } from "next/navigation";
import { HelpArticleBody } from "@/components/help/article-body";
import { HelpContact } from "@/components/help/help-contact";
import { HelpFeedback } from "@/components/help/help-feedback";
import {
  HelpArticleRows,
  HelpRail,
  HelpTrail,
  helpMetadata,
  helpTitle,
} from "@/components/help/help-chrome";
import { HelpToc } from "@/components/help/help-toc";
import {
  allHelpArticles,
  getHelpArticle,
  helpArticleHref,
  helpArticleRef,
  helpCategoryHref,
  resolveHelpRef,
} from "@/lib/help";
import { HELP_TOC_MIN_SECTIONS, articleHeadings } from "@/lib/help/blocks";
import { formatHelpDate, helpArticleUpdated } from "@/lib/help/stamps";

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

  const position = category.articles.indexOf(article);
  const previous = category.articles[position - 1];
  const next = category.articles[position + 1];
  const showToc = headings.length >= HELP_TOC_MIN_SECTIONS;
  const ref = helpArticleRef(category, article);
  const updated = helpArticleUpdated(ref);

  return (
    <div className="mx-auto grid max-w-6xl gap-x-12 px-6 pt-10 pb-24 sm:pt-14 lg:grid-cols-12">
      <aside className="hidden lg:col-span-3 lg:block">
        <div className="sticky top-24 mt-24">
          <HelpRail
            label={category.title}
            items={category.articles.map((a) => ({
              href: helpArticleHref(category, a),
              title: a.title,
              current: a.slug === article.slug,
            }))}
          />
        </div>
      </aside>

      <div className="min-w-0 lg:col-span-9 xl:col-span-6">
        <HelpTrail trail={[{ href: helpCategoryHref(category), label: category.title }]} />
        <article className="mk-enter mt-10">
          <h1 className="text-4xl font-semibold tracking-tighter text-balance">{article.title}</h1>
          <p className="mt-4 text-lg leading-relaxed text-pretty text-muted-foreground">
            {article.summary}
          </p>
          {updated ? (
            <p className="mt-4 text-xs text-muted-foreground">
              Updated <time dateTime={updated}>{formatHelpDate(updated)}</time>
            </p>
          ) : null}
          {showToc ? <HelpToc headings={headings} className="mt-8 xl:hidden" /> : null}
          <div className="mt-10 border-t border-foreground/10 pt-8">
            <HelpArticleBody blocks={article.body} />
          </div>
        </article>

        <div className="mt-14 border-t border-foreground/10 pt-6">
          <HelpFeedback key={ref} articleRef={ref} />
        </div>

        {previous || next ? (
          <nav
            aria-label={`More in ${category.title}`}
            className="mt-10 grid gap-3 border-t border-foreground/10 pt-6 sm:grid-cols-2"
          >
            {previous ? (
              <Link href={helpArticleHref(category, previous)} className="group">
                <span className="text-xs text-muted-foreground">Previous</span>
                <span className="mt-1 block font-medium transition-colors group-hover:text-primary">
                  {previous.title}
                </span>
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link href={helpArticleHref(category, next)} className="group sm:text-right">
                <span className="text-xs text-muted-foreground">Next</span>
                <span className="mt-1 block font-medium transition-colors group-hover:text-primary">
                  {next.title}
                </span>
              </Link>
            ) : null}
          </nav>
        ) : null}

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

        <div className="mt-14">
          <HelpContact />
        </div>
      </div>

      {showToc ? (
        <aside className="hidden xl:col-span-3 xl:block">
          <div className="sticky top-24 mt-24">
            <HelpToc headings={headings} />
          </div>
        </aside>
      ) : null}
    </div>
  );
}
