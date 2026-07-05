/** Feed rates used to estimate job duration for playback (mm/min). */
export interface GcodeSimFeeds {
  travelFeed: number;
  /** G1 XY cut / laser engrave when no F on the line. */
  cutFeed: number;
  /** G1 Z-only plunge (mill peck). */
  plungeFeed: number;
}

export interface GcodeSimKeyframe {
  timeSec: number;
  /** Work XY in job mm (same frame as emitted G-code). */
  xMm: number;
  yMm: number;
  /** Cumulative G1 XY cut distance in mm (for burn-trail progress). */
  cutDistMm: number;
}

export interface GcodeSimMotion {
  totalTimeSec: number;
  keyframes: GcodeSimKeyframe[];
}

function parseCoord(line: string, axis: "X" | "Y" | "Z" | "F"): number | null {
  const match = line.match(new RegExp(`${axis}([-+]?\\d*\\.?\\d+)`));
  return match ? Number(match[1]) : null;
}

function parseG4Seconds(line: string): number | null {
  const trimmed = line.trim().toUpperCase();
  if (!trimmed.startsWith("G4")) {
    return null;
  }
  const pMatch = trimmed.match(/P([-+]?\d*\.?\d+)/);
  if (pMatch) {
    return Math.max(0, Number(pMatch[1]));
  }
  const sMatch = trimmed.match(/S([-+]?\d*\.?\d+)/);
  if (sMatch) {
    return Math.max(0, Number(sMatch[1]) / 1000);
  }
  return null;
}

function moveTimeSec(
  xyDist: number,
  zDist: number,
  feed: number,
  plungeFeed: number,
  isG0: boolean,
  travelFeed: number,
): number {
  if (isG0) {
    const rapidFeed = Math.max(travelFeed, 1);
    return ((xyDist + zDist) / rapidFeed) * 60;
  }

  if (xyDist > 1e-9 && zDist > 1e-9) {
    return (Math.hypot(xyDist, zDist) / Math.max(feed, 1)) * 60;
  }
  if (xyDist > 1e-9) {
    return (xyDist / Math.max(feed, 1)) * 60;
  }
  if (zDist > 1e-9) {
    return (zDist / Math.max(plungeFeed, 1)) * 60;
  }
  return 0;
}

/**
 * Build a time-indexed motion model from G-code so simulation speed reflects
 * travel feed, cut/plunge feed, dwell (G4), and Z pecks — not just 2D path length.
 */
export function buildGcodeSimMotion(gcode: string, feeds: GcodeSimFeeds): GcodeSimMotion {
  const travelFeed = Math.max(feeds.travelFeed, 1);
  const cutFeed = Math.max(feeds.cutFeed, 1);
  const plungeFeed = Math.max(feeds.plungeFeed, 1);

  let x = 0;
  let y = 0;
  let z = 0;
  let timeSec = 0;
  let cutDistMm = 0;
  const keyframes: GcodeSimKeyframe[] = [{ timeSec: 0, xMm: x, yMm: y, cutDistMm: 0 }];

  for (const raw of gcode.split("\n")) {
    const trimmed = raw.trim().toUpperCase();
    if (!trimmed || trimmed.startsWith(";")) {
      continue;
    }

    const dwell = parseG4Seconds(trimmed);
    if (dwell != null) {
      timeSec += dwell;
      keyframes.push({ timeSec, xMm: x, yMm: y, cutDistMm });
      continue;
    }

    if (!trimmed.startsWith("G0") && !trimmed.startsWith("G1")) {
      continue;
    }

    const isG0 = trimmed.startsWith("G0");
    const nx = parseCoord(trimmed, "X") ?? x;
    const ny = parseCoord(trimmed, "Y") ?? y;
    const nz = parseCoord(trimmed, "Z") ?? z;
    const nf = parseCoord(trimmed, "F");

    const xyDist = Math.hypot(nx - x, ny - y);
    const zDist = Math.abs(nz - z);
    const feed = nf ?? cutFeed;

    timeSec += moveTimeSec(xyDist, zDist, feed, plungeFeed, isG0, travelFeed);

    if (!isG0 && xyDist > 1e-9) {
      cutDistMm += xyDist;
    }

    x = nx;
    y = ny;
    z = nz;
    keyframes.push({ timeSec, xMm: x, yMm: y, cutDistMm });
  }

  return { totalTimeSec: Math.max(timeSec, 1e-6), keyframes };
}

/** Sample motion at elapsed seconds (clamped to job duration). */
export function sampleGcodeSimMotion(
  motion: GcodeSimMotion,
  timeSec: number,
): { xMm: number; yMm: number; cutDistMm: number } {
  const t = Math.max(0, Math.min(timeSec, motion.totalTimeSec));
  const frames = motion.keyframes;
  if (frames.length === 0) {
    return { xMm: 0, yMm: 0, cutDistMm: 0 };
  }
  if (t <= 0) {
    return { xMm: frames[0].xMm, yMm: frames[0].yMm, cutDistMm: frames[0].cutDistMm };
  }

  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].timeSec <= t) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const a = frames[lo];
  const b = frames[Math.min(lo + 1, frames.length - 1)];
  if (b.timeSec <= a.timeSec + 1e-9) {
    return { xMm: a.xMm, yMm: a.yMm, cutDistMm: a.cutDistMm };
  }

  const u = (t - a.timeSec) / (b.timeSec - a.timeSec);
  return {
    xMm: a.xMm + (b.xMm - a.xMm) * u,
    yMm: a.yMm + (b.yMm - a.yMm) * u,
    cutDistMm: a.cutDistMm + (b.cutDistMm - a.cutDistMm) * u,
  };
}
