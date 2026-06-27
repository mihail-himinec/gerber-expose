import type { EngraveChain } from "./serpentine";
import type { HatchSegment } from "./hatch";

export interface HatchPreviewLayers {
  chains: EngraveChain[];
  travel?: HatchSegment[];
}

function renderPolyline(
  chain: EngraveChain,
  className: string,
  stroke: string,
  opacity: number,
): string {
  const points = chain.points.map(([x, y]) => `${x},${y}`).join(" ");
  return `<polyline class="${className}" points="${points}" stroke="${stroke}" stroke-width="1.25" stroke-opacity="${opacity}" fill="none" stroke-linecap="butt" stroke-linejoin="miter" vector-effect="non-scaling-stroke" />`;
}

function renderLine(
  segment: HatchSegment,
  className: string,
  stroke: string,
  dash?: string,
): string {
  const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";
  return `<line class="${className}" x1="${segment.x1}" y1="${segment.y1}" x2="${segment.x2}" y2="${segment.y2}" stroke="${stroke}" stroke-width="1" vector-effect="non-scaling-stroke" fill="none" stroke-linecap="butt"${dashAttr} />`;
}

export function buildHatchOverlayGroup(layers: HatchPreviewLayers): string {
  const travelLines = (layers.travel ?? [])
    .map((segment) => renderLine(segment, "hatch-travel", "#8899aa", "4 3"))
    .join("\n");

  const engraveLines = layers.chains
    .map((chain) => renderPolyline(chain, "hatch-engrave", "#ff4466", 0.92))
    .join("\n");

  return `<g class="hatch-overlay" pointer-events="none">${travelLines}${engraveLines}</g>`;
}

export function injectHatchIntoBoardSvg(boardSvg: string, hatchGroup: string): string {
  if (!boardSvg || !hatchGroup) {
    return boardSvg;
  }

  const closingTag = "</svg>";
  const index = boardSvg.lastIndexOf(closingTag);
  if (index === -1) {
    return boardSvg;
  }

  return `${boardSvg.slice(0, index)}${hatchGroup}${boardSvg.slice(index)}`;
}
