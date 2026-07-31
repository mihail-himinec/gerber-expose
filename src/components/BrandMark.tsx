import { useEffect, useRef } from "react";

/**
 * Toolbar mark: 5×5 fisheye grid. Between star flashes, random dots
 * twinkle by band — white (top), blue (middle), red (bottom).
 */

const N = 5;
const VIEW = 32;
const CENTER = VIEW / 2;

/** Quiet stretch between flashes. */
const IDLE_MS = 3200;
/** Expand + hold + fade of the star. */
const FLASH_MS = 780;
const CYCLE_MS = IDLE_MS + FLASH_MS;

const STAR_ACCENTS = ["#5BA8FF", "#FF4FA3", "#B4E000", "#FF5C5C"] as const;
const BASE = "rgb(156, 164, 176)";
const SPARK_TOP = "#F4F7FB";
const SPARK_MID = "#5BA8FF";
const SPARK_BOT = "#FF5C5C";

/** Plus / four-ray star: center → arms → tips. */
const STAR: { col: number; row: number; ring: number }[] = [
  { col: 2, row: 2, ring: 0 },
  { col: 2, row: 1, ring: 1 },
  { col: 2, row: 3, ring: 1 },
  { col: 1, row: 2, ring: 1 },
  { col: 3, row: 2, ring: 1 },
  { col: 2, row: 0, ring: 2 },
  { col: 2, row: 4, ring: 2 },
  { col: 0, row: 2, ring: 2 },
  { col: 4, row: 2, ring: 2 },
];

const STAR_BY_CELL = new Map(STAR.map((s) => [s.row * N + s.col, s.ring]));

type Sparkle = { cell: number; born: number; life: number };

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function layout(c: number, r: number): { x: number; y: number; r: number; d: number; row: number } {
  const nx = (c - (N - 1) / 2) / ((N - 1) / 2);
  const ny = (r - (N - 1) / 2) / ((N - 1) / 2);
  const d = Math.min(1, Math.hypot(nx, ny));
  const pull = 1 - 0.22 * d * d;
  const span = 11;
  return {
    x: CENTER + nx * span * pull,
    y: CENTER + ny * span * pull,
    r: lerp(1.55, 2.4, 1 - d * 0.7),
    d,
    row: r,
  };
}

const LAYOUT = Array.from({ length: N * N }, (_, k) => layout(k % N, Math.floor(k / N)));

/** Idle gray opacity: solid at center, fades toward the rim. */
function baseOpacity(d: number): number {
  return lerp(0.92, 0.22, d * d);
}

function zoneColor(row: number): string {
  if (row <= 1) {
    return SPARK_TOP;
  }
  if (row >= 3) {
    return SPARK_BOT;
  }
  return SPARK_MID;
}

/** Intensity 0..1 for a star ring during flash local time 0..1. */
function ringFlash(local: number, ring: number): number {
  const start = ring * 0.16;
  const peak = start + 0.1;
  const end = start + 0.5;
  if (local <= start || local >= end) {
    return 0;
  }
  if (local < peak) {
    return ease((local - start) / Math.max(peak - start, 1e-6));
  }
  return 1 - ease((local - peak) / Math.max(end - peak, 1e-6));
}

/** Triangle envelope 0→1→0 over a sparkle lifetime. */
function sparkleStrength(age: number, life: number): number {
  if (life <= 0 || age < 0 || age >= life) {
    return 0;
  }
  const u = age / life;
  const peak = 0.35;
  if (u < peak) {
    return ease(u / peak);
  }
  return 1 - ease((u - peak) / (1 - peak));
}

function paint(
  circles: SVGCircleElement[],
  elapsedMs: number,
  sparkles: readonly Sparkle[],
): void {
  if (circles.length === 0) {
    return;
  }

  const cycle = ((elapsedMs % CYCLE_MS) + CYCLE_MS) % CYCLE_MS;
  const flashIndex = Math.floor(elapsedMs / CYCLE_MS);
  const accent =
    STAR_ACCENTS[((flashIndex % STAR_ACCENTS.length) + STAR_ACCENTS.length) % STAR_ACCENTS.length];
  const inFlash = cycle >= IDLE_MS;
  const flashT = inFlash ? (cycle - IDLE_MS) / FLASH_MS : 0;

  const sparkMax = new Float64Array(circles.length);
  if (!inFlash) {
    for (const spark of sparkles) {
      const s = sparkleStrength(elapsedMs - spark.born, spark.life);
      if (s > sparkMax[spark.cell]) {
        sparkMax[spark.cell] = s;
      }
    }
  }

  for (let k = 0; k < circles.length; k += 1) {
    const base = LAYOUT[k];
    const el = circles[k];
    if (!base || !el) {
      continue;
    }

    const ring = STAR_BY_CELL.get(k);
    const flash = ring != null && inFlash ? ringFlash(flashT, ring) : 0;

    if (flash > 0.01) {
      el.setAttribute("fill", accent);
      el.setAttribute("opacity", lerp(0.35, 1, flash).toFixed(3));
      el.setAttribute("r", (base.r * lerp(1, ring === 0 ? 1.45 : 1.28, flash)).toFixed(3));
      continue;
    }

    const spark = sparkMax[k] ?? 0;
    if (spark > 0.01) {
      el.setAttribute("fill", zoneColor(base.row));
      el.setAttribute("opacity", lerp(baseOpacity(base.d), 1, spark).toFixed(3));
      el.setAttribute("r", (base.r * lerp(1, 1.22, spark)).toFixed(3));
      continue;
    }

    // Dim the field slightly while the star is up so the rays read clearer.
    const idle = baseOpacity(base.d);
    const fieldMul = inFlash ? lerp(1, 0.4, Math.min(1, flashT * 2.2)) : 1;
    el.setAttribute("fill", BASE);
    el.setAttribute("opacity", (idle * fieldMul).toFixed(3));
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
    if (reduced) {
      paint(circles, IDLE_MS + FLASH_MS * 0.35, []);
      return;
    }

    const sparkles: Sparkle[] = [];
    let nextSpawn = 280 + Math.random() * 420;
    let raf = 0;
    const t0 = performance.now();

    const tick = (now: number) => {
      const elapsed = now - t0;
      const cycle = ((elapsed % CYCLE_MS) + CYCLE_MS) % CYCLE_MS;
      const inFlash = cycle >= IDLE_MS;

      // Drop finished sparkles; pause spawning during the star flash.
      for (let i = sparkles.length - 1; i >= 0; i -= 1) {
        if (elapsed - sparkles[i].born >= sparkles[i].life) {
          sparkles.splice(i, 1);
        }
      }

      if (!inFlash && elapsed >= nextSpawn) {
        const cell = Math.floor(Math.random() * (N * N));
        sparkles.push({
          cell,
          born: elapsed,
          life: 380 + Math.random() * 420,
        });
        // Occasionally a second nearby blink for a denser idle.
        if (Math.random() < 0.35) {
          sparkles.push({
            cell: Math.floor(Math.random() * (N * N)),
            born: elapsed + 40 + Math.random() * 90,
            life: 320 + Math.random() * 360,
          });
        }
        nextSpawn = elapsed + 160 + Math.random() * 380;
      }

      // After a flash, wait a beat before twinkles resume.
      if (inFlash) {
        nextSpawn = Math.max(nextSpawn, elapsed + (CYCLE_MS - cycle) + 120 + Math.random() * 200);
      }

      paint(circles, elapsed, sparkles);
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
          opacity={baseOpacity(dot.d)}
        />
      ))}
    </svg>
  );
}
