import { viewModeLabel, type BoardViewMode } from "../lib/viewer/viewMode";

const VIEW_MODES: BoardViewMode[] = ["top", "bottom", "layers"];

interface ViewSideIslandProps {
  viewMode: BoardViewMode;
  onViewModeChange: (mode: BoardViewMode) => void;
}

export function ViewSideIsland({ viewMode, onViewModeChange }: ViewSideIslandProps) {
  return (
    <div className="viewer-island" role="toolbar" aria-label="Режим отображения">
      {VIEW_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          className={viewMode === mode ? "active" : ""}
          onClick={() => onViewModeChange(mode)}
          aria-pressed={viewMode === mode}
        >
          {viewModeLabel(mode)}
        </button>
      ))}
    </div>
  );
}
