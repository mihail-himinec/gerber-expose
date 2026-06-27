import { formatCoord, type DisplayUnit, unitLabel } from "../lib/viewer/units";
import { useI18n } from "../i18n";

interface AppStatusBarProps {
  unit: DisplayUnit;
  cursor: { x: number; y: number } | null;
  zoom: number;
  message: string;
  machineLine?: string | null;
}

export function AppStatusBar({ unit, cursor, zoom, message, machineLine = null }: AppStatusBarProps) {
  const { t } = useI18n();
  const suffix = unitLabel(unit);

  return (
    <footer className="app-statusbar">
      <span className="app-statusbar-coords">
        X: {cursor ? formatCoord(cursor.x, unit) : "0.000"} {suffix} · Y:{" "}
        {cursor ? formatCoord(cursor.y, unit) : "0.000"} {suffix}
      </span>
      <span className="app-statusbar-message">{message}</span>
      <span className="app-statusbar-trailing">
        {machineLine ? <span className="app-statusbar-machine">{machineLine}</span> : null}
        <span className="app-statusbar-zoom">{t("status.zoom", { zoom: Math.round(zoom) })}</span>
      </span>
    </footer>
  );
}
