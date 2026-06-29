import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import { buildGcodeSimMap, gcodeLineKind } from "../lib/cam/gcodeSimMap";
import type { GcodeJob } from "../lib/cam/gcode";
import { useI18n } from "../i18n";

export interface GcodeSimMinimapHandle {
  setActiveLine: (line: number) => void;
  reset: () => void;
}

interface GcodeSimMinimapProps {
  job: GcodeJob;
}

type LineKind = ReturnType<typeof gcodeLineKind>;

const KIND_COLORS: Record<LineKind, string> = {
  setup: "#a3e635",
  travel: "#93c5fd",
  engrave: "#dbeafe",
  laser: "#fca5a5",
  other: "#8b95a8",
};

const FONT_SIZE = 11;
const LINE_HEIGHT = 15;
const PAD_Y = 6;
const GUTTER_GAP = 8;
const CODE_GAP = 8;
const FONT = `${FONT_SIZE}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
const SCROLL_PADDING_LINES = 3;

const OPACITY_KEY = "gcodeMinimap.opacity";
const COLLAPSED_KEY = "gcodeMinimap.collapsed";

function readStoredOpacity(): number {
  if (typeof localStorage === "undefined") {
    return 1;
  }
  const raw = Number(localStorage.getItem(OPACITY_KEY));
  return Number.isFinite(raw) && raw >= 0.3 && raw <= 1 ? raw : 1;
}

function readStoredCollapsed(): boolean {
  if (typeof localStorage === "undefined") {
    return false;
  }
  return localStorage.getItem(COLLAPSED_KEY) === "1";
}

function IconChevron({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{
        transform: collapsed ? "rotate(180deg)" : "none",
        transition: "transform 0.15s ease",
      }}
    >
      <path d="m6 15 6-6 6 6" />
    </svg>
  );
}

export const GcodeSimMinimap = memo(
  forwardRef<GcodeSimMinimapHandle, GcodeSimMinimapProps>(function GcodeSimMinimap(
    { job },
    ref,
  ) {
    const { t } = useI18n();
    const bodyRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const metaRef = useRef<HTMLSpanElement>(null);

    const [collapsed, setCollapsed] = useState(readStoredCollapsed);
    const [opacity, setOpacity] = useState(readStoredOpacity);

    const dimsRef = useRef({ cssW: 0, cssH: 0, dpr: 1, gutterW: 0, visible: 1 });
    const activeLineRef = useRef(0);
    const scrollLineRef = useRef(0);
    const rafRef = useRef(0);

    const simMap = useMemo(() => buildGcodeSimMap(job.gcode), [job.gcode]);
    const lineKinds = useMemo(
      () => simMap.lines.map((line) => gcodeLineKind(line)),
      [simMap.lines],
    );
    const lines = simMap.lines;
    const lineCount = lines.length;

    function measure(): void {
      const body = bodyRef.current;
      const view = canvasRef.current;
      if (!body || !view) {
        return;
      }
      const cssW = body.clientWidth;
      const cssH = body.clientHeight;
      if (cssW <= 0 || cssH <= 0) {
        return;
      }
      const dpr = window.devicePixelRatio || 1;
      const ctx = view.getContext("2d");
      if (!ctx) {
        return;
      }
      ctx.font = FONT;
      const charW = ctx.measureText("0").width || FONT_SIZE * 0.6;
      const digits = String(Math.max(1, lineCount)).length;
      const gutterW = Math.ceil(digits * charW) + GUTTER_GAP * 2;
      const visible = Math.max(1, Math.floor((cssH - PAD_Y * 2) / LINE_HEIGHT));
      dimsRef.current = { cssW, cssH, dpr, gutterW, visible };

      view.width = Math.round(cssW * dpr);
      view.height = Math.round(cssH * dpr);
      view.style.width = `${cssW}px`;
      view.style.height = `${cssH}px`;
    }

    function maxScroll(): number {
      return Math.max(0, lineCount - dimsRef.current.visible);
    }

    function ensureVisible(line: number): void {
      const { visible } = dimsRef.current;
      let scroll = scrollLineRef.current;
      const top = scroll + SCROLL_PADDING_LINES;
      const bottom = scroll + visible - SCROLL_PADDING_LINES;
      if (line < top) {
        scroll = line - SCROLL_PADDING_LINES;
      } else if (line > bottom) {
        scroll = line - visible + SCROLL_PADDING_LINES + 1;
      }
      scrollLineRef.current = Math.max(0, Math.min(scroll, maxScroll()));
    }

    function paint(): void {
      rafRef.current = 0;
      const view = canvasRef.current;
      if (!view) {
        return;
      }
      const ctx = view.getContext("2d");
      if (!ctx) {
        return;
      }
      const { cssW, cssH, dpr, gutterW } = dimsRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.font = FONT;
      ctx.textBaseline = "middle";

      const active = Math.max(0, Math.min(activeLineRef.current, lineCount - 1));
      const scroll = scrollLineRef.current;
      const first = Math.floor(scroll);
      const offset = (scroll - first) * LINE_HEIGHT;

      // Gutter background.
      ctx.fillStyle = "rgba(255, 255, 255, 0.03)";
      ctx.fillRect(0, 0, gutterW, cssH);

      const codeX = gutterW + CODE_GAP;
      for (let row = 0; row <= dimsRef.current.visible; row += 1) {
        const i = first + row;
        if (i < 0 || i >= lineCount) {
          continue;
        }
        const y = PAD_Y + row * LINE_HEIGHT - offset + LINE_HEIGHT / 2;
        const top = y - LINE_HEIGHT / 2;
        const done = i < active;
        const current = i === active;

        if (current) {
          ctx.fillStyle = "rgba(255, 68, 102, 0.22)";
          ctx.fillRect(0, top, cssW, LINE_HEIGHT);
          ctx.fillStyle = "rgba(255, 68, 102, 0.9)";
          ctx.fillRect(0, top, 2, LINE_HEIGHT);
        }

        ctx.globalAlpha = done ? 0.5 : 1;

        // Line number.
        ctx.fillStyle = current ? "#ff9fb0" : "#5a6273";
        ctx.textAlign = "right";
        ctx.fillText(String(i + 1), gutterW - GUTTER_GAP, y);

        // Code text.
        ctx.textAlign = "left";
        ctx.fillStyle = current ? "#ffffff" : KIND_COLORS[lineKinds[i]];
        const text = lines[i].length > 0 ? lines[i] : " ";
        ctx.fillText(text, codeX, y, cssW - codeX - 4);
      }
      ctx.globalAlpha = 1;
    }

    function schedulePaint(): void {
      if (rafRef.current) {
        return;
      }
      rafRef.current = requestAnimationFrame(paint);
    }

    function updateMeta(activeLine: number): void {
      if (!metaRef.current) {
        return;
      }
      metaRef.current.textContent = t("gcodeMinimap.currentLine", {
        line: activeLine + 1,
        total: lineCount,
      });
    }

    function setActiveLine(line: number): void {
      const clamped = Math.max(0, Math.min(line, lineCount - 1));
      if (clamped === activeLineRef.current) {
        return;
      }
      activeLineRef.current = clamped;
      ensureVisible(clamped);
      updateMeta(clamped);
      schedulePaint();
    }

    useImperativeHandle(
      ref,
      () => ({
        setActiveLine,
        reset: () => {
          activeLineRef.current = 0;
          scrollLineRef.current = 0;
          updateMeta(0);
          schedulePaint();
        },
      }),
      [lineCount, t],
    );

    useEffect(() => {
      if (collapsed) {
        return;
      }
      measure();
      ensureVisible(activeLineRef.current);
      updateMeta(activeLineRef.current);
      paint();

      const body = bodyRef.current;
      const view = canvasRef.current;
      if (!body || !view) {
        return;
      }

      function onWheel(event: WheelEvent) {
        event.preventDefault();
        const delta = event.deltaY / LINE_HEIGHT;
        scrollLineRef.current = Math.max(
          0,
          Math.min(scrollLineRef.current + delta, maxScroll()),
        );
        schedulePaint();
      }
      view.addEventListener("wheel", onWheel, { passive: false });

      let observer: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => {
          measure();
          ensureVisible(activeLineRef.current);
          paint();
        });
        observer.observe(body);
      }

      return () => {
        view.removeEventListener("wheel", onWheel);
        observer?.disconnect();
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [simMap, lineKinds, collapsed]);

    useEffect(() => {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(OPACITY_KEY, String(opacity));
      }
    }, [opacity]);

    useEffect(() => {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
      }
    }, [collapsed]);

    return (
      <aside
        className={`gcode-minimap${collapsed ? " gcode-minimap--collapsed" : ""}`}
        aria-label={t("gcodeMinimap.title")}
        style={{ "--mm-opacity": collapsed ? 1 : opacity } as CSSProperties}
      >
        <header className="gcode-minimap__header">
          <span className="gcode-minimap__title">{t("gcodeMinimap.title")}</span>
          <div className="gcode-minimap__controls">
            {!collapsed ? (
              <>
                <span ref={metaRef} className="gcode-minimap__meta">
                  {t("gcodeMinimap.currentLine", { line: 1, total: lineCount })}
                </span>
                <input
                  type="range"
                  className="gcode-minimap__opacity"
                  min={0.3}
                  max={1}
                  step={0.05}
                  value={opacity}
                  title={t("gcodeMinimap.opacity")}
                  aria-label={t("gcodeMinimap.opacity")}
                  onChange={(event) => setOpacity(Number(event.target.value))}
                />
              </>
            ) : null}
            <button
              type="button"
              className="gcode-minimap__toggle"
              title={collapsed ? t("gcodeMinimap.expand") : t("gcodeMinimap.collapse")}
              aria-label={collapsed ? t("gcodeMinimap.expand") : t("gcodeMinimap.collapse")}
              onClick={() => setCollapsed((prev) => !prev)}
            >
              <IconChevron collapsed={collapsed} />
            </button>
          </div>
        </header>

        {!collapsed ? (
          <div ref={bodyRef} className="gcode-minimap__body">
            <canvas ref={canvasRef} className="gcode-minimap__canvas" aria-hidden="true" />
          </div>
        ) : null}
      </aside>
    );
  }),
);

GcodeSimMinimap.displayName = "GcodeSimMinimap";
