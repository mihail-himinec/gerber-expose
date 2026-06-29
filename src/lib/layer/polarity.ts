import {
  CLEAR,
  DARK,
  LOAD_POLARITY,
  REGION_MODE,
  type GerberTree,
  type Polarity,
} from "@tracespace/parser";
import { IMAGE_REGION, type ImageRegion, type ImageTree } from "@tracespace/plotter";

import { differencePolygons, unionPolygons } from "../cam/clipperGeom";
import type { Point } from "../cam/extractGeometry";
import { regionContoursFromSegments } from "../cam/extractGeometry";

function regionPolaritiesFromParseTree(parseTree: GerberTree): Polarity[] {
  let polarity: Polarity = DARK;
  const polarities: Polarity[] = [];

  for (const node of parseTree.children) {
    if (node.type === LOAD_POLARITY) {
      polarity = node.polarity;
      continue;
    }
    if (node.type === REGION_MODE && !node.region) {
      polarities.push(polarity);
    }
  }

  return polarities;
}

export function parseTreeUsesClearPolarity(parseTree: GerberTree): boolean {
  return parseTree.children.some(
    (node) => node.type === LOAD_POLARITY && node.polarity === CLEAR,
  );
}

function contoursFromRegion(region: ImageRegion): Point[][] {
  return regionContoursFromSegments(region.segments).filter((contour) => contour.length >= 3);
}

/**
 * EasyEDA/KiCad pour model: union LPD regions, subtract LPC clears.
 * Returns polygon loops in plot/Gerber coordinates (Y-up).
 */
export function flattenPolarityPour(
  parseTree: GerberTree,
  plotTree: ImageTree,
): Point[][] | null {
  if (!parseTreeUsesClearPolarity(parseTree)) {
    return null;
  }

  const polarities = regionPolaritiesFromParseTree(parseTree);
  const regionGraphics = plotTree.children.filter(
    (child): child is ImageRegion => child.type === IMAGE_REGION,
  );
  if (regionGraphics.length === 0 || polarities.length === 0) {
    return null;
  }

  const pairCount = Math.min(regionGraphics.length, polarities.length);
  const darkPolys: Point[][] = [];
  const clearPolys: Point[][] = [];

  for (let index = 0; index < pairCount; index += 1) {
    const contours = contoursFromRegion(regionGraphics[index]);
    if (contours.length === 0) {
      continue;
    }
    if (polarities[index] === DARK) {
      darkPolys.push(...contours);
    } else {
      clearPolys.push(...contours);
    }
  }

  for (let index = pairCount; index < regionGraphics.length; index += 1) {
    const contours = contoursFromRegion(regionGraphics[index]);
    if (contours.length > 0) {
      darkPolys.push(...contours);
    }
  }

  if (darkPolys.length === 0) {
    return null;
  }

  const mergedDark = unionPolygons(darkPolys);
  if (clearPolys.length === 0) {
    return mergedDark;
  }

  const mergedClear = unionPolygons(clearPolys);
  return differencePolygons(mergedDark, mergedClear);
}
