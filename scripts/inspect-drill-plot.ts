import fs from "node:fs";
import path from "node:path";
import { read, plot } from "@tracespace/core";

const sampleId = process.argv[2] ?? "clockblock";
const dir = path.join(process.cwd(), "samples", sampleId);
const gerberExt = /\.(gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gdl|drl|pho|gbr)$/i;
const files = fs
  .readdirSync(dir)
  .filter((name) => gerberExt.test(name))
  .map((name) => path.join(dir, name));

const readResult = await read(files);
const plotResult = plot(readResult);

for (const layer of readResult.layers.filter((l) => l.type === "drill")) {
  const tree = plotResult.plotTreesById[layer.id];
  const types = new Map<string, number>();
  for (const child of tree?.children ?? []) {
    types.set(child.type, (types.get(child.type) ?? 0) + 1);
  }
  console.log(layer.filename, Object.fromEntries(types));
  const shape = tree?.children?.[0];
  if (shape && shape.type === "imageShape") {
    console.log("  sample:", JSON.stringify(shape).slice(0, 500));
  }
}
