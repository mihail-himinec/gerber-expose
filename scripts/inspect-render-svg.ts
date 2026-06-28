import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const files = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const renderResult = renderLayers(plotResult);

for (const layer of readResult.layers.filter((item) => item.type === "silkscreen")) {
  const render = renderResult.rendersById[layer.id] as Element;
  const children = (render.children ?? []).filter(
    (child): child is Element => typeof child !== "string" && child.type === "element",
  );

  let multiSubpath = 0;
  let strokePaths = 0;
  let fillPaths = 0;

  for (const child of children) {
    const d = String(child.properties?.d ?? "");
    const mCount = (d.match(/M/g) ?? []).length;
    if (mCount > 1) {
      multiSubpath += 1;
    }
    const strokeWidth = Number(child.properties?.strokeWidth ?? 0);
    const fill = String(child.properties?.fill ?? "currentColor");
    if (strokeWidth > 0 && (fill === "none" || fill === "transparent")) {
      strokePaths += 1;
    } else if (child.tagName === "path") {
      fillPaths += 1;
    }
  }

  console.log(layer.filename, {
    paths: children.length,
    multiSubpathPaths: multiSubpath,
    strokePaths,
    fillPaths,
  });
}
