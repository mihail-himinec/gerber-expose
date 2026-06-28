export interface GcodeSimMap {
  lines: string[];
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
    engraveLineIndices,
    firstEngraveLine,
    lastEngraveLine,
    segmentLineIndices,
    segmentProgressEnds,
    lineIndexAtProgress,
  };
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
