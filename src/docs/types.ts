export type DocArticleId =
  | "getting-started"
  | "workspace-modes"
  | "layers-viewer"
  | "cam-laser"
  | "cam-mill"
  | "machine-connect"
  | "machine-console"
  | "machine-run"
  | "fluidnc"
  | "grbl-defaults"
  | "web-vs-desktop"
  | "troubleshooting";

export type DocSectionId =
  | "start"
  | "workspace"
  | "cam"
  | "machine"
  | "platform"
  | "support";

/** Icons reused from the real toolbar / Path footer chrome. */
export type DocUiIcon =
  | "help"
  | "settings"
  | "code"
  | "play"
  | "stop"
  | "path"
  | "terminal"
  | "send"
  | "download"
  | "connect"
  | "unlock"
  | "reset"
  | "layers"
  | "chevron";

export type DocUiItem =
  | { kind: "icon"; icon: DocUiIcon; label: string }
  | { kind: "tab"; label: string; active?: boolean }
  | { kind: "button"; label: string; primary?: boolean }
  | { kind: "input"; label: string }
  | { kind: "menu"; label: string }
  | { kind: "chip"; label: string; active?: boolean }
  | {
      kind: "segment";
      options: Array<{ label: string; active?: boolean }>;
    };

export type DocBlock =
  | { type: "p"; text: string }
  | { type: "h3"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "code"; text: string }
  | { type: "callout"; tone: "tip" | "warn" | "note"; text: string }
  | { type: "ui"; items: DocUiItem[]; caption?: string }
  | {
      type: "figures";
      items: Array<{ src: string; alt: string; caption: string }>;
    };

export interface DocArticleBody {
  id: DocArticleId;
  title: string;
  summary: string;
  keywords?: string[];
  blocks: DocBlock[];
}

export interface DocCatalogSection {
  id: DocSectionId;
  articleIds: DocArticleId[];
}

export interface DocSectionView {
  id: DocSectionId;
  title: string;
  articles: DocArticleBody[];
}
