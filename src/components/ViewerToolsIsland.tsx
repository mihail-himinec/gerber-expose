import { useI18n } from "../i18n";

export type ViewerTool = "select" | "pan" | "measure-distance" | "measure-angle";

interface ViewerToolsIslandProps {
  activeTool: ViewerTool;
  onToolChange: (tool: ViewerTool) => void;
  onFitView: () => void;
  onResetView: () => void;
  flipHorizontal: boolean;
  onFlipHorizontalChange: (flip: boolean) => void;
}

export function ViewerToolsIsland({
  activeTool,
  onToolChange,
  onFitView,
  onResetView,
  flipHorizontal,
  onFlipHorizontalChange,
}: ViewerToolsIslandProps) {
  const { t } = useI18n();

  return (
    <div className="viewer-island viewer-island--tools" role="toolbar" aria-label={t("viewer.toolbar")}>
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

      <span className="viewer-island__sep" aria-hidden />

      <button
        type="button"
        className={`viewer-island__icon-btn ${activeTool === "select" ? "active" : ""}`}
        onClick={() => onToolChange("select")}
        disabled
        title={t("viewer.select")}
        aria-label={t("viewer.select")}
      >
        <IconPointer />
      </button>
      <button
        type="button"
        className={`viewer-island__icon-btn ${activeTool === "pan" ? "active" : ""}`}
        onClick={() => onToolChange("pan")}
        title={t("viewer.pan")}
        aria-label={t("viewer.pan")}
      >
        <IconMove />
      </button>
      <button
        type="button"
        className={`viewer-island__icon-btn ${activeTool === "measure-distance" ? "active" : ""}`}
        onClick={() => onToolChange("measure-distance")}
        disabled
        title={t("viewer.measureDistance")}
        aria-label={t("viewer.measureDistance")}
      >
        <IconRuler />
      </button>
      <button
        type="button"
        className={`viewer-island__icon-btn ${activeTool === "measure-angle" ? "active" : ""}`}
        onClick={() => onToolChange("measure-angle")}
        disabled
        title={t("viewer.measureAngle")}
        aria-label={t("viewer.measureAngle")}
      >
        <IconTriangle />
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

function IconPointer() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z" />
    </svg>
  );
}

function IconMove() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12 2v20" />
      <path d="m15 19-3 3-3-3" />
      <path d="m19 9 3 3-3 3" />
      <path d="M2 12h20" />
      <path d="m5 9-3 3 3 3" />
      <path d="m9 5 3-3 3 3" />
    </svg>
  );
}

function IconRuler() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z" />
      <path d="m14.5 12.5 2-2" />
      <path d="m11.5 9.5 2-2" />
      <path d="m8.5 6.5 2-2" />
      <path d="m17.5 15.5 2-2" />
    </svg>
  );
}

function IconTriangle() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M13.73 4a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
    </svg>
  );
}
