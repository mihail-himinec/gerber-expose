import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { GcodeJob } from "../lib/cam/gcode";
import { useI18n } from "../i18n";

interface GcodeViewerModalProps {
  job: GcodeJob;
  onClose: () => void;
}

const FONT =
  "0.78rem / 1.45 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
const PAD_Y = 0.85 * 16; // matches .gcode-viewer__* padding

/**
 * Fast G-code viewer: one text node for the body (no per-line React nodes) and a
 * canvas gutter that only paints visible line numbers. Hatch jobs can be 10⁵+ lines.
 */
export function GcodeViewerModal({ job, onClose }: GcodeViewerModalProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef(0);

  const lineCount = useMemo(() => {
    if (job.lineCount > 0) {
      return job.lineCount;
    }
    // split keeps a trailing empty line when gcode ends with \n — match previous UI.
    return job.gcode.length === 0 ? 1 : job.gcode.split("\n").length;
  }, [job.gcode, job.lineCount]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function paintGutter(): void {
    rafRef.current = 0;
    const code = codeRef.current;
    const gutter = gutterRef.current;
    if (!code || !gutter) {
      return;
    }

    const cssH = code.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const ctx = gutter.getContext("2d");
    if (!ctx || cssH <= 0) {
      return;
    }

    ctx.font = FONT;
    const metrics = ctx.measureText(String(lineCount));
    const digitW = Math.ceil(metrics.width);
    const cssW = Math.max(40, digitW + 24);
    if (gutter.width !== Math.round(cssW * dpr) || gutter.height !== Math.round(cssH * dpr)) {
      gutter.width = Math.round(cssW * dpr);
      gutter.height = Math.round(cssH * dpr);
      gutter.style.width = `${cssW}px`;
      gutter.style.height = `${cssH}px`;
    }

    const lineHeight = (() => {
      const sample = window.getComputedStyle(code).lineHeight;
      const parsed = Number.parseFloat(sample);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 16 * 1.45;
    })();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.font = FONT;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillStyle = "rgba(255,255,255,0.02)";
    ctx.fillRect(0, 0, cssW, cssH);

    const scrollTop = code.scrollTop;
    const first = Math.max(0, Math.floor((scrollTop - PAD_Y) / lineHeight));
    const visible = Math.ceil(cssH / lineHeight) + 2;
    const last = Math.min(lineCount - 1, first + visible);

    ctx.fillStyle = getComputedStyle(gutter).color || "#6b7280";
    for (let i = first; i <= last; i += 1) {
      const y = PAD_Y + i * lineHeight - scrollTop;
      ctx.fillText(String(i + 1), cssW - 10, y);
    }
  }

  function scheduleGutter(): void {
    if (rafRef.current) {
      return;
    }
    rafRef.current = requestAnimationFrame(paintGutter);
  }

  useEffect(() => {
    scheduleGutter();
    const code = codeRef.current;
    if (!code) {
      return;
    }
    const onScroll = () => scheduleGutter();
    code.addEventListener("scroll", onScroll, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => scheduleGutter());
      observer.observe(code);
    }
    return () => {
      code.removeEventListener("scroll", onScroll);
      observer?.disconnect();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineCount, job.gcode]);

  async function handleCopy() {
    await navigator.clipboard.writeText(job.gcode);
    setCopied(true);
  }

  return createPortal(
    <div className="gcode-modal" role="dialog" aria-modal="true" aria-labelledby="gcode-modal-title">
      <div className="gcode-modal__backdrop" onClick={onClose} />
      <div className="gcode-modal__panel gcode-viewer-modal">
        <header className="gcode-modal__header">
          <div className="gcode-modal__title-wrap">
            <h2 id="gcode-modal-title">{t("gcodeViewer.title")}</h2>
            <span className="gcode-modal__meta">
              {t("gcodeViewer.meta", {
                lines: job.lineCount,
                segments: job.segmentCount,
                chains: job.chainCount,
              })}
            </span>
          </div>
          <div className="gcode-modal__actions">
            <button type="button" onClick={() => void handleCopy()}>
              {copied ? t("gcodeViewer.copied") : t("gcodeViewer.copy")}
            </button>
            <button type="button" className="gcode-modal__close" onClick={onClose}>
              {t("gcodeViewer.close")}
            </button>
          </div>
        </header>

        <div className="gcode-viewer">
          <canvas ref={gutterRef} className="gcode-viewer__gutter" aria-hidden="true" />
          <pre ref={codeRef} className="gcode-viewer__code" tabIndex={0}>
            {job.gcode}
          </pre>
        </div>
      </div>
    </div>,
    document.body,
  );
}
