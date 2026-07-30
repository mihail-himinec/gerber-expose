import type { EngraveChain } from "../cam/serpentine";
import { loopPassProgress } from "./jobDisplayMap";

import {
  buildEngraveChainRanges,
  forEachEngraveRange,
  nearestDistanceOnPath,
  pointAtDistance,
  type EngravePathIndex,
} from "./camEngravePath";
import type { BoardViewMode } from "./viewMode";

const MIN_STROKE_PX = 1.25;
const MIN_OVERLAY_STROKE_PX = 2.25;
export const CAM_BURN_RGBA = "rgba(255, 68, 102, 0.38)";
/** Drilled hole preview: a dark bore fill ringed with the machine accent. */
const CAM_DRILL_FILL_RGBA = "rgba(18, 22, 30, 0.55)";
const CAM_DRILL_RING_RGBA = "rgba(110, 210, 255, 1)";
/** Swept-tool band for helical circle-milling toolpaths. */
const CAM_MILL_PATH_RGBA = "rgba(86, 210, 255, 0.32)";
/** Tool-center axis (not a second outline) — kept thin/dashed so the halo reads as the cutter. */
const CAM_MILL_CENTER_RGBA = "rgba(210, 240, 255, 0.9)";

/** Per Z-pass colors so stacked outline pecks stay distinguishable. */
const MILL_PASS_PALETTE: { band: string; center: string }[] = [
  { band: "rgba(86, 210, 255, 0.34)", center: "rgba(200, 240, 255, 0.95)" },
  { band: "rgba(255, 170, 60, 0.36)", center: "rgba(255, 210, 120, 0.95)" },
  { band: "rgba(110, 230, 150, 0.34)", center: "rgba(180, 255, 200, 0.95)" },
  { band: "rgba(255, 120, 190, 0.34)", center: "rgba(255, 190, 220, 0.95)" },
  { band: "rgba(170, 140, 255, 0.34)", center: "rgba(210, 195, 255, 0.95)" },
  { band: "rgba(255, 110, 100, 0.34)", center: "rgba(255, 180, 170, 0.95)" },
];

function millPassStyle(passIndex: number): { band: string; center: string } {
  return MILL_PASS_PALETTE[((passIndex % MILL_PASS_PALETTE.length) + MILL_PASS_PALETTE.length) % MILL_PASS_PALETTE.length];
}
const WORK_AREA_FILL_RGBA = "rgba(150, 165, 180, 0.10)";
const WORK_AREA_RGBA = "rgba(190, 205, 220, 0.78)";
const WORK_AREA_SLOT_RGBA = "rgba(40, 50, 65, 0.28)";
const WORK_AREA_SLOT_LIP_RGBA = "rgba(120, 135, 155, 0.18)";
const WORK_ZERO_RGBA = "rgba(100, 205, 255, 0.9)";

export interface CamCanvasDrawOptions {
  chains: EngraveChain[];
  viewBox: [number, number, number, number];
  boardWidthPx: number;
  boardHeightPx: number;
  spotDiameterSource: number;
  /** Mill tool diameter (source units) — width of a `path` (circle-milling) sweep. */
  toolDiameterSource?: number;
  viewMode: BoardViewMode;
  flipHorizontal: boolean;
  pan: { x: number; y: number };
  totalScale: number;
  /**
   * CSS scale applied to the board content wrapper. Overlay canvases live inside
   * that transform, so screen-stable strokes must be drawn as `px / cssScale`.
   */
  cssScale?: number;
  /** Render closed chains as drilled bores (filled discs) instead of burn lines. */
  drillMode?: boolean;
  /** Override head position in source/display coords (G-code timed sim). */
  headOverride?: [number, number] | null;
  /**
   * Multi Z-pass sim: cumulative G1 XY cut (mm) vs one display-loop length.
   * When set, completed laps stay on canvas in distinct colors.
   */
  simCutDistMm?: number;
  simLoopLengthMm?: number;
  simTotalCutMm?: number;
}

interface SimBurnState {
  accCanvas: HTMLCanvasElement;
  lastTraveled: number;
  segmentHint: number;
  fingerprint: string;
  pathIndex: EngravePathIndex;
}

const simBurnState = new WeakMap<HTMLCanvasElement, SimBurnState>();

function isClosedRing(points: [number, number][]): boolean {
  if (points.length < 3) {
    return false;
  }
  const [fx, fy] = points[0];
  const [lx, ly] = points[points.length - 1];
  return Math.hypot(fx - lx, fy - ly) < 1e-6;
}

