/** Exposure CAM strategy — classic hatch vs centerline offset passes. */
export type ExposureFillAlgorithm = "hatch" | "offset";

export const EXPOSURE_FILL_ALGORITHMS: ExposureFillAlgorithm[] = ["hatch", "offset"];

export const DEFAULT_EXPOSURE_FILL_ALGORITHM: ExposureFillAlgorithm = "offset";

export const EXPOSURE_FILL_ALGORITHM_I18N_KEY: Record<ExposureFillAlgorithm, string> = {
  hatch: "exposure.algorithmHatch",
  offset: "exposure.algorithmOffset",
};

export function isExposureFillAlgorithm(value: string): value is ExposureFillAlgorithm {
  return EXPOSURE_FILL_ALGORITHMS.includes(value as ExposureFillAlgorithm);
}
