/** Parse-tree types and tags we emit / consume (formerly @tracespace/parser). */

const ROOT = "root";
const UNITS = "units";
export const LOAD_POLARITY = "loadPolarity";
export const REGION_MODE = "regionMode";
export const DARK = "dark";
export const CLEAR = "clear";

type UnitsType = "mm" | "in";
export type Polarity = typeof DARK | typeof CLEAR;
type Filetype = "gerber" | "drill";

interface UnitsNode {
  type: typeof UNITS;
  units: UnitsType;
}

interface LoadPolarityNode {
  type: typeof LOAD_POLARITY;
  polarity: Polarity;
}

interface RegionModeNode {
  type: typeof REGION_MODE;
  region: boolean;
}

type GerberChild = UnitsNode | LoadPolarityNode | RegionModeNode;

export interface GerberTree {
  type: typeof ROOT;
  filetype: Filetype;
  children: GerberChild[];
}
