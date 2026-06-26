import { formatCoord, type DisplayUnit, unitLabel } from "../lib/viewer/units";

interface AppStatusBarProps {
  unit: DisplayUnit;
  cursor: { x: number; y: number } | null;
  zoom: number;
  message: string;
}

export function AppStatusBar({ unit, cursor, zoom, message }: AppStatusBarProps) {
  const suffix = unitLabel(unit);

  return (
    <footer className="app-statusbar">
      <span className="app-statusbar-coords">
        X: {cursor ? formatCoord(cursor.x, unit) : "0.000"} {suffix} · Y:{" "}
        {cursor ? formatCoord(cursor.y, unit) : "0.000"} {suffix}
      </span>
      <span className="app-statusbar-message">{message}</span>
      <span className="app-statusbar-zoom">Масштаб: {Math.round(zoom)}%</span>
    </footer>
  );
}
