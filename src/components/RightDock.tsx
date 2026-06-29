import { useState, type ReactNode } from "react";

import { SidebarCollapseButton } from "./PanelDockContext";

export interface RightDockTab {
  id: string;
  label: string;
  /** Optional adornment shown after the label (e.g. status dot). */
  badge?: ReactNode;
  content: ReactNode;
}

interface RightDockProps {
  tabs: RightDockTab[];
}

export function RightDock({ tabs }: RightDockProps) {
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? "");
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];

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
            onClick={() => setActiveId(tab.id)}
          >
            <span className="right-dock__tab-label">{tab.label}</span>
            {tab.badge}
          </button>
        ))}
      </div>
      <div className="right-dock__pane" role="tabpanel">
        {active?.content}
      </div>
    </div>
  );
}
