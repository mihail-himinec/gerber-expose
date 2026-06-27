import { createContext, useContext, type ReactNode } from "react";

import { useI18n } from "../i18n";

export interface PanelDockContextValue {
  side: "left" | "right";
  collapsed: boolean;
  toggleCollapsed: () => void;
}

const PanelDockContext = createContext<PanelDockContextValue | null>(null);

export function PanelDockProvider({
  value,
  children,
}: {
  value: PanelDockContextValue;
  children: ReactNode;
}) {
  return <PanelDockContext.Provider value={value}>{children}</PanelDockContext.Provider>;
}

export function usePanelDock() {
  return useContext(PanelDockContext);
}

export function SidebarCollapseButton() {
  const dock = usePanelDock();
  const { t } = useI18n();
  if (!dock) {
    return null;
  }

  const { side, collapsed, toggleCollapsed } = dock;
  const label = collapsed
    ? side === "left"
      ? t("panels.showLayers")
      : t("panels.showProperties")
    : side === "left"
      ? t("panels.hideLayers")
      : t("panels.hideProperties");

  return (
    <button
      type="button"
      className="sidebar-collapse-btn"
      onClick={toggleCollapsed}
      title={label}
      aria-label={label}
      aria-expanded={!collapsed}
    >
      <SidebarIcon side={side} collapsed={collapsed} />
    </button>
  );
}

function SidebarIcon({ side, collapsed }: { side: "left" | "right"; collapsed: boolean }) {
  const mirror = side === "right";
  const showSidebar = collapsed;

  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
      style={mirror ? { transform: "scaleX(-1)" } : undefined}
    >
      {showSidebar ? (
        <>
          <rect x="2.5" y="3" width="11" height="10" rx="2" stroke="currentColor" strokeWidth="1.25" />
          <rect x="2.5" y="3" width="4.5" height="10" rx="2" fill="currentColor" opacity="0.45" />
          <path
            d="M8.5 8H12.5M12.5 8L10.5 6.25M12.5 8L10.5 9.75"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <rect x="2.5" y="3" width="11" height="10" rx="2" stroke="currentColor" strokeWidth="1.25" />
          <rect x="2.5" y="3" width="4.5" height="10" rx="2" fill="currentColor" opacity="0.45" />
          <path
            d="M7 8H3M3 8L5 6.25M3 8L5 9.75"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
}
