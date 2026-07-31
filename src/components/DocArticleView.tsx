import type { DocArticleBody, DocBlock, DocUiItem } from "../docs";
import { DocUiIconGlyph } from "./DocUiIcons";

function helpAssetUrl(src: string): string {
  const base = import.meta.env.BASE_URL || "/";
  return `${base}${src.replace(/^\//, "")}`;
}

function DocUiItemView({ item }: { item: DocUiItem }) {
  switch (item.kind) {
    case "icon":
      return (
        <div className="help-doc__ui-item">
          <span className="help-doc__ui-icon" aria-hidden>
            <DocUiIconGlyph icon={item.icon} />
          </span>
          <span className="help-doc__ui-label">{item.label}</span>
        </div>
      );
    case "tab":
      return (
        <div className="help-doc__ui-item">
          <span
            className={`help-doc__ui-tab${item.active ? " help-doc__ui-tab--active" : ""}`}
          >
            {item.label}
          </span>
        </div>
      );
    case "button":
      return (
        <div className="help-doc__ui-item">
          <span
            className={`help-doc__ui-btn${item.primary ? " help-doc__ui-btn--primary" : ""}`}
          >
            {item.label}
          </span>
        </div>
      );
    case "input":
      return (
        <div className="help-doc__ui-item help-doc__ui-item--grow">
          <span className="help-doc__ui-input">{item.label}</span>
        </div>
      );
    case "menu":
      return (
        <div className="help-doc__ui-item">
          <span className="help-doc__ui-menu">
            <span className="help-doc__ui-menu__main">{item.label}</span>
            <span className="help-doc__ui-menu__chevron" aria-hidden>
              <DocUiIconGlyph icon="chevron" />
            </span>
          </span>
        </div>
      );
    case "chip":
      return (
        <div className="help-doc__ui-item">
          <span
            className={`help-doc__ui-chip${item.active ? " help-doc__ui-chip--active" : ""}`}
          >
            {item.label}
          </span>
        </div>
      );
    case "segment":
      return (
        <div className="help-doc__ui-segment" role="group">
          {item.options.map((option) => (
            <span
              key={option.label}
              className={`help-doc__ui-segment__btn${
                option.active ? " help-doc__ui-segment__btn--active" : ""
              }`}
            >
              {option.label}
            </span>
          ))}
        </div>
      );
    default:
      return null;
  }
}

function DocBlockView({ block }: { block: DocBlock }) {
  switch (block.type) {
    case "h3":
      return <h3 className="help-doc__h3">{block.text}</h3>;
    case "p":
      return <p className="help-doc__p">{block.text}</p>;
    case "ul":
      return (
        <ul className="help-doc__list">
          {block.items.map((item, index) => (
            <li key={`${index}-${item.slice(0, 24)}`}>{item}</li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol className="help-doc__list help-doc__list--ol">
          {block.items.map((item, index) => (
            <li key={`${index}-${item.slice(0, 24)}`}>{item}</li>
          ))}
        </ol>
      );
    case "code":
      return (
        <pre className="help-doc__code">
          <code>{block.text}</code>
        </pre>
      );
    case "callout":
      return (
        <aside className={`help-doc__callout help-doc__callout--${block.tone}`} role="note">
          {block.text}
        </aside>
      );
    case "ui":
      return (
        <figure className="help-doc__ui">
          <div className="help-doc__ui-row" role="group">
            {block.items.map((item, index) => (
              <DocUiItemView key={`${item.kind}-${index}`} item={item} />
            ))}
          </div>
          {block.caption ? (
            <figcaption className="help-doc__ui-caption">{block.caption}</figcaption>
          ) : null}
        </figure>
      );
    case "figures":
      return (
        <div className="help-doc__figures">
          {block.items.map((item) => (
            <figure key={item.src} className="help-doc__figure">
              <img src={helpAssetUrl(item.src)} alt={item.alt} loading="lazy" />
              <figcaption>{item.caption}</figcaption>
            </figure>
          ))}
        </div>
      );
    default:
      return null;
  }
}

export function DocArticleView({ article }: { article: DocArticleBody }) {
  return (
    <article className="help-doc">
      <header className="help-doc__header">
        <h2 className="help-doc__title">{article.title}</h2>
        <p className="help-doc__summary">{article.summary}</p>
      </header>
      <div className="help-doc__body">
        {article.blocks.map((block, index) => (
          <DocBlockView key={`${block.type}-${index}`} block={block} />
        ))}
      </div>
    </article>
  );
}
