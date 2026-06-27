import type { BoardViewMode } from "../viewer/viewMode";
import type { TracePreviewStroke } from "./exposure";
import type { EngraveChain } from "./serpentine";
import type { HatchSegment } from "./hatch";

export type CamPreviewStrokeMode = "centerline" | "coverage";

export interface CamPreviewLayers {
  chains: EngraveChain[];
  traceStrokes?: TracePreviewStroke[];
  travel?: HatchSegment[];
  /** @deprecated Stroke width is set in CSS by BoardViewer from spot diameter + zoom. */
  spotDiameterSource?: number;
  strokeMode?: CamPreviewStrokeMode;
  showTravel?: boolean;
}

function bottomViewMirrorTransform(viewBox: [number, number, number, number]): string {
  const [vbX, , vbW] = viewBox;
  return `translate(${vbX + vbW},0) scale(-1,1) translate(${-vbX},0)`;
}

function isClosedRing(points: [number, number][]): boolean {
  if (points.length < 3) {
    return false;
  }
  const [fx, fy] = points[0];
  const [lx, ly] = points[points.length - 1];
  return Math.hypot(fx - lx, fy - ly) < 1e-6;
}

function renderPolyline(chain: EngraveChain, className: string): string {
  const points = chain.points.map(([x, y]) => `${x},${y}`).join(" ");
  return `<polyline class="${className} cam-stroke-open" points="${points}" fill="none" />`;
}

function renderClosedRing(chain: EngraveChain, className: string): string {
  const ring = isClosedRing(chain.points) ? chain.points.slice(0, -1) : chain.points;
  if (ring.length < 3) {
    return "";
  }
  const d =
    ring.map(([x, y], index) => `${index === 0 ? "M" : "L"} ${x} ${y}`).join(" ") + " Z";
  return `<path class="${className} cam-stroke-closed" d="${d}" fill="none" />`;
}

function renderFillChain(chain: EngraveChain, className: string): string {
  return isClosedRing(chain.points)
    ? renderClosedRing(chain, className)
    : renderPolyline(chain, className);
}

function renderLine(segment: HatchSegment, className: string): string {
  return `<line class="${className} cam-stroke-open" x1="${segment.x1}" y1="${segment.y1}" x2="${segment.x2}" y2="${segment.y2}" fill="none" />`;
}

function renderTraceChain(chain: EngraveChain): string {
  if (chain.points.length < 2) {
    return "";
  }

  const d = chain.points.map(([x, y], index) => `${index === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
  return `<path class="cam-trace-fill cam-stroke-open" d="${d}" fill="none" />`;
}

/** Inner CAM toolpath group (engrave + optional travel). */
export function buildCamLayerContent(layers: CamPreviewLayers): string {
  const travelLines =
    layers.showTravel === true
      ? (layers.travel ?? []).map((segment) => renderLine(segment, "cam-travel")).join("\n")
      : "";

  const traceChains = layers.chains.filter((chain) => chain.kind === "trace");
  const fillChains = layers.chains.filter((chain) => chain.kind !== "trace");

  const padLines = fillChains.map((chain) => renderFillChain(chain, "cam-engrave")).join("\n");

  const traceLines = traceChains.map((chain) => renderTraceChain(chain)).join("\n");

  return `<g class="cam-layer" data-layer="cam-toolpath" pointer-events="none">${travelLines}${padLines}${traceLines}</g>`;
}

/** Standalone SVG for the CAM overlay — stacked above Gerber preview in the viewer. */
export function buildCamOverlaySvg(
  viewBox: [number, number, number, number],
  widthPx: number,
  heightPx: number,
  viewMode: BoardViewMode,
  layers: CamPreviewLayers,
): string {
  const content = buildCamLayerContent(layers);
  const body =
    viewMode === "bottom"
      ? `<g transform="${bottomViewMirrorTransform(viewBox)}">${content}</g>`
      : content;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(" ")}" width="${widthPx}" height="${heightPx}" class="cam-overlay-svg" pointer-events="none">${body}</svg>`;
}

/** @deprecated Use buildCamOverlaySvg as a separate viewer layer. */
export function buildHatchOverlayGroup(layers: CamPreviewLayers): string {
  return buildCamLayerContent(layers);
}

/** @deprecated CAM is no longer injected into the board SVG. */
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
