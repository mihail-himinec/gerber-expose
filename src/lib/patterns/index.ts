import { generateLaserTestPatternFiles } from "./laserTestPattern";
import { generateLaserTraceCouponFiles } from "./laserTraceCoupon";
import { generatePcbTestPatternFiles } from "./pcbTestPattern";

export type PatternCategory = "pcb" | "laser";

export interface BuiltInPattern {
  id: string;
  /** i18n key for display title */
  titleKey: string;
  category: PatternCategory;
  generate: () => File[];
}

export const BUILT_IN_PATTERNS: BuiltInPattern[] = [
  {
    id: "pattern:pcb-features",
    titleKey: "patterns.pcbFeatures",
    category: "pcb",
    generate: generatePcbTestPatternFiles,
  },
  {
    id: "pattern:laser-calibration",
    titleKey: "patterns.laserCalibration",
    category: "laser",
    generate: generateLaserTestPatternFiles,
  },
  {
    id: "pattern:laser-trace-coupon",
    titleKey: "patterns.laserTraceCoupon",
    category: "laser",
    generate: generateLaserTraceCouponFiles,
  },
];

const patternById = new Map(BUILT_IN_PATTERNS.map((p) => [p.id, p]));

export function isBuiltInPatternId(id: string): boolean {
  return patternById.has(id);
}

export function fetchBuiltInPatternFiles(id: string): File[] {
  const pattern = patternById.get(id);
  if (!pattern) {
    throw new Error(`Unknown test pattern: ${id}`);
  }
  return pattern.generate();
}

export function listBuiltInPatterns(): BuiltInPattern[] {
  return BUILT_IN_PATTERNS;
}