function mirrorBottomX(x: number, viewBox: [number, number, number, number]): number {
  const [vbX, , vbW] = viewBox;
  return vbX + vbW - (x - vbX);
}

function sourceToBoardPx(
  x: number,
  y: number,
  viewBox: [number, number, number, number],
  boardWidthPx: number,
  boardHeightPx: number,
  viewMode: BoardViewMode,
  flipHorizontal: boolean,
): [number, number] {
  const sourceX = viewMode === "bottom" ? mirrorBottomX(x, viewBox) : x;
  let boardPxX = ((sourceX - viewBox[0]) / viewBox[2]) * boardWidthPx;
  const boardPxY = ((y - viewBox[1]) / viewBox[3]) * boardHeightPx;

  if (flipHorizontal) {
    boardPxX = boardWidthPx - boardPxX;
  }

  return [boardPxX, boardPxY];
}

function sourceToScreen(
  x: number,
  y: number,
  viewBox: [number, number, number, number],
  boardWidthPx: number,
  boardHeightPx: number,
  viewMode: BoardViewMode,
  flipHorizontal: boolean,
  pan: { x: number; y: number },
  totalScale: number,
): [number, number] {
  const [boardPxX, boardPxY] = sourceToBoardPx(
    x,
    y,
    viewBox,
    boardWidthPx,
    boardHeightPx,
    viewMode,
    flipHorizontal,
  );
  return [pan.x + totalScale * boardPxX, pan.y + totalScale * boardPxY];
}

/** Safari / WKWebView (Tauri) reject canvases beyond this on a side — draw calls then no-op. */
const MAX_CANVAS_SIDE_PX = 16384;

function prepareDisplayCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): CanvasRenderingContext2D | null {
  if (cssWidth <= 0 || cssHeight <= 0) {
    return null;
  }

  // Prefer retina, but back off so (css × dpr) stays within the WebKit canvas cap.
  // CAM overlays are board-sized + pad and commonly exceed 8192×2 on large PCBs.
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssEdge = Math.max(cssWidth, cssHeight);
  if (cssEdge * dpr > MAX_CANVAS_SIDE_PX) {
    dpr = MAX_CANVAS_SIDE_PX / cssEdge;
  }

  let pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
  let pixelHeight = Math.max(1, Math.round(cssHeight * dpr));

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    // WebKit may clamp/zero a too-large buffer — shrink until allocation sticks.
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      const fitted = Math.max(
        1,
        Math.min(canvas.width || MAX_CANVAS_SIDE_PX, canvas.height || MAX_CANVAS_SIDE_PX, MAX_CANVAS_SIDE_PX),
      );
      const scale = fitted / cssEdge;
      dpr = scale;
      pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
      pixelHeight = Math.max(1, Math.round(cssHeight * dpr));
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
  }

  if (canvas.width < 1 || canvas.height < 1) {
    return null;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  return ctx;
}

function spotBoardPx(options: CamCanvasDrawOptions): number {
  const viewBoxWidth = options.viewBox[2];
  return viewBoxWidth > 0 ? (options.spotDiameterSource / viewBoxWidth) * options.boardWidthPx : 0;
}

function screenStablePx(desiredPx: number, cssScale: number | undefined): number {
  const scale = cssScale && cssScale > 1e-6 ? cssScale : 1;
  return desiredPx / scale;
}

function spotLineWidthScreen(options: CamCanvasDrawOptions): number {
  return Math.max(spotBoardPx(options) * options.totalScale, MIN_STROKE_PX);
}

function spotLineWidthBoard(options: CamCanvasDrawOptions): number {
  const scale = Math.max(options.totalScale, 0.01);
  return Math.max(spotBoardPx(options), MIN_STROKE_PX / scale);
}

function simFingerprint(options: CamCanvasDrawOptions): string {
  return [
    options.boardWidthPx,
    options.boardHeightPx,
    options.chains.length,
    options.spotDiameterSource,
    options.viewMode,
    options.flipHorizontal ? 1 : 0,
    options.viewBox.join(","),
  ].join("|");
}

