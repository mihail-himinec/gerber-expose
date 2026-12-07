import type { EngraveChain } from "../../lib/cam/serpentine";
import type { BoardViewerProps, ResolvedViewerProps } from "./viewerTypes";

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

export const BOARD_SPACE_PAN = { x: 0, y: 0 };
export const BOARD_SPACE_SCALE = 1;
/** Board-space padding so outward mill outlines are not clipped by the board box. */
export const CAM_BOARD_PAD_PX = 120;
/** Extra canvas margin so stage-level machine overlays are not clipped at the edge. */
export const MACHINE_OVERLAY_PAD_PX = 28;

export function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

export function camChainsFingerprint(chains: EngraveChain[]): string {
  if (chains.length === 0) {
    return "";
  }
  let pointCount = 0;
  for (const chain of chains) {
    pointCount += chain.points.length;
  }
  return `${chains.length}:${pointCount}`;
}

export function isHoleJobChains(chains: EngraveChain[]): boolean {
  const drawable = chains.filter((chain) => chain.points.length >= 2);
  if (drawable.length === 0) {
    return false;
  }
  // Only explicit bore/path kinds — never treat hatch scanlines as a hole job
  // (exposure fills have thousands of short chains and would false-positive).
  if (drawable.some((chain) => chain.kind === "bore")) {
    return true;
  }
  const pathOnly = drawable.every((chain) => chain.kind === "path" || chain.kind === "bore");
  return pathOnly && drawable.length > 0;
}

/** Applies the BoardViewer prop defaults (same values as the former destructuring defaults). */
export function resolveViewerProps(props: BoardViewerProps): ResolvedViewerProps {
  const {
    camMesh = null,
    camOverlayVisible = false,
    camSimActive = false,
    liveExecutionActive = false,
    camSimPlaying = false,
    camSimProgress = 0,
    camSimSpeed = 10,
    camSimFeedRate = 3000,
    camSimLengthMm = 0,
    camSimDurationSec = 0,
    camSimMotion = null,
    camJob = null,
    camDrillMode = false,
    headMarkerSource = null,
    workAreaSource = null,
    workZeroSource = null,
    camSimShowHead = true,
    viewMode = "top",
    gridStyle = "lines",
    flipHorizontal = false,
    viewerTool = "pan",
    placementActive = false,
    placeX = 0,
    placeY = 0,
  } = props;
  return {
    ...props,
    camMesh,
    camOverlayVisible,
    camSimActive,
    liveExecutionActive,
    camSimPlaying,
    camSimProgress,
    camSimSpeed,
    camSimFeedRate,
    camSimLengthMm,
    camSimDurationSec,
    camSimMotion,
    camJob,
    camDrillMode,
    headMarkerSource,
    workAreaSource,
    workZeroSource,
    camSimShowHead,
    viewMode,
    gridStyle,
    flipHorizontal,
    viewerTool,
    placementActive,
    placeX,
    placeY,
  };
}
