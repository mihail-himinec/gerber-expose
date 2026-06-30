export type GridStyle = "lines" | "plus";

export const GRID_STYLES: GridStyle[] = ["lines", "plus"];

export const DEFAULT_GRID_STYLE: GridStyle = "lines";

export function isGridStyle(value: string): value is GridStyle {
  return GRID_STYLES.includes(value as GridStyle);
}
