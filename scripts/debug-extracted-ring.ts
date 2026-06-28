import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { read, plot, renderLayers } from "@tracespace/core";
import type { Element } from "hast";

import { extractFillRegionsFromRender } from "../src/lib/cam/extractRenderGeometry.ts";
import { boundingBox } from "../src/lib/cam/extractGeometry.ts";
import { buildExposureCamParams, pitchFromSpot } from "../src/lib/cam/exposurePitch.ts";
import { generateHatch } from "../src/lib/cam/hatch.ts";
import { mmToSourceUnits } from "../src/lib/gerber/sourceUnits.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../samples");
const files = fs.readdirSync(samplesDir).map((name) => path.join(samplesDir, name));

const readResult = await read(files);
const plotResult = plot(readResult);
const renderResult = renderLayers(plotResult);
const gto = readResult.layers.find((l) => l.filename.includes("TopSilk"))!;
const render = renderResult.rendersById[gto.id] as Element;
const pitch = mmToSourceUnits(pitchFromSpot(0.1, 0.45), "in");
const params = buildExposureCamParams(pitch, mmToSourceUnits(0.1, "in"));

function walk(node: Element, visit: (el: Element) => void): void {
  if (node.tagName === "svg") {
    for (const child of node.children ?? []) {
      if (typeof child !== "string") walk(child, visit);
    }
    return;
  }
  visit(node);
  for (const child of node.children ?? []) {
    if (typeof child !== "string") walk(child, visit);
  }
}

walk(render, (el) => {
  if (el.tagName !== "path") return;
  const d = String(el.properties?.d ?? "");
  if (!d.includes("A")) return;

  const miniRender: Element = {
    type: "element",
    tagName: "svg",
    properties: {},
    children: [el],
  };
  const regions = extractFillRegionsFromRender(miniRender);

  for (let i = 0; i < Math.min(2, regions.length); i += 1) {
    const region = regions[i];
    const bb = boundingBox(region.contours);
    console.log("region", i, {
      evenOdd: region.evenOdd,
      bb,
      nContours: region.contours.length,
      c0pts: region.contours[0]?.length,
      c1pts: region.contours[1]?.length,
    });

    const segs = generateHatch(region.contours, bb, {
      linePitch: params.rowStep,
      margin: 0,
      evenOddCompound: region.evenOdd,
    });
    console.log("  segs", segs.length);

    if (segs.length === 0 && region.evenOdd) {
      // try each contour alone
      for (let j = 0; j < region.contours.length; j += 1) {
        const alone = generateHatch([region.contours[j]], boundingBox([region.contours[j]]), {
          linePitch: params.rowStep,
          margin: 0,
        });
        console.log("    contour alone", j, alone.length);
      }
    }
  }
});
