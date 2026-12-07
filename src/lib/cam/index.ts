/**
 * CAM package surface — planning, G-code, and worker API.
 *
 * Prefer these exports over deep `boardPlan` / fill helpers at UI boundaries.
 * Geometry inputs are Artwork DTOs (`LayerModel`, plot trees); outputs are
 * `ExposurePlan` / `GcodeJob` for Machine streaming and the viewer.
 */

export { initClipper, clipperKernel } from "./clipperKernel";
export { DEFAULT_EXPOSURE_SETTINGS } from "./defaultSettings";
export type { ExposurePlan, ExposurePlanSettings } from "./exposure";
export {
  planExposureFromLayer,
  exposureGeometryFingerprint,
} from "./exposure";
export { planDrillFromLayer } from "./drillPlan";
export { planOutlineFromLayer } from "./outlinePlan";
export { buildCamPlan } from "./camPlan";
export type { CamPlan } from "./camPlan";
export type { ExposureFillResult } from "./exposureFill";
export type { GcodeJob } from "./gcode";
export type { PlanCamPayload, PlanCamKind } from "./planCamTypes";
export {
  planCamJob,
  cancelPlanCamJob,
  nextPlanCamRequestId,
} from "./planCamJob";
export type { CamMesh } from "./boardPlan";
export { planOperationFromItems, planBoardHatch } from "./boardPlan";
