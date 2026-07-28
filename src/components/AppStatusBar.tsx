import { formatCoord, type DisplayUnit, unitLabel } from "../lib/viewer/units";
import type { WorkspaceMode } from "../lib/ui/panelPrefs";
import { useI18n } from "../i18n";

interface AppStatusBarProps {
  unit: DisplayUnit;
  cursor: { x: number; y: number } | null;
  zoom: number;
  message: string;
  machineLine?: string | null;
  workspaceMode?: WorkspaceMode;
  hasProject?: boolean;
}

export function AppStatusBar({
  unit,
  cursor,
  zoom,
  message,
  machineLine = null,
  workspaceMode = "path",
  hasProject = false,
}: AppStatusBarProps) {
  const { t } = useI18n();
  const suffix = unitLabel(unit);
  const showViewerStats = hasProject;

  return (
    <footer className={`app-statusbar app-statusbar--${workspaceMode}`}>
      <span className="app-statusbar-coords">
        {showViewerStats ? (
          <>
            X: {cursor ? formatCoord(cursor.x, unit) : "0.000"} {suffix} · Y:{" "}
            {cursor ? formatCoord(cursor.y, unit) : "0.000"} {suffix}
          </>
        ) : machineLine ? (
          <span className="app-statusbar-machine app-statusbar-machine--lead">{machineLine}</span>
        ) : (
          t(`tabs.${workspaceMode}`)
        )}
      </span>
      <span className="app-statusbar-message">{message}</span>
      <span className="app-statusbar-trailing">
        {showViewerStats && machineLine ? (
          <span className="app-statusbar-machine">{machineLine}</span>
        ) : null}
        {showViewerStats ? (
          <span className="app-statusbar-zoom">{t("status.zoom", { zoom: Math.round(zoom) })}</span>
        ) : null}
      </span>
    </footer>
  );
}