function ensureAccCanvas(
  displayCanvas: HTMLCanvasElement,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
): SimBurnState {
  const fingerprint = simFingerprint(options);
  const existing = simBurnState.get(displayCanvas);

  if (
    existing &&
    existing.fingerprint === fingerprint &&
    existing.pathIndex === pathIndex &&
    existing.accCanvas.width === Math.max(1, Math.round(options.boardWidthPx)) &&
    existing.accCanvas.height === Math.max(1, Math.round(options.boardHeightPx))
  ) {
    return existing;
  }

  const accCanvas = existing?.accCanvas ?? document.createElement("canvas");
  accCanvas.width = Math.max(1, Math.round(options.boardWidthPx));
  accCanvas.height = Math.max(1, Math.round(options.boardHeightPx));

  const ctx = accCanvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, accCanvas.width, accCanvas.height);
  }

  const state: SimBurnState = {
    accCanvas,
    lastTraveled: 0,
    segmentHint: 0,
    fingerprint,
    pathIndex,
  };
  simBurnState.set(displayCanvas, state);
  return state;
}

function strokeBoardSegment(
  ctx: CanvasRenderingContext2D,
  from: [number, number],
  to: [number, number],
  options: CamCanvasDrawOptions,
  lineCap: CanvasLineCap,
  lineWidth: number,
): void {
  const [x0, y0] = sourceToBoardPx(
    from[0],
    from[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
  );
  const [x1, y1] = sourceToBoardPx(
    to[0],
    to[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
  );

  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineCap = lineCap;
  ctx.lineJoin = "round";
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = CAM_BURN_RGBA;
  ctx.stroke();
}

function drawBurnRangeBoard(
  ctx: CanvasRenderingContext2D,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  startDistance: number,
  endDistance: number,
  startHint: number,
): number {
  const lineWidth = spotLineWidthBoard(options);
  return forEachEngraveRange(pathIndex, startDistance, endDistance, startHint, (from, to, lineCap) => {
    strokeBoardSegment(ctx, from, to, options, lineCap, lineWidth);
  });
}

function strokeChainScreen(
  ctx: CanvasRenderingContext2D,
  chain: EngraveChain,
  options: CamCanvasDrawOptions,
  lineWidth: number,
): void {
  const { points } = chain;
  if (points.length < 2) {
    return;
  }

  const closed = isClosedRing(points);
  const count = closed ? points.length - 1 : points.length;
  const lineCap = closed ? "butt" : "round";

  // One stroke() per chain — per-segment strokes are far too slow in WKWebView and
  // can leave the overlay half-drawn (looks like “only one track”).
  ctx.beginPath();
  for (let i = 0; i < count; i += 1) {
    const [sx, sy] = sourceToScreen(
      points[i][0],
      points[i][1],
      options.viewBox,
      options.boardWidthPx,
      options.boardHeightPx,
      options.viewMode,
      options.flipHorizontal,
      options.pan,
      options.totalScale,
    );
    if (i === 0) {
      ctx.moveTo(sx, sy);
    } else {
      ctx.lineTo(sx, sy);
    }
  }
  if (closed) {
    ctx.closePath();
  }
  ctx.lineCap = lineCap;
  ctx.lineJoin = "round";
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = CAM_BURN_RGBA;
  ctx.stroke();
}

/** Fill a closed chain as a drilled bore (disc + ring) in screen pixels. */
function fillHoleScreen(
  ctx: CanvasRenderingContext2D,
  chain: EngraveChain,
  options: CamCanvasDrawOptions,
): void {
  const { points } = chain;
  if (points.length < 3) {
    return;
  }

  ctx.beginPath();
  for (let i = 0; i < points.length; i += 1) {
    const [sx, sy] = sourceToScreen(
      points[i][0],
      points[i][1],
      options.viewBox,
      options.boardWidthPx,
      options.boardHeightPx,
      options.viewMode,
      options.flipHorizontal,
      options.pan,
      options.totalScale,
    );
    if (i === 0) {
      ctx.moveTo(sx, sy);
    } else {
      ctx.lineTo(sx, sy);
    }
  }
  ctx.closePath();

  ctx.fillStyle = CAM_DRILL_FILL_RGBA;
  ctx.fill();
  ctx.strokeStyle = CAM_DRILL_RING_RGBA;
  ctx.lineWidth = screenStablePx(MIN_OVERLAY_STROKE_PX, options.cssScale);
  ctx.stroke();
}

/**
 * Stroke a milling tool-center path (kind=path). The wide translucent band is
 * the material swept by the tool (its diameter); a thin line marks the center
 * trajectory the postprocessor actually drives.
 */
function strokeMillPathScreen(
  ctx: CanvasRenderingContext2D,
  chain: EngraveChain,
  options: CamCanvasDrawOptions,
): void {
  const { points } = chain;
  if (points.length < 2) {
    return;
  }

  const trace = () => {
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 1) {
      const [sx, sy] = sourceToScreen(
        points[i][0],
        points[i][1],
        options.viewBox,
        options.boardWidthPx,
        options.boardHeightPx,
        options.viewMode,
        options.flipHorizontal,
        options.pan,
        options.totalScale,
      );
      if (i === 0) {
        ctx.moveTo(sx, sy);
      } else {
        ctx.lineTo(sx, sy);
      }
    }
  };

  const viewBoxWidth = options.viewBox[2];
  const toolSource = options.toolDiameterSource ?? 0;
  const axisPx = screenStablePx(1.35, options.cssScale);
  const dash = screenStablePx(5, options.cssScale);
  const gap = screenStablePx(4, options.cssScale);
  const toolBandPx =
    viewBoxWidth > 0
      ? Math.max(
          (toolSource / viewBoxWidth) * options.boardWidthPx * options.totalScale,
          axisPx * 4,
        )
      : axisPx * 4;

  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // Cutter body (diameter) swept along the path.
  trace();
  ctx.strokeStyle = CAM_MILL_PATH_RGBA;
  ctx.lineWidth = toolBandPx;
  ctx.setLineDash([]);
  ctx.stroke();

  // Tool-center axis the machine actually follows.
  trace();
  ctx.strokeStyle = CAM_MILL_CENTER_RGBA;
  ctx.lineWidth = axisPx;
  ctx.setLineDash([dash, gap]);
  ctx.stroke();
  ctx.setLineDash([]);
}

const HEAD_MARKER_RGBA = "rgba(100, 205, 255, 0.95)";
const HEAD_TOOL_FILL_RGBA = "rgba(86, 210, 255, 0.16)";
const HEAD_TOOL_EDGE_RGBA = "rgba(180, 235, 255, 0.95)";

function toolRadiusScreenPx(
  toolDiameterSource: number | undefined,
  viewBox: [number, number, number, number],
  boardWidthPx: number,
  totalScale: number,
): number {
  const viewBoxWidth = viewBox[2];
  const toolSource = toolDiameterSource ?? 0;
  if (!(toolSource > 0) || !(viewBoxWidth > 0)) {
    return 0;
  }
  return ((toolSource / 2) / viewBoxWidth) * boardWidthPx * totalScale;
}

/** Toolhead glyph: true-scale cutter disc (when known) + crosshair at the center. */
function paintHeadGlyph(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  cssScale?: number,
  toolRadiusPx = 0,
): void {
  const stroke = screenStablePx(1.75, cssScale);
  const arm = screenStablePx(14, cssScale);
  const dot = screenStablePx(2, cssScale);

  if (toolRadiusPx > 0.5) {
    ctx.fillStyle = HEAD_TOOL_FILL_RGBA;
    ctx.strokeStyle = HEAD_TOOL_EDGE_RGBA;
    ctx.lineWidth = stroke;
    ctx.beginPath();
    ctx.arc(sx, sy, toolRadiusPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    const ring = screenStablePx(9, cssScale);
    ctx.strokeStyle = HEAD_MARKER_RGBA;
    ctx.lineWidth = stroke;
    ctx.beginPath();
    ctx.arc(sx, sy, ring, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = HEAD_MARKER_RGBA;
  ctx.lineWidth = stroke;
  ctx.beginPath();
  ctx.moveTo(sx - arm, sy);
  ctx.lineTo(sx + arm, sy);
  ctx.moveTo(sx, sy - arm);
  ctx.lineTo(sx, sy + arm);
  ctx.stroke();

  ctx.fillStyle = HEAD_MARKER_RGBA;
  ctx.beginPath();
  ctx.arc(sx, sy, dot, 0, Math.PI * 2);
  ctx.fill();
}

function drawLaserHead(
  ctx: CanvasRenderingContext2D,
  point: [number, number],
  options: CamCanvasDrawOptions,
  _radius: number,
): void {
  const [sx, sy] = sourceToScreen(
    point[0],
    point[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
    options.pan,
    options.totalScale,
  );

  const millR = options.drillMode
    ? toolRadiusScreenPx(
        options.toolDiameterSource,
        options.viewBox,
        options.boardWidthPx,
        options.totalScale,
      )
    : 0;
  paintHeadGlyph(ctx, sx, sy, options.cssScale, millR);
}

export function resetCamSimulationBurn(displayCanvas: HTMLCanvasElement): void {
  const state = simBurnState.get(displayCanvas);
  if (!state) {
    return;
  }

  const ctx = state.accCanvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, state.accCanvas.width, state.accCanvas.height);
  }
  state.lastTraveled = 0;
  state.segmentHint = 0;
}

function strokeMillSegmentScreen(
  ctx: CanvasRenderingContext2D,
  from: [number, number],
  to: [number, number],
  options: CamCanvasDrawOptions,
  bandPx: number,
  centerPx: number,
  colors: { band: string; center: string } = {
    band: CAM_MILL_PATH_RGBA,
    center: CAM_MILL_CENTER_RGBA,
  },
): void {
  const [sx0, sy0] = sourceToScreen(
    from[0],
    from[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
    options.pan,
    options.totalScale,
  );
  const [sx1, sy1] = sourceToScreen(
    to[0],
    to[1],
    options.viewBox,
    options.boardWidthPx,
    options.boardHeightPx,
    options.viewMode,
    options.flipHorizontal,
    options.pan,
    options.totalScale,
  );

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(sx0, sy0);
  ctx.lineTo(sx1, sy1);
  ctx.strokeStyle = colors.band;
  ctx.lineWidth = bandPx;
  ctx.setLineDash([]);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(sx0, sy0);
  ctx.lineTo(sx1, sy1);
  ctx.strokeStyle = colors.center;
  ctx.lineWidth = centerPx;
  ctx.setLineDash([
    screenStablePx(5, options.cssScale),
    screenStablePx(4, options.cssScale),
  ]);
  ctx.stroke();
  ctx.setLineDash([]);
}

function millBandWidthScreen(options: CamCanvasDrawOptions): { bandPx: number; centerPx: number } {
  const viewBoxWidth = options.viewBox[2];
  const toolSource = options.toolDiameterSource ?? 0;
  const centerPx = screenStablePx(1.35, options.cssScale);
  const bandPx =
    viewBoxWidth > 0
      ? Math.max(
          (toolSource / viewBoxWidth) * options.boardWidthPx * options.totalScale,
          centerPx * 4,
        )
      : centerPx * 4;
  return { bandPx, centerPx };
}

function drawMillRangeScreen(
  ctx: CanvasRenderingContext2D,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  startDistance: number,
  endDistance: number,
  startHint: number,
  colors?: { band: string; center: string },
): number {
  const { bandPx, centerPx } = millBandWidthScreen(options);
  const style = colors ?? { band: CAM_MILL_PATH_RGBA, center: CAM_MILL_CENTER_RGBA };
  return forEachEngraveRange(pathIndex, startDistance, endDistance, startHint, (from, to) => {
    strokeMillSegmentScreen(ctx, from, to, options, bandPx, centerPx, style);
  });
}

function isHoleJobChains(chains: EngraveChain[]): boolean {
  const drawable = chains.filter((chain) => chain.points.length >= 2);
  if (drawable.length === 0) {
    return false;
  }
  if (drawable.some((chain) => chain.kind === "bore")) {
    return true;
  }
  // Several separate closed paths → drill holes, not a board outline.
  return drawable.length > 3;
}

/**
 * Drill sim: advance hole-by-hole. Circle-milled holes may stack colored
 * perimeter passes; plunge bores appear when that hole is reached.
 * Within the active hole, current-pass paint follows the toolhead.
 */
function drawHoleJobSimulation(
  ctx: CanvasRenderingContext2D,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  traveled: number,
): void {
  const ranges = buildEngraveChainRanges(options.chains);
  if (ranges.length === 0 || !(pathIndex.totalLength > 0)) {
    return;
  }

  const clampedTravel = Math.max(0, Math.min(traveled, pathIndex.totalLength));
  const totalCut = options.simTotalCutMm ?? 0;
  const cutDist = options.simCutDistMm ?? 0;
  const pathLenMm = options.simLoopLengthMm ?? 0;
  const head = options.headOverride ?? null;

  const pathRanges = ranges.filter((range) => range.kind !== "bore");
  const pathLenTotal = pathRanges.reduce((sum, range) => sum + range.length, 0);
  const useCut = totalCut > 1e-6 && pathLenTotal > 1e-9;
  const mmPerUnit =
    pathLenMm > 1e-6 && pathIndex.totalLength > 1e-9
      ? pathLenMm / pathIndex.totalLength
      : 1;

  let pathCutCursor = 0;

  for (const range of ranges) {
    if (range.kind === "bore") {
      if (clampedTravel > range.start + 1e-9) {
        fillHoleScreen(ctx, range.chain, options);
      }
      continue;
    }

    const frac = range.length / pathLenTotal;
    const holeCutBudget = useCut ? totalCut * frac : 0;
    const holeLoopMm = range.length * mmPerUnit;

    let localCut = 0;
    let active = false;
    let done = false;

    if (useCut && holeCutBudget > 1e-9) {
      if (cutDist >= pathCutCursor + holeCutBudget - 1e-9) {
        done = true;
        localCut = holeCutBudget;
      } else if (cutDist > pathCutCursor + 1e-9) {
        active = true;
        localCut = cutDist - pathCutCursor;
      }
      pathCutCursor += holeCutBudget;
    } else {
      if (clampedTravel >= range.end - 1e-9) {
        done = true;
      } else if (clampedTravel > range.start + 1e-9) {
        active = true;
      }
    }

    if (!done && !active) {
      continue;
    }

    const multiPass = useCut && holeLoopMm > 1e-6 && holeCutBudget > holeLoopMm * 1.02;
    if (multiPass) {
      const pass = loopPassProgress(localCut, holeCutBudget, holeLoopMm, range.length);
      for (let i = 0; i < pass.completedPasses; i += 1) {
        drawMillRangeScreen(
          ctx,
          options,
          pathIndex,
          range.start,
          range.end,
          0,
          millPassStyle(i),
        );
      }
      let localTravel = pass.traveledInPass;
      if (head && active) {
        const along = nearestDistanceOnPath(pathIndex, head, range.start, range.end);
        const pt = pointAtDistance(pathIndex, along);
        if (pt && Math.hypot(head[0] - pt[0], head[1] - pt[1]) <= holeLoopMm * 0.08) {
          // Exact lock to the tool — cutDist alone runs slightly ahead on helical moves.
          localTravel = along - range.start;
        }
      }
      if (localTravel > 1e-9) {
        drawMillRangeScreen(
          ctx,
          options,
          pathIndex,
          range.start,
          range.start + Math.min(range.length, localTravel),
          0,
          millPassStyle(pass.completedPasses),
        );
      }
      continue;
    }

    let localTravel = done
      ? range.length
      : useCut && holeCutBudget > 1e-9
        ? Math.max(0, Math.min(1, localCut / holeCutBudget)) * range.length
        : Math.max(0, Math.min(range.length, clampedTravel - range.start));

    if (head && active) {
      const along = nearestDistanceOnPath(pathIndex, head, range.start, range.end);
      const pt = pointAtDistance(pathIndex, along);
      if (pt && Math.hypot(head[0] - pt[0], head[1] - pt[1]) <= holeLoopMm * 0.08) {
        localTravel = along - range.start;
      }
    }

    if (localTravel > 1e-9) {
      drawMillRangeScreen(
        ctx,
        options,
        pathIndex,
        range.start,
        range.start + Math.min(range.length, localTravel),
        0,
      );
    }
  }
}

/** Incremental simulation frame — appends burn in board space, composites with pan/zoom. */
export function drawCamSimulationFrame(
  displayCanvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
  pathIndex: EngravePathIndex,
  traveled: number,
  showLaserHead: boolean,
): void {
  if (pathIndex.segments.length === 0) {
    return;
  }

  const clampedTravel = Math.max(0, Math.min(traveled, pathIndex.totalLength));

  // Mill / drill overlay lives in screen space so outward outline cuts (outside the
  // board viewBox) are not clipped by the board-sized canvas.
  if (options.drillMode) {
    const ctx = prepareDisplayCanvas(displayCanvas, cssWidth, cssHeight);
    if (!ctx) {
      return;
    }

    const cutDist = options.simCutDistMm;
    const loopMm = options.simLoopLengthMm;
    const totalCut = options.simTotalCutMm;
    const holeJob = isHoleJobChains(options.chains);
    const outlineMultiPass =
      !holeJob &&
      cutDist != null &&
      loopMm != null &&
      totalCut != null &&
      loopMm > 1e-6 &&
      totalCut > loopMm * 1.02;

    if (holeJob) {
      drawHoleJobSimulation(ctx, options, pathIndex, clampedTravel);
    } else if (outlineMultiPass) {
      const pass = loopPassProgress(cutDist, totalCut, loopMm, pathIndex.totalLength);
      for (let i = 0; i < pass.completedPasses; i += 1) {
        drawMillRangeScreen(
          ctx,
          options,
          pathIndex,
          0,
          pathIndex.totalLength,
          0,
          millPassStyle(i),
        );
      }
      if (pass.traveledInPass > 1e-9) {
        drawMillRangeScreen(
          ctx,
          options,
          pathIndex,
          0,
          pass.traveledInPass,
          0,
          millPassStyle(pass.completedPasses),
        );
      }
    } else {
      for (const chain of options.chains) {
        if (chain.kind === "path") {
          continue;
        }
        fillHoleScreen(ctx, chain, options);
      }
      drawMillRangeScreen(ctx, options, pathIndex, 0, clampedTravel, 0);
    }

    if (showLaserHead) {
      const head = options.headOverride ?? pointAtDistance(pathIndex, clampedTravel);
      if (head) {
        drawLaserHead(ctx, head, options, spotLineWidthScreen(options));
      }
    }
    return;
  }

  const state = ensureAccCanvas(displayCanvas, options, pathIndex);
  const accCtx = state.accCanvas.getContext("2d");
  if (!accCtx) {
    return;
  }

  if (clampedTravel < state.lastTraveled - 1e-6) {
    accCtx.clearRect(0, 0, state.accCanvas.width, state.accCanvas.height);
    state.segmentHint = drawBurnRangeBoard(accCtx, options, pathIndex, 0, clampedTravel, 0);
    state.lastTraveled = clampedTravel;
  } else if (clampedTravel > state.lastTraveled + 1e-6) {
    state.segmentHint = drawBurnRangeBoard(
      accCtx,
      options,
      pathIndex,
      state.lastTraveled,
      clampedTravel,
      state.segmentHint,
    );
    state.lastTraveled = clampedTravel;
  }

  const ctx = prepareDisplayCanvas(displayCanvas, cssWidth, cssHeight);
  if (!ctx) {
    return;
  }

  ctx.save();
  ctx.translate(options.pan.x, options.pan.y);
  ctx.scale(options.totalScale, options.totalScale);
  ctx.drawImage(state.accCanvas, 0, 0, options.boardWidthPx, options.boardHeightPx);
  ctx.restore();

  if (showLaserHead) {
    const head =
      options.headOverride ??
      pointAtDistance(pathIndex, clampedTravel);
    if (head) {
      drawLaserHead(ctx, head, options, spotLineWidthScreen(options));
    }
  }
}

export interface HeadMarkerOptions {
  viewBox: [number, number, number, number];
  boardWidthPx: number;
  boardHeightPx: number;
  viewMode: BoardViewMode;
  flipHorizontal: boolean;
  pan: { x: number; y: number };
  totalScale: number;
  /** CSS scale of the board content wrapper (for screen-stable strokes). */
  cssScale?: number;
  /** Mill tool diameter in display (source) units — true-scale cutter on the head marker. */
  toolDiameterSource?: number;
}

export interface MachineOverlayParams {
  /** Bed bounds rect in display (source) coords: [minX, minY, maxX, maxY]. */
  workArea?: [number, number, number, number] | null;
  /** Work origin (zero) in display coords. */
  workZero?: [number, number] | null;
  /** Toolhead position in display coords. */
  head?: [number, number] | null;
}

/**
 * Machine overlay: bed (fill/slots/outline) and/or work-zero + toolhead.
 * Bed is painted on a stage layer *under* the board; markers stay on top.
 */
export function drawMachineOverlay(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: HeadMarkerOptions,
  params: MachineOverlayParams,
  layers: "bed" | "markers" | "all" = "all",
): void {
  const ctx = prepareDisplayCanvas(canvas, cssWidth, cssHeight);
  if (!ctx) {
    return;
  }

  const drawBed = layers === "bed" || layers === "all";
  const drawMarkers = layers === "markers" || layers === "all";

  const toScreen = (x: number, y: number): [number, number] =>
    sourceToScreen(
      x,
      y,
      options.viewBox,
      options.boardWidthPx,
      options.boardHeightPx,
      options.viewMode,
      options.flipHorizontal,
      options.pan,
      options.totalScale,
    );

  if (drawBed && params.workArea) {
    const [minX, minY, maxX, maxY] = params.workArea;
    const [x0, y0] = toScreen(minX, minY);
    const [x1, y1] = toScreen(maxX, maxY);
    const left = Math.min(x0, x1);
    const top = Math.min(y0, y1);
    const width = Math.abs(x1 - x0);
    const height = Math.abs(y1 - y0);
    const strokePx = screenStablePx(2.25, options.cssScale);
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, width, height);
    ctx.clip();

    ctx.fillStyle = WORK_AREA_FILL_RGBA;
    ctx.fillRect(left, top, width, height);

    // Schematic mill T-slots along the long axis of the bed.
    const alongX = width >= height;
    const span = alongX ? height : width;
    const slotCount = Math.max(4, Math.min(8, Math.round(span / screenStablePx(28, options.cssScale))));
    const pitch = span / (slotCount + 1);
    const slotW = Math.max(screenStablePx(2.5, options.cssScale), pitch * 0.12);
    const lipW = slotW * 2.4;
    for (let i = 1; i <= slotCount; i += 1) {
      const c = pitch * i;
      if (alongX) {
        const cy = top + c;
        ctx.fillStyle = WORK_AREA_SLOT_LIP_RGBA;
        ctx.fillRect(left, cy - lipW / 2, width, lipW);
        ctx.fillStyle = WORK_AREA_SLOT_RGBA;
        ctx.fillRect(left, cy - slotW / 2, width, slotW);
      } else {
        const cx = left + c;
        ctx.fillStyle = WORK_AREA_SLOT_LIP_RGBA;
        ctx.fillRect(cx - lipW / 2, top, lipW, height);
        ctx.fillStyle = WORK_AREA_SLOT_RGBA;
        ctx.fillRect(cx - slotW / 2, top, slotW, height);
      }
    }

    ctx.restore();

    ctx.save();
    ctx.strokeStyle = WORK_AREA_RGBA;
    ctx.lineWidth = strokePx;
    ctx.setLineDash([]);
    ctx.strokeRect(left, top, width, height);
    // Corner ticks — mill-table cue without cluttering the interior.
    const tick = Math.min(screenStablePx(10, options.cssScale), Math.min(width, height) * 0.08);
    ctx.beginPath();
    ctx.moveTo(left, top + tick);
    ctx.lineTo(left, top);
    ctx.lineTo(left + tick, top);
    ctx.moveTo(left + width - tick, top);
    ctx.lineTo(left + width, top);
    ctx.lineTo(left + width, top + tick);
    ctx.moveTo(left + width, top + height - tick);
    ctx.lineTo(left + width, top + height);
    ctx.lineTo(left + width - tick, top + height);
    ctx.moveTo(left + tick, top + height);
    ctx.lineTo(left, top + height);
    ctx.lineTo(left, top + height - tick);
    ctx.stroke();
    ctx.restore();
  }

  if (drawMarkers && params.workZero) {
    const [zx, zy] = toScreen(params.workZero[0], params.workZero[1]);
    const arm = screenStablePx(7, options.cssScale);
    ctx.strokeStyle = WORK_ZERO_RGBA;
    ctx.lineWidth = screenStablePx(1.75, options.cssScale);
    ctx.beginPath();
    ctx.moveTo(zx - arm, zy);
    ctx.lineTo(zx + arm, zy);
    ctx.moveTo(zx, zy - arm);
    ctx.lineTo(zx, zy + arm);
    ctx.stroke();
  }

  if (drawMarkers && params.head) {
    const [hx, hy] = toScreen(params.head[0], params.head[1]);
    const millR = toolRadiusScreenPx(
      options.toolDiameterSource,
      options.viewBox,
      options.boardWidthPx,
      options.totalScale,
    );
    paintHeadGlyph(ctx, hx, hy, options.cssScale, millR);
  }
}

/** CAM toolpath overlay in screen pixels — stable at every zoom level. */
export function drawCamOverlay(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  options: CamCanvasDrawOptions,
): void {
  if (options.chains.length === 0) {
    return;
  }

  const ctx = prepareDisplayCanvas(canvas, cssWidth, cssHeight);
  if (!ctx) {
    return;
  }

  if (options.drillMode) {
    for (const chain of options.chains) {
      if (chain.kind === "path") {
        strokeMillPathScreen(ctx, chain, options);
      } else {
        fillHoleScreen(ctx, chain, options);
      }
    }
    return;
  }

  const lineWidth = spotLineWidthScreen(options);
  for (const chain of options.chains) {
    strokeChainScreen(ctx, chain, options, lineWidth);
  }
}
