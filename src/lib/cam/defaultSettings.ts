import { DEFAULT_JOB_ORIGIN } from "./gcode";
import type { ExposurePlanSettings } from "./exposure";
import { DEFAULT_FILL_ENGINE } from "./fillEngine";

/** Default CAM settings shared by exposure and drill operations. */
export const DEFAULT_EXPOSURE_SETTINGS: ExposurePlanSettings = {
  linePitch: 0.065,
  autoPitch: true,
  spotDiameterMm: 0.1,
  overlapRatio: 0.3,
  margin: 0,
  fillAlgorithm: "hatch",
  traceOffsetStrategy: "clipper-seam",
  fillEngine: DEFAULT_FILL_ENGINE,
  processMode: "engrave",
  clearBorderMm: 1,
  isolationPasses: 4,
  drillDwellMs: 120,
  safeZMm: 2,
  cutDepthMm: 1.8,
  peckDepthMm: 0.6,
  plungeFeedMm: 120,
  toolDiameterMm: 0.8,
  spindleRpm: 12000,
  feedRate: 3000,
  laserPower: 800,
  travelFeed: 8000,
  useDynamicPower: false,
  sMax: 1000,
  header: ["G21", "G90", "G94"],
  origin: DEFAULT_JOB_ORIGIN,
  dialect: "grbl",
};
