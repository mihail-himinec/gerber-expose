import type { PlotResult, ReadResult } from "@tracespace/core";

import { MM_PER_INCH } from "../viewer/units";

export type SourceUnits = "mm" | "in";

/** Convert mm settings to Gerber/SVG source units (viewBox space). */
export function mmToSourceUnits(valueMm: number, units: SourceUnits): number {
  return units === "in" ? valueMm / MM_PER_INCH : valueMm;
}

export function sourceUnitsToMm(value: number, units: SourceUnits): number {
  return units === "in" ? value * MM_PER_INCH : value;
}

function unitsFromParseTree(node: unknown): SourceUnits | null {
  if (!node || typeof node !== "object") {
    return null;
  }

  const record = node as { type?: string; units?: string; children?: unknown[] };
  if (record.type === "units" && (record.units === "in" || record.units === "mm")) {
    return record.units;
  }

  for (const child of record.children ?? []) {
    const found = unitsFromParseTree(child);
    if (found) {
      return found;
    }
  }

  return null;
}

/** Pick in/mm by which interpretation gives a plausible PCB size (8…800 mm). */
export function detectSourceUnitsByPhysicalSize(
  viewBox: [number, number, number, number],
): SourceUnits {
  const span = Math.max(Math.abs(viewBox[2]), Math.abs(viewBox[3]));
  const inchAsMm = span * MM_PER_INCH;
  const mmAsMm = span;

  const inchOk = inchAsMm >= 8 && inchAsMm <= 800;
  const mmOk = mmAsMm >= 8 && mmAsMm <= 800;

  if (inchOk && !mmOk) {
    return "in";
  }
  if (mmOk && !inchOk) {
    return "mm";
  }
  if (inchOk && mmOk) {
    // Typical PCB viewBox spans are mm (e.g. 19×18); inch boards are usually much larger.
    return span <= 50 ? "mm" : "in";
  }
  return span <= 25 ? "mm" : "in";
}

function countDeclaredUnits(
  plotResult: PlotResult,
  readResult?: ReadResult,
): { inch: number; mm: number } {
  let inch = 0;
  let mm = 0;

  for (const layer of plotResult.layers) {
    const tree = plotResult.plotTreesById[layer.id];
    if (tree?.units === "in") {
      inch += 1;
    } else if (tree?.units === "mm") {
      mm += 1;
    }
  }

  if (readResult) {
    for (const layer of readResult.layers) {
      const parseTree = readResult.parseTreesById[layer.id];
      const units = unitsFromParseTree(parseTree);
      if (units === "in") {
        inch += 1;
      } else if (units === "mm") {
        mm += 1;
      }
    }
  }

  return { inch, mm };
}

export function detectSourceUnits(
  plotResult: PlotResult,
  readResult?: ReadResult,
  viewBox?: [number, number, number, number],
): SourceUnits {
  const declared = countDeclaredUnits(plotResult, readResult);
  if (declared.mm > 0 && declared.inch === 0) {
    return "mm";
  }
  if (declared.inch > 0 && declared.mm === 0) {
    return "in";
  }

  if (viewBox) {
    return detectSourceUnitsByPhysicalSize(viewBox);
  }

  return declared.inch > declared.mm ? "in" : "mm";
}

export function viewBoxToMm(
  viewBox: [number, number, number, number],
  sourceUnits: SourceUnits,
): [number, number, number, number] {
  if (sourceUnits === "mm") {
    return viewBox;
  }
  const factor = MM_PER_INCH;
  return [
    viewBox[0] * factor,
    viewBox[1] * factor,
    viewBox[2] * factor,
    viewBox[3] * factor,
  ];
}
