import { boardDimensions } from "../lib/gerber/composeBoard";
import type { GerberProject } from "../lib/gerber/types";
import type { BoardViewMode } from "../lib/viewer/viewMode";
import { viewModeLabel } from "../lib/viewer/viewMode";
import { formatCoord, type DisplayUnit, unitDisplayName, unitLabel } from "../lib/viewer/units";
import { useI18n } from "../i18n";
import { SidebarCollapseButton } from "./PanelDockContext";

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
    <section className="panel properties-panel">
      <header className="panel-header panel-header--right-dock">
        <SidebarCollapseButton />
        <h2>{t("panels.properties")}</h2>
      </header>
      <dl className="properties-list">
        <div>
          <dt>{t("properties.side")}</dt>
          <dd>{viewModeLabel(viewMode, t)}</dd>
        </div>
        <div>
          <dt>{t("properties.size")}</dt>
          <dd>
            {formatCoord(width, unit)} × {formatCoord(height, unit)} {suffix}
          </dd>
        </div>
        <div>
          <dt>{t("properties.gerber")}</dt>
          <dd>
            {project.sourceUnits === "in" ? t("properties.gerberInches") : t("properties.gerberMm")}
          </dd>
        </div>
        <div>
          <dt>{t("properties.display")}</dt>
          <dd>{unitDisplayName(unit)}</dd>
        </div>
        <div>
          <dt>{t("properties.layerCount")}</dt>
          <dd>{project.readResult.layers.length}</dd>
        </div>
        <div>
          <dt>{t("properties.copper")}</dt>
          <dd>{copperLayers.length}</dd>
        </div>
        <div>
          <dt>{t("properties.drill")}</dt>
          <dd>{drillLayers.length}</dd>
        </div>
      </dl>
    </section>
  );
}
