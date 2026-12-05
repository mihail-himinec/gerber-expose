import {
  CLEAR,
  DARK,
  LOAD_POLARITY,
  REGION_MODE,
  type GerberTree,
  type Polarity,
} from "../gerber/own/parseTypes";
import { IMAGE_REGION, type ImageRegion, type ImageTree } from "../gerber/own/plotTypes";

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

/** Dark and clear region contours, still separate. The kernel unions and subtracts them. */
export function polarityRegionGroups(
  parseTree: GerberTree,
  plotTree: ImageTree,
): { dark: Point[][]; clear: Point[][] } | null {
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
  const dark: Point[][] = [];
  const clear: Point[][] = [];

  for (let index = 0; index < pairCount; index += 1) {
    const contours = contoursFromRegion(regionGraphics[index]);
    if (contours.length === 0) {
      continue;
    }
    if (polarities[index] === DARK) {
      dark.push(...contours);
    } else {
      clear.push(...contours);
    }
  }

  for (let index = pairCount; index < regionGraphics.length; index += 1) {
    const contours = contoursFromRegion(regionGraphics[index]);
    if (contours.length > 0) {
      dark.push(...contours);
    }
  }

  if (dark.length === 0) {
    return null;
  }

  return { dark, clear };
}

