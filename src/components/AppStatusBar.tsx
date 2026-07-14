import { formatCoord, type DisplayUnit, unitLabel } from "../lib/viewer/units";
import { useI18n } from "../i18n";
import type { AppTab } from "./AppToolbar";

interface AppStatusBarProps {
  unit: DisplayUnit;
  cursor: { x: number; y: number } | null;
  zoom: number;
  message: string;
  machineLine?: string | null;
  appTab?: AppTab;
  hasProject?: boolean;
}

export function AppStatusBar({
  unit,
  cursor,
  zoom,
  message,
  machineLine = null,
  appTab = "prepare",
  hasProject = false,
}: AppStatusBarProps) {
  const { t } = useI18n();
  const suffix = unitLabel(unit);
  const showViewerStats = hasProject && appTab === "prepare";

  return (
    <footer className={`app-statusbar app-statusbar--${appTab}`}>
      <span className="app-statusbar-coords">
        {showViewerStats ? (
          <>
            X: {cursor ? formatCoord(cursor.x, unit) : "0.000"} {suffix} · Y:{" "}
            {cursor ? formatCoord(cursor.y, unit) : "0.000"} {suffix}
          </>
        ) : machineLine ? (
          <span className="app-statusbar-machine app-statusbar-machine--lead">{machineLine}</span>
        ) : (
          t(`tabs.${appTab}`)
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
