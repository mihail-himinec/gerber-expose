/** Line pitch from laser spot diameter and overlap fraction (0…0.9). */
export function pitchFromSpot(spotDiameterMm: number, overlapRatio: number): number {
  const spot = Math.max(spotDiameterMm, 0.01);
  const overlap = Math.min(Math.max(overlapRatio, 0), 0.9);
  return spot * (1 - overlap);
}

export interface ExposureCamParams {
  rowStep: number;
  spotRadius: number;
  bridgeGap: number;
  endpointBleed: number;
}

export function buildExposureCamParams(pitchSource: number, spotSource: number): ExposureCamParams {
  const rowStep = Math.max(pitchSource, 1e-6);
  const spotRadius = Math.max(spotSource / 2, rowStep * 0.25);
  return {
    rowStep,
    spotRadius,
    bridgeGap: spotRadius * 0.85,
    endpointBleed: spotRadius * 0.35,
  };
}
