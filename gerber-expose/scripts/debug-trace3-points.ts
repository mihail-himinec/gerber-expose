import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot } from "@tracespace/core";

import { extractExposureElements } from "../src/lib/cam/exposureElements.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const filePaths = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(filePaths);
const plotResult = plot(readResult);
const top = readResult.layers.find((layer) => layer.type === "copper" && layer.side === "top")!;
const tree = plotResult.plotTreesById[top.id];
const elements = extractExposureElements(tree, 0.002);

const t3 = elements.find((_, i) => i === 3);
if (t3?.kind === "trace") {
  console.log("trace 3 centerline:");
  t3.centerline.forEach((p, i) => console.log(i, p));
}
