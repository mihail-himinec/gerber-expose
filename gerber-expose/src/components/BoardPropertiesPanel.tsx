import { boardDimensions } from "../lib/gerber/composeBoard";
import type { GerberProject } from "../lib/gerber/types";
import type { BoardViewMode } from "../lib/viewer/viewMode";
import { viewModeLabel } from "../lib/viewer/viewMode";
import { formatCoord, type DisplayUnit, unitDisplayName, unitLabel } from "../lib/viewer/units";
import { SidebarCollapseButton } from "./PanelDockContext";

interface BoardPropertiesPanelProps {
  project: GerberProject;
  viewMode: BoardViewMode;
  unit: DisplayUnit;
}

export function BoardPropertiesPanel({ project, viewMode, unit }: BoardPropertiesPanelProps) {
  const { width, height } = boardDimensions(project.viewBox, project.sourceUnits);
  const drillLayers = project.readResult.layers.filter((layer) => layer.type === "drill");
  const copperLayers = project.readResult.layers.filter((layer) => layer.type === "copper");
  const suffix = unitLabel(unit);

  return (
    <section className="panel properties-panel">
      <header className="panel-header panel-header--right-dock">
        <SidebarCollapseButton />
        <h2>Свойства</h2>
      </header>
      <dl className="properties-list">
        <div>
          <dt>Сторона</dt>
          <dd>{viewModeLabel(viewMode)}</dd>
        </div>
        <div>
          <dt>Размеры</dt>
          <dd>
            {formatCoord(width, unit)} × {formatCoord(height, unit)} {suffix}
          </dd>
        </div>
        <div>
          <dt>Gerber</dt>
          <dd>{project.sourceUnits === "in" ? "дюймы (in)" : "мм (mm)"}</dd>
        </div>
        <div>
          <dt>Отображение</dt>
          <dd>{unitDisplayName(unit)}</dd>
        </div>
        <div>
          <dt>Слоёв</dt>
          <dd>{project.readResult.layers.length}</dd>
        </div>
        <div>
          <dt>Медь</dt>
          <dd>{copperLayers.length}</dd>
        </div>
        <div>
          <dt>Сверловка</dt>
          <dd>{drillLayers.length}</dd>
        </div>
      </dl>
    </section>
  );
}
