import { useCallback, useMemo, useRef, useState } from "react";

import "./App.css";
import { AppStatusBar } from "./components/AppStatusBar";
import { AppToolbar } from "./components/AppToolbar";
import { BoardPropertiesPanel } from "./components/BoardPropertiesPanel";
import { BoardViewer, type ViewerActions } from "./components/BoardViewer";
import { ExposurePanel } from "./components/ExposurePanel";
import { LayerPanel } from "./components/LayerPanel";
import { MachinePanel } from "./components/MachinePanel";
import { ResizablePanel } from "./components/ResizablePanel";
import { StartScreen } from "./components/StartScreen";
import { ViewSideIsland } from "./components/ViewSideIsland";
import { ViewerToolsIsland, type ViewerTool } from "./components/ViewerToolsIsland";
import type { BoardViewMode } from "./lib/viewer/viewMode";
import { planExposureFromLayer, type ExposurePlanSettings } from "./lib/cam/exposure";
import { buildHatchOverlaySvg } from "./lib/cam/hatchOverlay";
import type { GcodeJob } from "./lib/cam/gcode";
import { composeBoardSvg } from "./lib/gerber/composeBoard";
import { downloadText, loadGerberFiles } from "./lib/gerber/loadGerber";
import { fetchSampleFiles } from "./lib/gerber/loadSamples";
import type { GerberProject } from "./lib/gerber/types";
import {
  defaultGridStep,
  fromMm,
  GRID_STEP_OPTIONS,
  toMm,
  type DisplayUnit,
} from "./lib/viewer/units";

const DEFAULT_SETTINGS: ExposurePlanSettings = {
  linePitch: 0.08,
  margin: 0,
  feedRate: 1500,
  laserPower: 800,
  travelFeed: 6000,
  useDynamicPower: true,
  sMax: 1000,
  header: ["G21", "G90", "G94"],
};

