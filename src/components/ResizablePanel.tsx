import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { useI18n } from "../i18n";

const COLLAPSED_WIDTH = 40;

interface ResizablePanelProps {
  side: "left" | "right";
  title: string;
  defaultWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  collapsed: boolean;
  /** Fully remove from layout while keeping children mounted. */
  hidden?: boolean;
  /** Expand when the collapsed rail is clicked. */
  onExpand?: () => void;
  children: ReactNode;
}

export function ResizablePanel({
  side,
  title,
  defaultWidth = side === "left" ? 300 : 340,
  minWidth = 220,
  maxWidth = 560,
  collapsed,
  hidden = false,
  onExpand,
  children,
}: ResizablePanelProps) {
  const { t } = useI18n();
  const [width, setWidth] = useState(defaultWidth);
  const lastWidthRef = useRef(defaultWidth);
  const wasCollapsedRef = useRef(collapsed);

  useEffect(() => {
    if (!wasCollapsedRef.current && collapsed) {
      lastWidthRef.current = width;
    }
    if (wasCollapsedRef.current && !collapsed) {
      setWidth(lastWidthRef.current);
    }
    wasCollapsedRef.current = collapsed;
  }, [collapsed, width]);

  const startResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (collapsed) {
        return;
      }

      event.preventDefault();
      const startX = event.clientX;
      const startWidth = width;
      const cap = Math.min(maxWidth, window.innerWidth * 0.45);

      function clamp(value: number) {
        return Math.min(cap, Math.max(minWidth, value));
      }

      function onMove(moveEvent: PointerEvent) {
        const delta = side === "left" ? moveEvent.clientX - startX : startX - moveEvent.clientX;
        const next = clamp(startWidth + delta);
        setWidth(next);
        lastWidthRef.current = next;
      }

      function onUp() {
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      }

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [collapsed, width, side, minWidth, maxWidth],
  );

  const effectivelyCollapsed = collapsed && !hidden;

  return (
    <aside
      className={`dock-panel dock-panel--${side}${
        effectivelyCollapsed ? " dock-panel--collapsed" : ""
      }${hidden ? " dock-panel--hidden" : ""}`}
      style={{ width: hidden ? 0 : effectivelyCollapsed ? COLLAPSED_WIDTH : width }}
      aria-label={title}
      aria-hidden={hidden || undefined}
      hidden={hidden || undefined}
    >
      <div className="dock-panel__body" hidden={hidden || effectivelyCollapsed}>
        {children}
      </div>
      {hidden ? null : effectivelyCollapsed ? (
        <button
          type="button"
          className="dock-panel__collapsed"
          onClick={onExpand}
          aria-expanded={false}
          aria-label={title}
          title={title}
        >
          <span className="dock-panel__collapsed-label">{title}</span>
        </button>
      ) : (
        <div
          className={`dock-resize-handle dock-resize-handle--${side}`}
          onPointerDown={startResize}
          title={t("panels.resize")}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("panels.resizeWidth", { title })}
        />
      )}
    </aside>
  );
}
