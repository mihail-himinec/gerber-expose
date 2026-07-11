import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export interface MachineConsoleHandle {
  append: (line: string) => void;
  clear: () => void;
}

interface MachineConsoleProps {
  emptyLabel: string;
  maxLines?: number;
  /** Repaint when terminal panel becomes visible again. */
  visible?: boolean;
}

const FONT =
  '0.72rem ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';
const LINE_HEIGHT = 16.8;
const PAD_X = 12;
const PAD_Y = 10.4;
const BG = "#0a0d12";
const FG = "#a8b4c8";
const MUTED = "#6b7788";

function fitLine(ctx: CanvasRenderingContext2D, line: string, maxWidth: number): string {
  if (line.length <= 8 || ctx.measureText(line).width <= maxWidth) {
    return line;
  }
  // Binary search — avoid O(n) measureText per character on long G-code lines.
  let lo = 1;
  let hi = line.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(`${line.slice(0, mid)}…`).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo < line.length ? `${line.slice(0, lo)}…` : line;
}

/**
 * Canvas G-code / GRBL log — imperative append, rAF batching, ring buffer.
 * Spacer defines scroll height; sticky canvas paints only the visible viewport.
 */
export const MachineConsole = forwardRef<MachineConsoleHandle, MachineConsoleProps>(
  function MachineConsole({ emptyLabel, maxLines = 200, visible = true }, ref) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const spacerRef = useRef<HTMLDivElement>(null);
    const linesRef = useRef<string[]>([]);
    const pendingRef = useRef<string[]>([]);
    const flushRafRef = useRef<number | null>(null);
    const stickBottomRef = useRef(true);
    const emptyLabelRef = useRef(emptyLabel);
    emptyLabelRef.current = emptyLabel;
    const maxLinesRef = useRef(maxLines);
    maxLinesRef.current = maxLines;

    const paint = useRef(() => {
      const wrap = wrapRef.current;
      const canvas = canvasRef.current;
      const spacer = spacerRef.current;
      if (!wrap || !canvas) {
        return;
      }

      const cssWidth = Math.max(wrap.clientWidth, 1);
      const viewportHeight = Math.max(wrap.clientHeight, 72);
      if (wrap.clientWidth === 0 || wrap.clientHeight === 0) {
        return;
      }

      const lines = linesRef.current;
      const contentHeight = Math.max(
        viewportHeight,
        lines.length > 0 ? PAD_Y * 2 + lines.length * LINE_HEIGHT : viewportHeight,
      );
      if (spacer) {
        spacer.style.height = `${contentHeight}px`;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(cssWidth * dpr);
      const pixelHeight = Math.round(viewportHeight * dpr);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${viewportHeight}px`;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, cssWidth, viewportHeight);
      ctx.font = FONT;
      ctx.textBaseline = "top";

      const maxTextWidth = cssWidth - PAD_X * 2;
      const scrollTop = wrap.scrollTop;

      if (lines.length === 0) {
        ctx.fillStyle = MUTED;
        ctx.fillText(emptyLabelRef.current, PAD_X, PAD_Y);
      } else {
        const first = Math.max(0, Math.floor((scrollTop - PAD_Y) / LINE_HEIGHT));
        const visibleCount = Math.ceil(viewportHeight / LINE_HEIGHT) + 2;
        const last = Math.min(lines.length, first + visibleCount);
        ctx.fillStyle = FG;
        for (let i = first; i < last; i += 1) {
          const y = PAD_Y + i * LINE_HEIGHT - scrollTop;
          ctx.fillText(fitLine(ctx, lines[i], maxTextWidth), PAD_X, y);
        }
      }

      if (stickBottomRef.current) {
        wrap.scrollTop = Math.max(0, contentHeight - viewportHeight);
      }
    });

    const flushPending = useRef(() => {
      flushRafRef.current = null;
      const incoming = pendingRef.current;
      if (incoming.length === 0) {
        return;
      }
      pendingRef.current = [];

      const lines = linesRef.current;
      for (const raw of incoming) {
        const text = raw.trimEnd();
        if (text) {
          lines.push(text);
        }
      }
      const limit = maxLinesRef.current;
      if (lines.length > limit) {
        linesRef.current = lines.slice(-limit);
      }

      paint.current();
    });

    const scheduleFlush = useRef(() => {
      if (flushRafRef.current !== null) {
        return;
      }
      flushRafRef.current = requestAnimationFrame(() => flushPending.current());
    });

    useImperativeHandle(ref, () => ({
      append(line: string) {
        pendingRef.current.push(line);
        scheduleFlush.current();
      },
      clear() {
        pendingRef.current = [];
        linesRef.current = [];
        if (flushRafRef.current !== null) {
          cancelAnimationFrame(flushRafRef.current);
          flushRafRef.current = null;
        }
        stickBottomRef.current = true;
        paint.current();
      },
    }));

    useEffect(() => {
      const wrap = wrapRef.current;
      if (!wrap) {
        return;
      }

      const onScroll = () => {
        const nearBottom = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < LINE_HEIGHT * 2;
        stickBottomRef.current = nearBottom;
        paint.current();
      };

      wrap.addEventListener("scroll", onScroll, { passive: true });

      const observer = new ResizeObserver(() => {
        paint.current();
      });
      observer.observe(wrap);

      paint.current();

      return () => {
        wrap.removeEventListener("scroll", onScroll);
        observer.disconnect();
        if (flushRafRef.current !== null) {
          cancelAnimationFrame(flushRafRef.current);
        }
      };
    }, []);

    useEffect(() => {
      if (visible) {
        paint.current();
      }
    }, [visible]);

    return (
      <div
        ref={wrapRef}
        className="machine-console"
        role="log"
        aria-live="polite"
        aria-label={emptyLabel}
      >
        <div ref={spacerRef} className="machine-console__spacer" aria-hidden>
          <canvas ref={canvasRef} className="machine-console__canvas" aria-hidden />
        </div>
      </div>
    );
  },
);
