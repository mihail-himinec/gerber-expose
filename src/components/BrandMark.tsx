import { useEffect, useRef } from "react";

/**
 * Kimi-style toolbar mark: 5×5 fisheye grid, solid presence,
 * one accent hops. No dark stripe, no nested shapes.
 */

const N = 5;
const VIEW = 32;
const CENTER = VIEW / 2;
const CYCLE_MS = 3600;

const ACCENTS = ["#5BA8FF", "#FF4FA3", "#B4E000", "#FF5C5C"] as const;

const PATH: { c: number; r: number }[] = [
  { c: 1, r: 1 },
  { c: 3, r: 0 },
  { c: 4, r: 3 },
  { c: 2, r: 4 },
  { c: 0, r: 2 },
  { c: 3, r: 2 },
];

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function cell(c: number, r: number): number {
  return r * N + c;
}

function layout(c: number, r: number): { x: number; y: number; r: number } {
  const nx = (c - (N - 1) / 2) / ((N - 1) / 2);
  const ny = (r - (N - 1) / 2) / ((N - 1) / 2);
  const d = Math.min(1, Math.hypot(nx, ny));
  const pull = 1 - 0.22 * d * d;
  const span = 11;
  return {
    x: CENTER + nx * span * pull,
    y: CENTER + ny * span * pull,
    r: lerp(1.55, 2.4, 1 - d * 0.7),
  };
}

const LAYOUT = Array.from({ length: N * N }, (_, k) => layout(k % N, Math.floor(k / N)));

const BASE = "rgb(156, 164, 176)";

function paint(circles: SVGCircleElement[], progress: number): void {
  const n = PATH.length;
  const scaled = progress * n;
  const i0 = Math.floor(scaled) % n;
  const i1 = (i0 + 1) % n;
  const local = scaled - Math.floor(scaled);
  const blend = ease(Math.max(0, (local - 0.5) / 0.5));

  const a = cell(PATH[i0].c, PATH[i0].r);
  const b = cell(PATH[i1].c, PATH[i1].r);

  for (let k = 0; k < circles.length; k += 1) {
    const base = LAYOUT[k];
    const el = circles[k];

    if (k === a && blend < 1) {
      el.setAttribute("fill", ACCENTS[i0 % ACCENTS.length]);
      el.setAttribute("opacity", lerp(1, 0.2, blend).toFixed(3));
      el.setAttribute("r", (base.r * lerp(1.2, 1, blend)).toFixed(3));
      continue;
    }

    if (k === b && blend > 0) {
      el.setAttribute("fill", ACCENTS[i1 % ACCENTS.length]);
      el.setAttribute("opacity", blend.toFixed(3));
      el.setAttribute("r", (base.r * lerp(1, 1.2, blend)).toFixed(3));
      continue;
    }

    el.setAttribute("fill", BASE);
    el.setAttribute("opacity", "0.9");
    el.setAttribute("r", base.r.toFixed(3));
  }
}

type BrandMarkProps = {
  className?: string;
};

export function BrandMark({ className }: BrandMarkProps) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) {
      return;
    }
    const circles = [...svg.querySelectorAll<SVGCircleElement>(".brand-mark__dot")];
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    paint(circles, 0);
    if (reduced) {
      return;
    }

    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      paint(circles, ((now - t0) % CYCLE_MS) / CYCLE_MS);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <svg
      ref={svgRef}
      className={["brand-mark", className].filter(Boolean).join(" ")}
      width="32"
      height="32"
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      aria-hidden
    >
      {LAYOUT.map((dot, k) => (
        <circle
          key={k}
          className="brand-mark__dot"
          cx={dot.x}
          cy={dot.y}
          r={dot.r}
          fill={BASE}
          opacity={0.9}
        />
      ))}
    </svg>
  );
}
