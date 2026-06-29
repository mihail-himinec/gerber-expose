import fs from "fs";
import path from "path";
import { plot, read, renderBoard, renderFragments, renderLayers, stringifySvg } from "@tracespace/core";

const sampleId = "Gerber_ColorMusic-PCB_ColorMusic-PCB_2026-06-29";
const dir = path.join(process.cwd(), "samples", sampleId);
const files = fs.readdirSync(dir).filter((n) => /\.(gtl|gbl|gto|gbo|gts|gbs|gko|gdl|drl)$/i.test(n)).map((n) => path.join(dir, n));
const readResult = await read(files);
const plotResult = plot(readResult);
const renderLayersResult = renderLayers(plotResult);
const boardResult = renderBoard(renderLayersResult);
const bottom = stringifySvg(boardResult.bottom);

fs.writeFileSync("colormusic-bottom-composite.svg", bottom);
fs.writeFileSync("colormusic-bottom-head.txt", bottom.slice(0, 4000));

// count paths with fill=none
const fillNone = (bottom.match(/fill="none"/gi) ?? []).length;
const fillCurrent = (bottom.match(/fill="currentColor"/gi) ?? []).length;
const strokeNone = (bottom.match(/stroke="none"/gi) ?? []).length;
const gColor = (bottom.match(/<g[^>]*color="/gi) ?? []).length;

console.log({ len: bottom.length, fillNone, fillCurrent, strokeNone, gColor, strokeWidth0: bottom.includes('stroke-width="0"') });
