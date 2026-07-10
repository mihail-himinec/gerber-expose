export const JOG_CANCEL_BYTE = 0x85;

const COORD_DECIMALS = 3;

function formatCoord(value: number): string {
  const rounded = Number(value.toFixed(COORD_DECIMALS));
  const text = rounded.toFixed(COORD_DECIMALS);
  return rounded > 0 ? text : text.replace(/^-0\.000$/, "-0.000");
}

export function buildJogCommand(
  dx: number,
  dy: number,
  dz: number,
  feed: number,
): string {
  const parts = ["$J=G91 G21"];
  if (dx !== 0) {
    parts.push(`X${formatCoord(dx)}`);
  }
  if (dy !== 0) {
    parts.push(`Y${formatCoord(dy)}`);
  }
  if (dz !== 0) {
    parts.push(`Z${formatCoord(dz)}`);
  }
  parts.push(`F${Math.max(1, Math.round(feed))}`);
  return parts.join(" ");
}

export const JOG_STEP_OPTIONS = [0.01, 0.1, 1, 10] as const;

export const JOG_FEED_DEFAULT = 1000;

/** Interval between repeated $J commands while a jog button is held. */
export const JOG_REPEAT_MS = 120;
