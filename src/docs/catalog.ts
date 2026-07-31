import type { DocArticleId, DocCatalogSection, DocSectionId } from "./types";

export const DOC_CATALOG: DocCatalogSection[] = [
  { id: "start", articleIds: ["getting-started"] },
  { id: "workspace", articleIds: ["workspace-modes", "layers-viewer"] },
  { id: "cam", articleIds: ["cam-laser", "cam-mill"] },
  {
    id: "machine",
    articleIds: [
      "machine-connect",
      "machine-console",
      "grbl-defaults",
      "fluidnc",
      "machine-run",
    ],
  },
  { id: "platform", articleIds: ["web-vs-desktop"] },
  { id: "support", articleIds: ["troubleshooting"] },
];

export const DEFAULT_DOC_ARTICLE_ID: DocArticleId = "getting-started";

export const DOC_SECTION_IDS: DocSectionId[] = DOC_CATALOG.map((section) => section.id);
