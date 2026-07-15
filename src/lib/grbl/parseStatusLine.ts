import type { MachineStatus } from "../machine/types";

/**
 * Parse a GRBL/FluidNC realtime status report:
 * `<Idle|MPos:0.000,0.000,0.000|FS:0,0|WCO:0.000,0.000,0.000>`
 * WPos may be omitted; then it is derived from MPos − WCO when WCO is present.
 */
export function parseGrblStatusLine(
  raw: string,
  wcoCache?: [number, number, number] | null,
): MachineStatus | null {
  const start = raw.indexOf("<");
  const end = raw.lastIndexOf(">");
  if (start < 0 || end <= start) {
    return null;
  }

  const body = raw.slice(start + 1, end);
  const parts = body.split("|");
  const state = parts[0]?.trim();
  if (!state || state === "Unknown") {
    return null;
  }

  let mpos: [number, number, number] | undefined;
  let wpos: [number, number, number] | undefined;
  let wco: [number, number, number] | undefined;
  let sd: { percent: number } | undefined;

  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    if (part.startsWith("MPos:")) {
      mpos = parseCoords(part.slice(5));
    } else if (part.startsWith("WPos:")) {
      wpos = parseCoords(part.slice(5));
    } else if (part.startsWith("WCO:")) {
      wco = parseCoords(part.slice(4));
    } else if (part.startsWith("SD:")) {
      // FluidNC appends `SD:<percent>` (percent of bytes read) while a job runs
      // from the SD card. The filename is not included in the status report.
      const percent = Number.parseFloat(part.slice(3).split(",")[0]);
      if (Number.isFinite(percent)) {
        sd = { percent };
      }
    }
  }

  const offset = wco ?? wcoCache ?? undefined;
  if (!wpos && mpos && offset) {
    wpos = [mpos[0] - offset[0], mpos[1] - offset[1], mpos[2] - offset[2]];
  }

  return {
    state,
    position: { mpos, wpos },
    ...(sd ? { sd } : {}),
  };
}

function parseCoords(raw: string): [number, number, number] | undefined {
  const values = raw
    .split(",")
    .map((value) => Number.parseFloat(value.trim()))
    .filter((value) => Number.isFinite(value));
  if (values.length < 3) {
    return undefined;
  }
  return [values[0], values[1], values[2]];
}
