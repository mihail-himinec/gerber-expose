import { useState, type ReactNode } from "react";

import { SidebarCollapseButton } from "./PanelDockContext";

export interface RightDockTab {
  id: string;
  label: string;
  /** Optional adornment shown after the label (e.g. status dot). */
  badge?: ReactNode;
  content: ReactNode;
  /**
   * Keep the tab content mounted even when inactive (hidden via CSS). Used for
   * operation tabs so their CAM state and live machine connections persist
   * across tab switches.
   */
  keepMounted?: boolean;
}

interface RightDockProps {
  tabs: RightDockTab[];
  /** Controlled active tab id. Falls back to internal state when omitted. */
  activeId?: string;
  onActiveChange?: (id: string) => void;
}

export function RightDock({ tabs, activeId, onActiveChange }: RightDockProps) {
  const [internalId, setInternalId] = useState(tabs[0]?.id ?? "");
  const currentId = activeId ?? internalId;
  const active = tabs.find((tab) => tab.id === currentId) ?? tabs[0];

  const selectTab = (id: string) => {
    setInternalId(id);
    onActiveChange?.(id);
  };

  return (
    <div className="right-dock">
      <div className="right-dock__tabs" role="tablist">
        <SidebarCollapseButton />
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active?.id === tab.id}
            className={`right-dock__tab${active?.id === tab.id ? " right-dock__tab--active" : ""}`}
            onClick={() => selectTab(tab.id)}
          >
            <span className="right-dock__tab-label">{tab.label}</span>
            {tab.badge}
          </button>
        ))}
      </div>
      <div className="right-dock__pane" role="tabpanel">
        {tabs.map((tab) => {
          const isActive = active?.id === tab.id;
          if (!isActive && !tab.keepMounted) {
            return null;
          }
          return (
            <div key={tab.id} hidden={!isActive} className="right-dock__tab-content">
              {tab.content}
            </div>
          );
        })}
      </div>
    </div>
  );
}
