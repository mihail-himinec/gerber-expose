export interface GcodeSimMap {
  lines: string[];
  /** Raw `lines` index for each streamed line (matches GRBL stream filter). */
  streamLineSourceIndices: number[];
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
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.length > 0 && !trimmed.startsWith(";")) {
      streamLineSourceIndices.push(i);
    }
  }

  let x = 0;
  let y = 0;
  let totalEngrave = 0;
  const engraveSegments: Array<{ lineIndex: number; length: number }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim().toUpperCase();
    if (!trimmed.startsWith("G0") && !trimmed.startsWith("G1")) {
      continue;
    }

    const nx = parseCoord(trimmed, "X");
    const ny = parseCoord(trimmed, "Y");
    if (nx == null || ny == null) {
      continue;
    }

    if (trimmed.startsWith("G1")) {
      const length = Math.hypot(nx - x, ny - y);
      if (length > 0) {
        engraveSegments.push({ lineIndex: i, length });
        totalEngrave += length;
      }
    }

    x = nx;
    y = ny;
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
    engraveLineIndices,
    firstEngraveLine,
    lastEngraveLine,
    segmentLineIndices,
    segmentProgressEnds,
    lineIndexAtProgress,
  };
}

/** Burn-trail progress (0–1) once `completedLines` G-code lines have been acknowledged. */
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

  let seg = 0;
  for (let i = map.segmentLineIndices.length - 1; i >= 0; i -= 1) {
    if (map.segmentLineIndices[i] <= lineIndex) {
      seg = i;
      break;
    }
  }

  const segLine = map.segmentLineIndices[seg];
  const endProgress = map.segmentProgressEnds[seg];
  const startProgress = seg > 0 ? map.segmentProgressEnds[seg - 1] : 0;
  const nextLine =
    seg + 1 < map.segmentLineIndices.length
      ? map.segmentLineIndices[seg + 1]
      : map.lastEngraveLine + 1;
  const span = Math.max(1, nextLine - segLine);
  const u = (lineIndex - segLine + 1) / span;
  return startProgress + (endProgress - startProgress) * Math.min(1, Math.max(0, u));
}

/**
 * Live job progress from streamed line acks (0–1). Used for laser, drill, and mill —
 * G-code line order matches the controller, unlike G1-length-weighted sim progress.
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

/** Work XY (mm) after executing the first `completedStreamLines` streamed lines. */
export function jobMmAtStreamLine(
  gcode: string,
  completedStreamLines: number,
): { xMm: number; yMm: number } | null {
  if (completedStreamLines <= 0) {
    return null;
  }

  let x = 0;
  let y = 0;
  let streamCount = 0;

  for (const raw of gcode.split("\n")) {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.startsWith(";")) {
      continue;
    }

    streamCount += 1;
    const upper = trimmed.toUpperCase();
    if (upper.startsWith("G0") || upper.startsWith("G1")) {
      const nx = parseCoord(upper, "X");
      const ny = parseCoord(upper, "Y");
      if (nx != null) {
        x = nx;
      }
      if (ny != null) {
        y = ny;
      }
    }

    if (streamCount >= completedStreamLines) {
      return { xMm: x, yMm: y };
    }
  }

  return streamCount > 0 ? { xMm: x, yMm: y } : null;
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
