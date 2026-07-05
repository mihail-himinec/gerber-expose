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
  if (ctx.measureText(line).width <= maxWidth) {
    return line;
  }
  let trimmed = line;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

/**
 * Canvas G-code / GRBL log — imperative append, rAF batching, ring buffer.
 * Avoids React re-renders and DOM text reflow during high-rate streaming.
 */
export const MachineConsole = forwardRef<MachineConsoleHandle, MachineConsoleProps>(
  function MachineConsole({ emptyLabel, maxLines = 500, visible = true }, ref) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const linesRef = useRef<string[]>([]);
    const pendingRef = useRef<string[]>([]);
    const flushRafRef = useRef<number | null>(null);
    const stickBottomRef = useRef(true);
    const emptyLabelRef = useRef(emptyLabel);
    emptyLabelRef.current = emptyLabel;

    const paint = useRef(() => {
      const wrap = wrapRef.current;
      const canvas = canvasRef.current;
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

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(contentHeight * dpr);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${contentHeight}px`;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, cssWidth, contentHeight);
      ctx.font = FONT;
      ctx.textBaseline = "top";

      const maxTextWidth = cssWidth - PAD_X * 2;

      if (lines.length === 0) {
        ctx.fillStyle = MUTED;
        ctx.fillText(emptyLabelRef.current, PAD_X, PAD_Y);
      } else {
        ctx.fillStyle = FG;
        for (let i = 0; i < lines.length; i += 1) {
          ctx.fillText(fitLine(ctx, lines[i], maxTextWidth), PAD_X, PAD_Y + i * LINE_HEIGHT);
        }
      }

      if (stickBottomRef.current) {
        wrap.scrollTop = wrap.scrollHeight;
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
      if (lines.length > maxLines) {
        linesRef.current = lines.slice(-maxLines);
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
    }, [maxLines]);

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
        <canvas ref={canvasRef} className="machine-console__canvas" aria-hidden />
      </div>
    );
  },
);
