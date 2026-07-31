import type { Locale } from "../i18n/types";
import { DEFAULT_DOC_ARTICLE_ID, DOC_CATALOG } from "./catalog";
import { DOC_ARTICLES_EN, DOC_SECTION_TITLES_EN } from "./en";
import { DOC_ARTICLES_RU, DOC_SECTION_TITLES_RU } from "./ru";
import type { DocArticleBody, DocArticleId, DocSectionView } from "./types";

export { DEFAULT_DOC_ARTICLE_ID, DOC_CATALOG } from "./catalog";
export type {
  DocArticleBody,
  DocArticleId,
  DocBlock,
  DocSectionId,
  DocSectionView,
  DocUiIcon,
  DocUiItem,
} from "./types";

function articlesFor(locale: Locale): Record<DocArticleId, DocArticleBody> {
  return locale === "ru" ? DOC_ARTICLES_RU : DOC_ARTICLES_EN;
}

function sectionTitlesFor(locale: Locale): Record<string, string> {
  return locale === "ru" ? DOC_SECTION_TITLES_RU : DOC_SECTION_TITLES_EN;
}

export function getHelpDocs(locale: Locale): DocSectionView[] {
  const articles = articlesFor(locale);
  const titles = sectionTitlesFor(locale);
  return DOC_CATALOG.map((section) => ({
    id: section.id,
    title: titles[section.id] ?? section.id,
    articles: section.articleIds.map((id) => articles[id]),
  }));
}

export function getArticle(locale: Locale, id: DocArticleId): DocArticleBody {
  const articles = articlesFor(locale);
  return articles[id] ?? articles[DEFAULT_DOC_ARTICLE_ID];
}

export function isDocArticleId(value: string): value is DocArticleId {
  return Object.prototype.hasOwnProperty.call(DOC_ARTICLES_EN, value);
}

export function findArticleId(
  locale: Locale,
  query: string,
): DocArticleId | null {
  const q = query.trim().toLowerCase();
  if (!q) {
    return null;
  }
  for (const section of getHelpDocs(locale)) {
    for (const article of section.articles) {
      const hay = [
        article.title,
        article.summary,
        ...(article.keywords ?? []),
      ]
        .join(" ")
        .toLowerCase();
      if (hay.includes(q)) {
        return article.id;
      }
    }
  }
  return null;
}

export function filterHelpDocs(locale: Locale, query: string): DocSectionView[] {
  const q = query.trim().toLowerCase();
  const all = getHelpDocs(locale);
  if (!q) {
    return all;
  }
  return all
    .map((section) => ({
      ...section,
      articles: section.articles.filter((article) => {
        const hay = [
          article.title,
          article.summary,
          ...(article.keywords ?? []),
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      }),
    }))
    .filter((section) => section.articles.length > 0);
}
