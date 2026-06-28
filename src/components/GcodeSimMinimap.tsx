import { forwardRef, memo, useImperativeHandle, useMemo, useRef, type MutableRefObject } from "react";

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

interface GcodeMinimapLinesProps {
  lines: string[];
  lineKinds: ReturnType<typeof gcodeLineKind>[];
  lineNoRefs: MutableRefObject<Array<HTMLDivElement | null>>;
  lineRefs: MutableRefObject<Array<HTMLDivElement | null>>;
}

const GcodeMinimapLines = memo(function GcodeMinimapLines({
  lines,
  lineKinds,
  lineNoRefs,
  lineRefs,
}: GcodeMinimapLinesProps) {
  return (
    <>
      <div className="gcode-minimap__gutter" aria-hidden="true">
        {lines.map((_, index) => (
          <div
            key={index}
            ref={(element) => {
              lineNoRefs.current[index] = element;
            }}
            className="gcode-minimap__line-no"
          >
            {index + 1}
          </div>
        ))}
      </div>

      <div className="gcode-minimap__code">
        {lines.map((line, index) => (
          <div
            key={index}
            ref={(element) => {
              lineRefs.current[index] = element;
            }}
            className={`gcode-minimap__line gcode-minimap__line--${lineKinds[index]} gcode-minimap__line--pending`}
          >
            {line || " "}
          </div>
        ))}
      </div>
    </>
  );
});

function applyLineState(
  index: number,
  activeLine: number,
  lineKind: ReturnType<typeof gcodeLineKind>,
  lineNoEl: HTMLDivElement | null,
  lineEl: HTMLDivElement | null,
): void {
  const done = index < activeLine;
  const current = index === activeLine;

  if (lineNoEl) {
    lineNoEl.className = `gcode-minimap__line-no${current ? " gcode-minimap__line-no--current" : ""}${done ? " gcode-minimap__line-no--done" : ""}`;
  }
  if (lineEl) {
    const state = done ? "done" : current ? "current" : "pending";
    lineEl.className = `gcode-minimap__line gcode-minimap__line--${lineKind} gcode-minimap__line--${state}`;
  }
}

export const GcodeSimMinimap = memo(
  forwardRef<GcodeSimMinimapHandle, GcodeSimMinimapProps>(function GcodeSimMinimap(
    { job },
    ref,
  ) {
    const { t } = useI18n();
    const scrollRef = useRef<HTMLDivElement>(null);
    const metaRef = useRef<HTMLSpanElement>(null);
    const lineNoRefs = useRef<Array<HTMLDivElement | null>>([]);
    const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
    const prevActiveLineRef = useRef(-1);
    const simMap = useMemo(() => buildGcodeSimMap(job.gcode), [job.gcode]);
    const lineKinds = useMemo(
      () => simMap.lines.map((line) => gcodeLineKind(line)),
      [simMap.lines],
    );

    function updateMeta(activeLine: number): void {
      if (!metaRef.current) {
        return;
      }
      metaRef.current.textContent = t("gcodeMinimap.currentLine", {
        line: activeLine + 1,
        total: simMap.lines.length,
      });
    }

    function scrollToLine(activeLine: number): void {
      requestAnimationFrame(() => {
        const row = lineRefs.current[activeLine];
        const container = scrollRef.current;
        if (!row || !container) {
          return;
        }

        const rowTop = row.offsetTop;
        const rowBottom = rowTop + row.offsetHeight;
        const viewTop = container.scrollTop;
        const viewBottom = viewTop + container.clientHeight;
        const padding = 48;

        if (rowTop < viewTop + padding) {
          container.scrollTop = Math.max(0, rowTop - padding);
        } else if (rowBottom > viewBottom - padding) {
          container.scrollTop = rowBottom - container.clientHeight + padding;
        }
      });
    }

    function paintActiveLine(activeLine: number): void {
      const prev = prevActiveLineRef.current;
      if (prev === activeLine) {
        return;
      }

      const clamped = Math.max(0, Math.min(activeLine, simMap.lines.length - 1));

      if (prev < 0 || clamped < prev) {
        for (let index = 0; index < simMap.lines.length; index += 1) {
          applyLineState(
            index,
            clamped,
            lineKinds[index],
            lineNoRefs.current[index],
            lineRefs.current[index],
          );
        }
      } else {
        for (let index = prev; index <= clamped; index += 1) {
          applyLineState(
            index,
            clamped,
            lineKinds[index],
            lineNoRefs.current[index],
            lineRefs.current[index],
          );
        }
      }

      prevActiveLineRef.current = clamped;
      updateMeta(clamped);
      scrollToLine(clamped);
    }

    useImperativeHandle(
      ref,
      () => ({
        setActiveLine: paintActiveLine,
        reset: () => {
          prevActiveLineRef.current = -1;
          paintActiveLine(0);
        },
      }),
      [lineKinds, simMap.lines.length, t],
    );

    return (
      <aside className="gcode-minimap" aria-label={t("gcodeMinimap.title")}>
        <header className="gcode-minimap__header">
          <span className="gcode-minimap__title">{t("gcodeMinimap.title")}</span>
          <span ref={metaRef} className="gcode-minimap__meta">
            {t("gcodeMinimap.currentLine", { line: 1, total: simMap.lines.length })}
          </span>
        </header>

        <div ref={scrollRef} className="gcode-minimap__body">
          <GcodeMinimapLines
            lines={simMap.lines}
            lineKinds={lineKinds}
            lineNoRefs={lineNoRefs}
            lineRefs={lineRefs}
          />
        </div>
      </aside>
    );
  }),
);

GcodeSimMinimap.displayName = "GcodeSimMinimap";
