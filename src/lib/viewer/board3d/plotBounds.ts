/**
 * Project `viewBox` is SVG Y-down: `[minX, -maxYPlot, width, height]`
 * (see `viewBoxFromSize`). Flattened copper/silk stay in plot Y-up.
 *
 * Convert to plot AABB `[minX, minY, maxX, maxY]` for 3D placement.
 */
export function viewBoxToPlotAabb(
  viewBox: [number, number, number, number],
): [number, number, number, number] {
  const [vbX, vbY, vbW, vbH] = viewBox;
  const minX = vbX;
  const maxX = vbX + vbW;
  const maxY = -vbY;
  const minY = maxY - vbH;
  return [minX, minY, maxX, maxY];
}

export function plotAabbCenter(
  aabb: [number, number, number, number],
): [number, number] {
  return [(aabb[0] + aabb[2]) / 2, (aabb[1] + aabb[3]) / 2];
}
