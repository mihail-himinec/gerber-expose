import { viewModeLabel, type BoardViewMode } from "../lib/viewer/viewMode";
import { useI18n } from "../i18n";

const VIEW_MODES: BoardViewMode[] = ["top", "bottom", "layers"];

interface ViewSideIslandProps {
  viewMode: BoardViewMode;
  onViewModeChange: (mode: BoardViewMode) => void;
}

export function ViewSideIsland({ viewMode, onViewModeChange }: ViewSideIslandProps) {
  const { t } = useI18n();

  return (
    <div className="viewer-island" role="toolbar" aria-label={t("viewMode.toolbar")}>
      {VIEW_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          className={viewMode === mode ? "active" : ""}
          onClick={() => onViewModeChange(mode)}
          aria-pressed={viewMode === mode}
        >
          {viewModeLabel(mode, t)}
        </button>
      ))}
    </div>
  );
}
