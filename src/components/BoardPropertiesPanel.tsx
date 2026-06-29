import { boardDimensions } from "../lib/gerber/composeBoard";
import type { GerberProject } from "../lib/gerber/types";
import type { BoardViewMode } from "../lib/viewer/viewMode";
import { viewModeLabel } from "../lib/viewer/viewMode";
import { formatCoord, type DisplayUnit, unitDisplayName, unitLabel } from "../lib/viewer/units";
import { useI18n } from "../i18n";

interface BoardPropertiesPanelProps {
  project: GerberProject;
  viewMode: BoardViewMode;
  unit: DisplayUnit;
}

export function BoardPropertiesPanel({ project, viewMode, unit }: BoardPropertiesPanelProps) {
  const { t } = useI18n();
  const { width, height } = boardDimensions(project.viewBox, project.sourceUnits);
  const drillLayers = project.readResult.layers.filter((layer) => layer.type === "drill");
  const copperLayers = project.readResult.layers.filter((layer) => layer.type === "copper");
  const suffix = unitLabel(unit);

  return (
    <div className="panel-pane">
      <div className="prop-grid">
        <div className="prop-cell prop-cell--wide prop-cell--accent">
          <span className="prop-cell__label">{t("properties.size")}</span>
          <span className="prop-cell__value">
            {formatCoord(width, unit)} × {formatCoord(height, unit)} {suffix}
          </span>
        </div>
        <div className="prop-cell prop-cell--wide">
          <span className="prop-cell__label">{t("properties.side")}</span>
          <span className="prop-cell__value">{viewModeLabel(viewMode, t)}</span>
        </div>
        <div className="prop-cell">
          <span className="prop-cell__label">{t("properties.layerCount")}</span>
          <span className="prop-cell__value">{project.readResult.layers.length}</span>
        </div>
        <div className="prop-cell">
          <span className="prop-cell__label">{t("properties.copper")}</span>
          <span className="prop-cell__value">{copperLayers.length}</span>
        </div>
        <div className="prop-cell">
          <span className="prop-cell__label">{t("properties.drill")}</span>
          <span className="prop-cell__value">{drillLayers.length}</span>
        </div>
        <div className="prop-cell">
          <span className="prop-cell__label">{t("properties.gerber")}</span>
          <span className="prop-cell__value">
            {project.sourceUnits === "in"
              ? t("properties.gerberInches")
              : t("properties.gerberMm")}
          </span>
        </div>
        <div className="prop-cell">
          <span className="prop-cell__label">{t("properties.display")}</span>
          <span className="prop-cell__value">{unitDisplayName(unit)}</span>
        </div>
      </div>
    </div>
  );
}