function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const viewerActionsRef = useRef<ViewerActions | null>(null);
  const [project, setProject] = useState<GerberProject | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visibleLayerIds, setVisibleLayerIds] = useState<Set<string>>(new Set());
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [layerOpacities, setLayerOpacities] = useState<Record<string, number>>({});
  const [exposureLayerId, setExposureLayerId] = useState<string | null>(null);
  const [settings, setSettings] = useState<ExposurePlanSettings>(DEFAULT_SETTINGS);
  const [job, setJob] = useState<GcodeJob | null>(null);
  const [hatchCount, setHatchCount] = useState(0);
  const [polygonCount, setPolygonCount] = useState(0);
  const [hatchOverlaySvg, setHatchOverlaySvg] = useState<string | null>(null);
  const [showHatch, setShowHatch] = useState(false);
  const [viewMode, setViewMode] = useState<BoardViewMode>("top");
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>("mm");
  const [gridStep, setGridStep] = useState(defaultGridStep("mm"));
  const [viewerCursor, setViewerCursor] = useState<{ x: number; y: number } | null>(null);
  const [viewerZoom, setViewerZoom] = useState(100);
  const [viewerTool, setViewerTool] = useState<ViewerTool>("pan");
  const [flipHorizontal, setFlipHorizontal] = useState(false);

  const handleViewerStatus = useCallback(
    (status: { cursor: { x: number; y: number } | null; zoom: number }) => {
      setViewerCursor(status.cursor);
      setViewerZoom(status.zoom);
    },
    [],
  );

  const loadFiles = useCallback(async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const files = [...fileList];
      const loaded = await loadGerberFiles(files);
      setProject(loaded);
      setVisibleLayerIds(new Set(loaded.readResult.layers.map((layer) => layer.id)));
      setSelectedLayerId(loaded.readResult.layers[0]?.id ?? null);
      setLayerOpacities({});

      const defaultCopper =
        loaded.readResult.layers.find((layer) => layer.type === "copper")?.id ?? null;
      setExposureLayerId(defaultCopper);
      setJob(null);
      setHatchCount(0);
      setPolygonCount(0);
      setHatchOverlaySvg(null);
      setShowHatch(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить Gerber");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSamples = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const files = await fetchSampleFiles();
      const loaded = await loadGerberFiles(files);
      setProject(loaded);
      setVisibleLayerIds(new Set(loaded.readResult.layers.map((layer) => layer.id)));
      setSelectedLayerId(loaded.readResult.layers[0]?.id ?? null);
      setLayerOpacities({});
      const defaultCopper =
        loaded.readResult.layers.find((layer) => layer.type === "copper")?.id ?? null;
      setExposureLayerId(defaultCopper);
      setJob(null);
      setHatchCount(0);
      setPolygonCount(0);
      setHatchOverlaySvg(null);
      setShowHatch(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить пример");
    } finally {
      setLoading(false);
    }
  }, []);

  const boardVisibleLayerIds = useMemo(() => {
    if (!showHatch || !exposureLayerId || !hatchOverlaySvg) {
      return visibleLayerIds;
    }

    const next = new Set(visibleLayerIds);
    next.delete(exposureLayerId);
    return next;
  }, [visibleLayerIds, showHatch, exposureLayerId, hatchOverlaySvg]);

  const boardSvg = useMemo(() => {
    if (!project) {
      return "";
    }
    return composeBoardSvg(project, viewMode, boardVisibleLayerIds, layerOpacities);
  }, [project, viewMode, boardVisibleLayerIds, layerOpacities]);

  function toggleLayerVisibility(layerId: string) {
    setVisibleLayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(layerId)) {
        next.delete(layerId);
      } else {
        next.add(layerId);
      }
      return next;
    });
  }

  function showAllLayers() {
    if (!project) {
      return;
    }
    setVisibleLayerIds(new Set(project.readResult.layers.map((layer) => layer.id)));
  }

  function hideAllLayers() {
    setVisibleLayerIds(new Set());
  }

  function selectLayer(layerId: string) {
    setSelectedLayerId(layerId);
    const layer = project?.readResult.layers.find((item) => item.id === layerId);
    if (layer?.type === "copper") {
      setExposureLayerId(layerId);
    }
  }

  function setLayerOpacity(layerId: string, opacity: number) {
    setLayerOpacities((prev) => ({ ...prev, [layerId]: opacity }));
  }

  function handleGenerate() {
    if (!project || !exposureLayerId) {
      setError("Выберите copper-слой для экспонирования");
      return;
    }

    try {
      const plan = planExposureFromLayer(project.plotResult, exposureLayerId, settings);
      setJob(plan.job);
      setHatchCount(plan.hatchSegments.length);
      setPolygonCount(plan.polygons.length);
      setHatchOverlaySvg(
        buildHatchOverlaySvg(project.viewBox, project.sourceUnits, plan.hatchSegments),
      );
      setShowHatch(true);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка генерации G-code");
    }
  }

  function handleDownload() {
    if (!job) {
      return;
    }
    downloadText("exposure.nc", job.gcode);
  }

  function handleUnitChange(unit: DisplayUnit) {
    if (unit === displayUnit) {
      return;
    }
    const stepMm = toMm(gridStep, displayUnit);
    setDisplayUnit(unit);
    const nextStep = fromMm(stepMm, unit);
    const options = GRID_STEP_OPTIONS[unit];
    const closest = options.reduce((best, option) =>
      Math.abs(option - nextStep) < Math.abs(best - nextStep) ? option : best,
    );
    setGridStep(closest);
  }

  const handleViewerActions = useCallback((actions: ViewerActions) => {
    viewerActionsRef.current = actions;
  }, []);

  return (
    <main className="app-shell">
      <AppToolbar
        loading={loading}
        gridStep={gridStep}
        displayUnit={displayUnit}
        onOpen={() => fileInputRef.current?.click()}
        onLoadSamples={() => void loadSamples()}
        onGridStepChange={setGridStep}
        onUnitChange={handleUnitChange}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        accept=".gbr,.gtl,.gbl,.gko,.gts,.gbs,.gto,.gbo,.drl,.GTL,.GBL,.GKO,.GTS,.GBS,.GTO,.GBO,.DRL"
        onChange={(event) => void loadFiles(event.target.files)}
      />

      {error ? <div className="error-banner">{error}</div> : null}

      {!project ? (
        <StartScreen loading={loading} onFiles={(files) => void loadFiles(files)} onLoadSamples={() => void loadSamples()} />
      ) : (
        <div className="workspace">
          <ResizablePanel side="left" title="Слои" defaultWidth={300}>
            <LayerPanel
              layers={project.readResult.layers}
              visibleLayerIds={visibleLayerIds}
              selectedLayerId={selectedLayerId}
              layerOpacities={layerOpacities}
              onToggleVisibility={toggleLayerVisibility}
              onShowAll={showAllLayers}
              onHideAll={hideAllLayers}
              onSelectLayer={selectLayer}
              onOpacityChange={setLayerOpacity}
            />
          </ResizablePanel>

          <section className="center-stage">
            <ViewerToolsIsland
              activeTool={viewerTool}
              onToolChange={setViewerTool}
              onFitView={() => viewerActionsRef.current?.fitView()}
              onResetView={() => viewerActionsRef.current?.resetView()}
              flipHorizontal={flipHorizontal}
              onFlipHorizontalChange={setFlipHorizontal}
            />
            <BoardViewer
              boardSvg={boardSvg}
              hatchOverlay={showHatch ? hatchOverlaySvg ?? undefined : undefined}
              viewBox={project.viewBox}
              sourceUnits={project.sourceUnits}
              unit={displayUnit}
              gridStep={gridStep}
              flipHorizontal={flipHorizontal}
              onStatusChange={handleViewerStatus}
              onRegisterActions={handleViewerActions}
            />
            <ViewSideIsland viewMode={viewMode} onViewModeChange={setViewMode} />
          </section>

          <ResizablePanel side="right" title="Свойства" defaultWidth={340}>
            <BoardPropertiesPanel project={project} viewMode={viewMode} unit={displayUnit} />

            <ExposurePanel
              settings={settings}
              job={job}
              hatchCount={hatchCount}
              polygonCount={polygonCount}
              onChange={(partial) => setSettings((prev) => ({ ...prev, ...partial }))}
              onGenerate={handleGenerate}
              onDownload={handleDownload}
              onShowHatch={() => setShowHatch((prev) => !prev)}
              showHatch={showHatch}
              disabled={!project}
            />

            <MachinePanel job={job} />
          </ResizablePanel>
        </div>
      )}

      <AppStatusBar
        unit={displayUnit}
        cursor={viewerCursor}
        zoom={project ? viewerZoom : 100}
        message={
          project
            ? "Готово"
            : "Готово — перетащите Gerber файлы для начала"
        }
      />
    </main>
  );
}

export default App;
