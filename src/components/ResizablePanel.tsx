import { useCallback, useRef, useState, type ReactNode } from "react";

import { useI18n } from "../i18n";
import { PanelDockProvider, SidebarCollapseButton } from "./PanelDockContext";

const COLLAPSED_WIDTH = 40;

interface ResizablePanelProps {
  side: "left" | "right";
  title: string;
  defaultWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  children: ReactNode;
}

export function ResizablePanel({
  side,
  title,
  defaultWidth = side === "left" ? 300 : 340,
  minWidth = 220,
  maxWidth = 560,
  children,
}: ResizablePanelProps) {
  const { t } = useI18n();
  const [width, setWidth] = useState(defaultWidth);
  const [collapsed, setCollapsed] = useState(false);
  const lastWidthRef = useRef(defaultWidth);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      if (!prev) {
        lastWidthRef.current = width;
        return true;
      }
      setWidth(lastWidthRef.current);
      return false;
    });
  }, [width]);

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

  return (
    <PanelDockProvider value={{ side, collapsed, toggleCollapsed }}>
      <aside
        className={`dock-panel dock-panel--${side} ${collapsed ? "dock-panel--collapsed" : ""}`}
        style={{ width: collapsed ? COLLAPSED_WIDTH : width }}
        aria-label={title}
      >
        {!collapsed ? (
          <>
            <div className="dock-panel__body">{children}</div>
            <div
              className={`dock-resize-handle dock-resize-handle--${side}`}
              onPointerDown={startResize}
              title={t("panels.resize")}
              role="separator"
              aria-orientation="vertical"
              aria-label={t("panels.resizeWidth", { title })}
            />
          </>
        ) : (
          <div className="dock-panel__collapsed">
            <header
              className={`panel-header panel-header--collapsed panel-header--${side}-dock`}
            >
              <SidebarCollapseButton />
            </header>
          </div>
        )}
      </aside>
    </PanelDockProvider>
  );
}
