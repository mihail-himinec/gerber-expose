import { formatCoord, type DisplayUnit, unitLabel } from "../../lib/viewer/units";

export type MeasurePt = { x: number; y: number };

export type MeasureOverlayModel =
  | {
      kind: "distance";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      distanceMm: number;
      locked: boolean;
    }
  | {
      kind: "angle";
      /** First ray end (stage px). */
      ax: number;
      ay: number;
      /** Vertex; null until the second click. */
      vx: number | null;
      vy: number | null;
      /** Second ray end / rubber-band tip. */
      bx: number;
      by: number;
      angleDeg: number | null;
      locked: boolean;
    };

interface ViewerMeasureOverlayProps {
  measure: MeasureOverlayModel | null;
  unit: DisplayUnit;
}

const LABEL_OFFSET_PX = 26;
const LABEL_W = 78;
const LABEL_H = 20;
const ARC_R = 28;

/** Absolute interior angle at `v` between `a` and `b` (degrees, 0…180). */
export function angleDegrees(a: MeasurePt, v: MeasurePt, b: MeasurePt): number {
  const ax = a.x - v.x;
  const ay = a.y - v.y;
  const bx = b.x - v.x;
  const by = b.y - v.y;
  const deg = (Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI;
  return Math.min(Math.abs(deg), 360 - Math.abs(deg));
}

function calloutOffset(midX: number, midY: number, dx: number, dy: number): { x: number; y: number; lx: number; ly: number } {
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  if (ny > 0.15 || (Math.abs(ny) <= 0.15 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  return {
    x: midX,
    y: midY,
    lx: midX + nx * LABEL_OFFSET_PX,
    ly: midY + ny * LABEL_OFFSET_PX,
  };
}

function Label({ x, y, text, fromX, fromY }: { x: number; y: number; text: string; fromX: number; fromY: number }) {
  return (
    <>
      <line className="viewer-measure-overlay__leader" x1={fromX} y1={fromY} x2={x} y2={y} />
      <g transform={`translate(${x}, ${y})`}>
        <rect
          className="viewer-measure-overlay__label-bg"
          x={-LABEL_W / 2}
          y={-LABEL_H / 2}
          width={LABEL_W}
          height={LABEL_H}
          rx={3}
        />
        <text className="viewer-measure-overlay__label" textAnchor="middle" dominantBaseline="central">
          {text}
        </text>
      </g>
    </>
  );
}

function angleArcPath(
  vx: number,
  vy: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): string | null {
  const a0 = Math.atan2(ay - vy, ax - vx);
  const a1 = Math.atan2(by - vy, bx - vx);
  let delta = a1 - a0;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  // Draw the smaller wedge.
  if (Math.abs(delta) > Math.PI) {
    delta = delta > 0 ? delta - Math.PI * 2 : delta + Math.PI * 2;
  }
  const end = a0 + delta;
  const x0 = vx + Math.cos(a0) * ARC_R;
  const y0 = vy + Math.sin(a0) * ARC_R;
  const x1 = vx + Math.cos(end) * ARC_R;
  const y1 = vy + Math.sin(end) * ARC_R;
  const large = Math.abs(delta) > Math.PI ? 1 : 0;
  const sweep = delta >= 0 ? 1 : 0;
  return `M ${x0} ${y0} A ${ARC_R} ${ARC_R} 0 ${large} ${sweep} ${x1} ${y1}`;
}

/** Screen-space measure overlay: distance segment or three-point angle. */
export function ViewerMeasureOverlay({ measure, unit }: ViewerMeasureOverlayProps) {
  if (!measure) {
    return null;
  }

  if (measure.kind === "distance") {
    const { x1, y1, x2, y2, distanceMm, locked } = measure;
    const midX = (x1 + x2) * 0.5;
    const midY = (y1 + y2) * 0.5;
    const tip = calloutOffset(midX, midY, x2 - x1, y2 - y1);
    const label = `${formatCoord(distanceMm, unit)} ${unitLabel(unit)}`;
    return (
      <svg className="viewer-measure-overlay" aria-hidden>
        <line
          className={`viewer-measure-overlay__line${locked ? " viewer-measure-overlay__line--locked" : ""}`}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
        />
        <circle className="viewer-measure-overlay__dot" cx={x1} cy={y1} r={3.5} />
        <circle className="viewer-measure-overlay__dot" cx={x2} cy={y2} r={3.5} />
        <Label x={tip.lx} y={tip.ly} fromX={tip.x} fromY={tip.y} text={label} />
      </svg>
    );
  }

  const { ax, ay, vx, vy, bx, by, angleDeg, locked } = measure;
  const arc =
    vx != null && vy != null ? angleArcPath(vx, vy, ax, ay, bx, by) : null;
  const labelPos =
    vx != null && vy != null
      ? (() => {
          const a0 = Math.atan2(ay - vy, ax - vx);
          const a1 = Math.atan2(by - vy, bx - vx);
          let delta = a1 - a0;
          while (delta > Math.PI) delta -= Math.PI * 2;
          while (delta < -Math.PI) delta += Math.PI * 2;
          if (Math.abs(delta) > Math.PI) {
            delta = delta > 0 ? delta - Math.PI * 2 : delta + Math.PI * 2;
          }
          const mid = a0 + delta * 0.5;
          const fromX = vx + Math.cos(mid) * ARC_R;
          const fromY = vy + Math.sin(mid) * ARC_R;
          const lx = vx + Math.cos(mid) * (ARC_R + LABEL_OFFSET_PX);
          const ly = vy + Math.sin(mid) * (ARC_R + LABEL_OFFSET_PX);
          return { fromX, fromY, lx, ly };
        })()
      : null;
  const label =
    angleDeg != null ? `${angleDeg.toFixed(1)}°` : null;

  return (
    <svg className="viewer-measure-overlay" aria-hidden>
      {vx != null && vy != null ? (
        <>
          <line
            className={`viewer-measure-overlay__line${locked ? " viewer-measure-overlay__line--locked" : ""}`}
            x1={ax}
            y1={ay}
            x2={vx}
            y2={vy}
          />
          <line
            className={`viewer-measure-overlay__line${locked ? " viewer-measure-overlay__line--locked" : ""}`}
            x1={vx}
            y1={vy}
            x2={bx}
            y2={by}
          />
          {arc ? (
            <path
              className={`viewer-measure-overlay__arc${locked ? " viewer-measure-overlay__arc--locked" : ""}`}
              d={arc}
              fill="none"
            />
          ) : null}
          <circle className="viewer-measure-overlay__dot" cx={ax} cy={ay} r={3.5} />
          <circle className="viewer-measure-overlay__dot viewer-measure-overlay__dot--vertex" cx={vx} cy={vy} r={4} />
          <circle className="viewer-measure-overlay__dot" cx={bx} cy={by} r={3.5} />
          {label && labelPos ? (
            <Label x={labelPos.lx} y={labelPos.ly} fromX={labelPos.fromX} fromY={labelPos.fromY} text={label} />
          ) : null}
        </>
      ) : (
        <circle className="viewer-measure-overlay__dot" cx={ax} cy={ay} r={3.5} />
      )}
    </svg>
  );
}
