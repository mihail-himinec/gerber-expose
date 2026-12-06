import { useI18n } from "../i18n";
import { usePanelPref, type ViewerSceneMode } from "../lib/ui/panelPrefs";

export type ViewerTool = "select" | "pan" | "measure-distance" | "measure-angle";

interface ViewerToolsIslandProps {
  onFitView: () => void;
  onResetView: () => void;
  flipHorizontal: boolean;
  onFlipHorizontalChange: (flip: boolean) => void;
}

export function ViewerToolsIsland({
  onFitView,
  onResetView,
  flipHorizontal,
  onFlipHorizontalChange,
}: ViewerToolsIslandProps) {
  const { t } = useI18n();
  const [sceneMode, setSceneMode] = usePanelPref("viewerSceneMode");

  return (
    <div className="viewer-island viewer-island--tools" role="toolbar" aria-label={t("viewer.toolbar")}>
      <div className="viewer-island__scene-modes" role="group" aria-label={t("viewer.sceneMode")}>
        {(["2d", "3d"] as ViewerSceneMode[]).map((mode) => (
          <button
            key={mode}
            type="button"
            className={`viewer-island__scene-btn${sceneMode === mode ? " active" : ""}`}
            aria-pressed={sceneMode === mode}
            title={t(mode === "2d" ? "viewer.scene2d" : "viewer.scene3d")}
            aria-label={t(mode === "2d" ? "viewer.scene2d" : "viewer.scene3d")}
            onClick={() => setSceneMode(mode)}
          >
            {t(mode === "2d" ? "viewer.scene2d" : "viewer.scene3d")}
          </button>
        ))}
      </div>
      <span className="viewer-island__sep" aria-hidden />
      <button
        type="button"
        className="viewer-island__icon-btn"
        onClick={onFitView}
        title={t("viewer.fitView")}
        aria-label={t("viewer.fitView")}
      >
        <IconMaximize />
      </button>
      <button
        type="button"
        className="viewer-island__icon-btn"
        onClick={onResetView}
        title={t("viewer.resetView")}
        aria-label={t("viewer.resetView")}
      >
        <IconRotateCcw />
      </button>
      <button
        type="button"
        className={`viewer-island__icon-btn ${flipHorizontal ? "active" : ""}`}
        onClick={() => onFlipHorizontalChange(!flipHorizontal)}
        title={t("viewer.flipHorizontal")}
        aria-label={t("viewer.flipHorizontal")}
        aria-pressed={flipHorizontal}
      >
        <IconFlipHorizontal />
      </button>
    </div>
  );
}

function IconMaximize() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M8 3H5a2 2 0 0 0-2 2v3" />
      <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
      <path d="M3 16v3a2 2 0 0 0 2 2h3" />
      <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

function IconRotateCcw() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function IconFlipHorizontal() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12 3v18" />
      <path d="m16 7 4 5-4 5" />
      <path d="m8 7-4 5 4 5" />
    </svg>
  );
}
