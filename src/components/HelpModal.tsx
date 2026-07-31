import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import {
  DEFAULT_DOC_ARTICLE_ID,
  filterHelpDocs,
  getArticle,
  isDocArticleId,
  type DocArticleId,
} from "../docs";
import { useI18n } from "../i18n";
import { DocArticleView } from "./DocArticleView";

const HELP_ARTICLE_KEY = "laser:helpArticle";

function readStoredArticleId(): DocArticleId {
  try {
    const raw = sessionStorage.getItem(HELP_ARTICLE_KEY);
    if (raw && isDocArticleId(raw)) {
      return raw;
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_DOC_ARTICLE_ID;
}

interface HelpModalProps {
  onClose: () => void;
  initialArticleId?: DocArticleId;
}

export function HelpModal({ onClose, initialArticleId }: HelpModalProps) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [articleId, setArticleId] = useState<DocArticleId>(
    () => initialArticleId ?? readStoredArticleId(),
  );

  const sections = useMemo(() => filterHelpDocs(locale, query), [locale, query]);

  const article = useMemo(() => getArticle(locale, articleId), [locale, articleId]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    try {
      sessionStorage.setItem(HELP_ARTICLE_KEY, articleId);
    } catch {
      /* ignore */
    }
  }, [articleId]);

  // If filter hides the current article, keep showing it but highlight first hit when searching.
  useEffect(() => {
    if (!query.trim() || sections.length === 0) {
      return;
    }
    const stillVisible = sections.some((section) =>
      section.articles.some((item) => item.id === articleId),
    );
    if (!stillVisible) {
      setArticleId(sections[0].articles[0].id);
    }
  }, [query, sections, articleId]);

  function selectArticle(id: DocArticleId) {
    setArticleId(id);
  }

  return createPortal(
    <div className="gcode-modal" role="presentation" onMouseDown={onClose}>
      <div
        className="gcode-modal__panel help-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="gcode-modal__header help-modal__header">
          <h2 id="help-modal-title" className="help-modal__title">
            {t("help.title")}
          </h2>
          <div className="gcode-modal__actions">
            <button
              type="button"
              className="machine-settings-modal__btn machine-settings-modal__btn--ghost"
              onClick={onClose}
            >
              {t("help.close")}
            </button>
          </div>
        </header>

        <div className="help-modal__body">
          <aside className="help-modal__nav" aria-label={t("help.nav")}>
            <input
              type="search"
              className="help-modal__search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("help.search")}
              aria-label={t("help.search")}
            />
            {sections.length === 0 ? (
              <p className="help-modal__empty">{t("help.emptySearch")}</p>
            ) : (
              <nav className="help-modal__toc">
                {sections.map((section) => (
                  <div key={section.id} className="help-modal__section">
                    <div className="help-modal__section-title">{section.title}</div>
                    <ul className="help-modal__article-list">
                      {section.articles.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={`help-modal__article-btn${
                              item.id === articleId ? " help-modal__article-btn--active" : ""
                            }`}
                            onClick={() => selectArticle(item.id)}
                            aria-current={item.id === articleId ? "page" : undefined}
                          >
                            {item.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </nav>
            )}
          </aside>

          <div className="help-modal__content">
            <DocArticleView article={article} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
