import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { GcodeJob } from "../lib/cam/gcode";
import { useI18n } from "../i18n";

interface GcodeViewerModalProps {
  job: GcodeJob;
  onClose: () => void;
}

export function GcodeViewerModal({ job, onClose }: GcodeViewerModalProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => job.gcode.split("\n"), [job.gcode]);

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

  function syncScroll(source: HTMLPreElement | HTMLDivElement) {
    if (codeRef.current && source !== codeRef.current) {
      codeRef.current.scrollTop = source.scrollTop;
    }
    if (gutterRef.current && source !== gutterRef.current) {
      gutterRef.current.scrollTop = source.scrollTop;
    }
  }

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
          <div
            ref={gutterRef}
            className="gcode-viewer__gutter"
            aria-hidden="true"
            onScroll={(event) => syncScroll(event.currentTarget)}
          >
            {lines.map((_, index) => (
              <div key={index} className="gcode-viewer__line-no">
                {index + 1}
              </div>
            ))}
          </div>
          <pre
            ref={codeRef}
            className="gcode-viewer__code"
            tabIndex={0}
            onScroll={(event) => syncScroll(event.currentTarget)}
          >
            {lines.map((line, index) => (
              <code key={index} className="gcode-viewer__line">
                {line || " "}
              </code>
            ))}
          </pre>
        </div>
      </div>
    </div>,
    document.body,
  );
}
