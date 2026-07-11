export interface GcodeSimMap {
  lines: string[];
  /** Raw `lines` index for each streamed line (matches GRBL stream filter). */
  streamLineSourceIndices: number[];
  /**
   * Work XY after each streamed line (1-based index = array index + 1).
   * Built once with the map so live head lookup is O(1).
   */
  streamLinePositions: ReadonlyArray<{ xMm: number; yMm: number }>;
  engraveLineIndices: ReadonlySet<number>;
  firstEngraveLine: number;
  lastEngraveLine: number;
  segmentLineIndices: number[];
  segmentProgressEnds: number[];
  lineIndexAtProgress: (progress: number, hint?: number) => { line: number; hint: number };
}

function parseCoord(line: string, axis: "X" | "Y"): number | null {
  const match = line.match(new RegExp(`${axis}([-+]?\\d*\\.?\\d+)`));
  return match ? Number(match[1]) : null;
}

/** Map simulation progress (0–1 over G1 length) to a G-code line index. */
export function buildGcodeSimMap(gcode: string): GcodeSimMap {
  const lines = gcode.split("\n");
  const streamLineSourceIndices: number[] = [];
  const streamLinePositions: { xMm: number; yMm: number }[] = [];
  const engraveSegments: Array<{ lineIndex: number; length: number }> = [];

  let x = 0;
  let y = 0;
  let totalEngrave = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.length === 0 || trimmed.startsWith(";")) {
      continue;
    }

    streamLineSourceIndices.push(i);
    const upper = trimmed.toUpperCase();
    if (upper.startsWith("G0") || upper.startsWith("G1")) {
      const nx = parseCoord(upper, "X");
      const ny = parseCoord(upper, "Y");
      const nextX = nx ?? x;
      const nextY = ny ?? y;

      if (upper.startsWith("G1")) {
        const length = Math.hypot(nextX - x, nextY - y);
        if (length > 0) {
          engraveSegments.push({ lineIndex: i, length });
          totalEngrave += length;
        }
      }

      x = nextX;
      y = nextY;
    }
    streamLinePositions.push({ xMm: x, yMm: y });
  }

  const engraveLineIndices = new Set(engraveSegments.map((segment) => segment.lineIndex));
  const firstEngraveLine = engraveSegments[0]?.lineIndex ?? 0;
  const lastEngraveLine = engraveSegments[engraveSegments.length - 1]?.lineIndex ?? 0;
  const segmentLineIndices: number[] = [];
  const segmentProgressEnds: number[] = [];

  let acc = 0;
  for (const segment of engraveSegments) {
    segmentLineIndices.push(segment.lineIndex);
    acc += segment.length / Math.max(totalEngrave, 1e-12);
    segmentProgressEnds.push(acc);
  }

  function lineIndexAtProgress(progress: number, hint = 0): { line: number; hint: number } {
    const p = Math.min(1, Math.max(0, progress));
    if (segmentLineIndices.length === 0) {
      return { line: firstEngraveLine, hint: 0 };
    }
    if (p <= 0) {
      return { line: firstEngraveLine, hint: 0 };
    }
    if (p >= 1) {
      return { line: lastEngraveLine, hint: segmentLineIndices.length - 1 };
    }

    let i = Math.min(Math.max(0, hint), segmentLineIndices.length - 1);
    while (i < segmentLineIndices.length - 1 && segmentProgressEnds[i] < p) {
      i += 1;
    }
    while (i > 0 && segmentProgressEnds[i - 1] >= p) {
      i -= 1;
    }

    return { line: segmentLineIndices[i], hint: i };
  }

  return {
    lines,
    streamLineSourceIndices,
    streamLinePositions,
    engraveLineIndices,
    firstEngraveLine,
    lastEngraveLine,
    segmentLineIndices,
    segmentProgressEnds,
    lineIndexAtProgress,
  };
}

/**
 * Burn-trail progress (0–1) once `completedLines` stream lines have been acknowledged.
 *
 * Credits each G1 fully as soon as that line (or any later line before the next G1)
 * is acked. Hatch jobs insert M3/G0 between scanlines — diluting progress across
 * those lines made the red trail lag behind the toolhead at the end of each G1.
 */
export function engraveProgressAtLineCount(map: GcodeSimMap, completedLines: number): number {
  if (completedLines <= 0 || map.segmentLineIndices.length === 0) {
    return 0;
  }

  const streamIndex = Math.min(completedLines - 1, map.streamLineSourceIndices.length - 1);
  if (streamIndex < 0) {
    return 0;
  }
  const lineIndex = map.streamLineSourceIndices[streamIndex];
  if (lineIndex < map.firstEngraveLine) {
    return 0;
  }
  if (lineIndex >= map.lastEngraveLine) {
    return 1;
  }

  let seg = -1;
  for (let i = map.segmentLineIndices.length - 1; i >= 0; i -= 1) {
    if (map.segmentLineIndices[i] <= lineIndex) {
      seg = i;
      break;
    }
  }
  if (seg < 0) {
    return 0;
  }
  return map.segmentProgressEnds[seg];
}

/**
 * Live job progress from streamed line acks (0–1). Used for drill/mill where G0
 * travels matter. Laser hatch should use `engraveProgressAtLineCount` instead.
 */
export function liveProgressAtLineCount(
  _map: GcodeSimMap,
  completedLines: number,
  totalLines: number,
): number {
  if (completedLines <= 0 || totalLines <= 0) {
    return 0;
  }
  return Math.min(1, completedLines / totalLines);
}

/** O(1) work XY after `completedStreamLines` acks — uses precomputed map positions. */
export function jobMmAtStreamLine(
  map: GcodeSimMap | null | undefined,
  completedStreamLines: number,
): { xMm: number; yMm: number } | null {
  if (!map || completedStreamLines <= 0 || map.streamLinePositions.length === 0) {
    return null;
  }
  const index = Math.min(completedStreamLines, map.streamLinePositions.length) - 1;
  return map.streamLinePositions[index] ?? null;
}

export function gcodeLineKind(line: string): "setup" | "travel" | "engrave" | "laser" | "other" {
  const trimmed = line.trim().toUpperCase();
  if (trimmed.startsWith("G1")) {
    return "engrave";
  }
  if (trimmed.startsWith("G0")) {
    return "travel";
  }
  if (trimmed.startsWith("M3") || trimmed.startsWith("M4") || trimmed.startsWith("M5")) {
    return "laser";
  }
  if (trimmed.startsWith("G")) {
    return "setup";
  }
  return "other";
}
