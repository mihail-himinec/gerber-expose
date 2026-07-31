import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  exposureGeometryFingerprint,
  planExposureFromLayer,
  type DrillFitInfo,
  type ExposurePlanSettings,
} from "../lib/cam/exposure";
import { planDrillFromLayer } from "../lib/cam/drill";
import { planOutlineFromLayer } from "../lib/cam/outline";
import { DEFAULT_EXPOSURE_SETTINGS } from "../lib/cam/defaultSettings";
import { buildGcodeSimMotion, type GcodeSimMotion } from "../lib/cam/gcodeSimTiming";
import type { EngraveChain } from "../lib/cam/serpentine";
import { type GcodeJob } from "../lib/cam/gcode";
import { detectSourceUnits, mmToSourceUnits, sourceUnitsToMm } from "../lib/gerber/sourceUnits";
import {
  exposableLayers,
  exposureLayerMatchesView,
  gcodeFilenameForLayer,
  isDrillLayer,
  isGcodeLayer,
  isOutlineLayer,
  millLayers,
  pickExposureLayerForView,
  pickExposureLayerForViewChange,
  viewModeForLayerSide,
} from "../lib/gerber/exposureLayer";
import { downloadText } from "../lib/gerber/loadGerber";
import type { GerberProject } from "../lib/gerber/types";
import type { BoardViewMode } from "../lib/viewer/viewMode";
import { engravePathLength } from "../lib/viewer/camSimulation";
import type { OperationKind } from "../lib/machine";
import type { MachineTool } from "../lib/machine/types";
import { translateError, useI18n } from "../i18n";
import { ExposurePanel } from "./ExposurePanel";

export { DEFAULT_EXPOSURE_SETTINGS };

export interface OperationPreviewSnapshot {
  op: OperationKind;
  job: GcodeJob | null;
  displayChains: EngraveChain[];
  showHatch: boolean;
  drillMode: boolean;
  spotDiameterSource: number | undefined;
  toolDiameterSource: number | undefined;
  engraveLengthMm: number;
  /** Estimated real job duration (sec) from G-code motion model. */
  simDurationSec: number;
  simMotion: GcodeSimMotion | null;
  feedRate: number;
  previewStale: boolean;
  generating: boolean;
  /** Serializable slice for autosave / project files. */
  settings: ExposurePlanSettings;
  layerId: string | null;
  engraveLineCount: number;
  chainCount: number;
  ringCount: number;
  geometryFingerprint: string | null;
}

export interface OperationInitialState {
  settings?: ExposurePlanSettings;
  layerId?: string | null;
  showHatch?: boolean;
  job?: GcodeJob | null;
  displayChains?: EngraveChain[];
  engraveLineCount?: number;
  chainCount?: number;
  ringCount?: number;
  geometryFingerprint?: string | null;
}

export interface PlacementHandlers {
  setPlace: (placeX: number, placeY: number) => void;
  commit: () => void;
}

interface OperationWorkspaceProps {
  kind: OperationKind;
  project: GerberProject;
  viewMode: BoardViewMode;
  onRequestViewMode: (view: BoardViewMode) => void;
  /** Head assigned to this operation — decides drill postprocessor (laser vs mill). */
  tool: MachineTool;
  active: boolean;
  simOpen: boolean;
  camDisabled?: boolean;
  /** Layer highlighted in the layers panel — sync into the CAM select when compatible. */
  panelLayerId?: string | null;
  onStartSim: () => void;
  onStopSim?: () => void;
  onGoToMachine?: () => void;
  onSendToSd?: (andRun: boolean) => void;
  onSendAndRun?: () => void;
  machineConnected?: boolean;
  sendStatus?: string | null;
  onPreview: (snap: OperationPreviewSnapshot) => void;
  onError: (message: string | null) => void;
  initial?: OperationInitialState;
  /** Active op registers placeX/Y handlers for the shared BoardViewer Alt-drag. */
  onRegisterPlacement?: (handlers: PlacementHandlers | null) => void;
}

export function OperationWorkspace({
  kind,
  project,
  viewMode,
  onRequestViewMode,
  tool,
  active,
  simOpen,
  camDisabled = false,
  panelLayerId = null,
  onStartSim,
  onStopSim,
  onGoToMachine,
  onSendToSd,
  onSendAndRun,
  machineConnected = false,
  sendStatus = null,
  onPreview,
  onError,
  initial,
  onRegisterPlacement,
}: OperationWorkspaceProps) {
  const { t } = useI18n();
  const isMillOp = kind === "mill";
  /** Mill operation always posts mill toolpaths; profile.tool only matters for exposure. */
  const camTool: MachineTool = isMillOp ? "mill" : tool;

  const layerOptions = useMemo(
    () =>
      isMillOp
        ? millLayers(project.readResult.layers, project.plotResult)
        : exposableLayers(project.readResult.layers),
    [project, isMillOp],
  );

  const [settings, setSettings] = useState<ExposurePlanSettings>(
    () => initial?.settings ?? DEFAULT_EXPOSURE_SETTINGS,
  );
  const [layerId, setLayerId] = useState<string | null>(() => {
    if (initial?.layerId && layerOptions.some((l) => l.id === initial.layerId)) {
      return initial.layerId;
    }
    if (isMillOp) {
      return layerOptions[0]?.id ?? null;
    }
    return pickExposureLayerForView(project.readResult.layers, viewMode);
  });
  const [job, setJob] = useState<GcodeJob | null>(initial?.job ?? null);
  const [engraveLineCount, setEngraveLineCount] = useState(initial?.engraveLineCount ?? 0);
  const [chainCount, setChainCount] = useState(initial?.chainCount ?? 0);
  const [ringCount, setRingCount] = useState(initial?.ringCount ?? 0);
  const [drillFit, setDrillFit] = useState<DrillFitInfo | null>(null);
  const [displayChains, setDisplayChains] = useState<EngraveChain[]>(
    initial?.displayChains ?? [],
  );
  const [showHatch, setShowHatch] = useState(initial?.showHatch ?? false);
  const [generating, setGenerating] = useState(false);
  const [flashMessage, setFlashMessage] = useState<string | null>(null);

  const lastFingerprintRef = useRef<string | null>(initial?.geometryFingerprint ?? null);
  const generateRequestRef = useRef(0);
  const prevLayerIdRef = useRef<string | null>(layerId);

  const selectedLayer = useMemo(
    () => project.readResult.layers.find((l) => l.id === layerId) ?? null,
    [project, layerId],
  );
  const isOutlineLayerSelected = selectedLayer ? isOutlineLayer(selectedLayer) : false;
  const isDrillLayerSelected = selectedLayer ? isDrillLayer(selectedLayer) : false;

  const fingerprintFor = useCallback(
    (id: string, s: ExposurePlanSettings) => {
      const layer = project.readResult.layers.find((l) => l.id === id);
      const layerKind = layer
        ? isOutlineLayer(layer)
          ? "outline"
          : isDrillLayer(layer)
            ? `drill:${camTool}`
            : "laser"
        : "laser";
      return `${exposureGeometryFingerprint(id, s)}|${viewMode}|${layerKind}`;
    },
    [viewMode, camTool, project],
  );

  const geometryKey = useMemo(() => {
    if (!layerId) {
      return "";
    }
    return fingerprintFor(layerId, settings);
  }, [layerId, settings, fingerprintFor]);

  const previewStale =
    lastFingerprintRef.current !== null &&
    geometryKey !== "" &&
    lastFingerprintRef.current !== geometryKey;

  const spotDiameterSource = useMemo(
    () => mmToSourceUnits(settings.spotDiameterMm, project.sourceUnits),
    [settings.spotDiameterMm, project.sourceUnits],
  );
  const toolDiameterSource = useMemo(
    () => mmToSourceUnits(settings.toolDiameterMm ?? 0.8, project.sourceUnits),
    [settings.toolDiameterMm, project.sourceUnits],
  );
  const engraveLengthMm = useMemo(() => {
    if (displayChains.length === 0) {
      return 0;
    }
    return sourceUnitsToMm(engravePathLength(displayChains), project.sourceUnits);
  }, [displayChains, project.sourceUnits]);

  // Defer motion model off the generate critical path — large G-code freezes the UI
  // if built synchronously in the same turn as setJob.
  const [simMotion, setSimMotion] = useState<GcodeSimMotion | null>(null);
  useEffect(() => {
    if (!job) {
      setSimMotion(null);
      return;
    }
    let cancelled = false;
    const cutFeed =
      isOutlineLayerSelected
        ? settings.feedRate
        : isDrillLayerSelected && camTool === "mill"
          ? (settings.plungeFeedMm ?? 120)
          : settings.feedRate;
    const timer = window.setTimeout(() => {
      if (cancelled) {
        return;
      }
      const motion = buildGcodeSimMotion(job.gcode, {
        travelFeed: settings.travelFeed,
        cutFeed,
        plungeFeed: settings.plungeFeedMm ?? 120,
      });
      if (!cancelled) {
        setSimMotion(motion);
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    job,
    settings.travelFeed,
    settings.feedRate,
    settings.plungeFeedMm,
    isDrillLayerSelected,
    isOutlineLayerSelected,
    camTool,
  ]);

  const simDurationSec = simMotion?.totalTimeSec ?? 0;

  const layerMismatch = useMemo(() => {
    if (isMillOp) {
      return false;
    }
    return !exposureLayerMatchesView(project.readResult.layers, layerId, viewMode);
  }, [isMillOp, project, layerId, viewMode]);

  const resetResult = useCallback(() => {
    setJob(null);
    setEngraveLineCount(0);
    setChainCount(0);
    setRingCount(0);
    setDrillFit(null);
    setDisplayChains([]);
    setShowHatch(false);
    setFlashMessage(null);
    lastFingerprintRef.current = null;
  }, []);

  // Exposure follows the board side: repick the matching layer when the view flips.
  useEffect(() => {
    if (isMillOp || viewMode === "layers") {
      return;
    }
    setLayerId((current) =>
      pickExposureLayerForViewChange(project.readResult.layers, current, viewMode),
    );
  }, [isMillOp, project, viewMode]);

  // Layers panel click → CAM layer select (outline/drill/copper), when valid for this op.
  // Only react to panelLayerId changes — not to viewMode-driven layerOptions churn.
  const prevPanelLayerRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (prevPanelLayerRef.current === panelLayerId) {
      return;
    }
    prevPanelLayerRef.current = panelLayerId;
    if (!panelLayerId) {
      return;
    }
    if (!layerOptions.some((layer) => layer.id === panelLayerId)) {
      return;
    }
    setLayerId(panelLayerId);
  }, [panelLayerId, layerOptions]);

  // Clear stale results when the selected layer changes.
  useEffect(() => {
    if (prevLayerIdRef.current !== null && prevLayerIdRef.current !== layerId) {
      resetResult();
    }
    prevLayerIdRef.current = layerId;
  }, [layerId, resetResult]);

  const generate = useCallback(async () => {
    if (camDisabled) {
      return;
    }
    if (!layerId) {
      onError(t("errors.pickExposureLayer"));
      return;
    }
    const layer = project.readResult.layers.find((l) => l.id === layerId);
    if (!layer || !isGcodeLayer(layer)) {
      onError(t("errors.invalidExposureLayer"));
      return;
    }

    const requestId = generateRequestRef.current + 1;
    generateRequestRef.current = requestId;
    setGenerating(true);
    setFlashMessage(null);
    onError(null);

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    if (generateRequestRef.current !== requestId) {
      return;
    }

    try {
      const sourceUnits = detectSourceUnits(
        project.plotResult,
        project.readResult,
        project.viewBox,
      );
      // Yield once more so the generating spinner can paint before Clipper/hatch work.
      const plan = await new Promise<ReturnType<typeof planExposureFromLayer>>((resolve, reject) => {
        window.setTimeout(() => {
          try {
            resolve(
              isOutlineLayer(layer)
                ? planOutlineFromLayer(
                    project.plotResult,
                    layerId,
                    project.readResult.layers,
                    sourceUnits,
                    settings,
                  )
                : isDrillLayer(layer)
                  ? planDrillFromLayer(
                      project.plotResult,
                      layerId,
                      project.readResult.layers,
                      sourceUnits,
                      { ...settings, tool: camTool },
                    )
                  : planExposureFromLayer(
                      project.plotResult,
                      project.renderLayersResult,
                      layerId,
                      project.viewBox,
                      sourceUnits,
                      settings,
                      project.readResult.layers,
                      project.readResult,
                      viewMode === "bottom",
                    ),
            );
          } catch (err) {
            reject(err);
          }
        }, 0);
      });
      if (generateRequestRef.current !== requestId) {
        return;
      }

      setJob(plan.job);
      setEngraveLineCount(plan.engraveLineCount);
      setChainCount(plan.job.chainCount);
      setRingCount(plan.debug.ringCount);
      setDrillFit(plan.drillFit ?? null);
      setDisplayChains(plan.displayChains);
      setShowHatch(true);
      lastFingerprintRef.current = fingerprintFor(layerId, settings);
    } catch (err) {
      if (generateRequestRef.current !== requestId) {
        return;
      }
      resetResult();
      onError(err instanceof Error ? translateError(err.message, t) : t("errors.generateGcode"));
    } finally {
      if (generateRequestRef.current === requestId) {
        setGenerating(false);
      }
    }
  }, [
    layerId,
    project,
    settings,
    camTool,
    viewMode,
    fingerprintFor,
    camDisabled,
    onError,
    resetResult,
    t,
  ]);

  // After restore: rebuild overlay chains without regenerating the saved G-code.
  // Chains aren't persisted; doing this sync during open blocked (and could OOM) large jobs.
  const restoredOverlayDoneRef = useRef(false);
  useEffect(() => {
    if (restoredOverlayDoneRef.current) {
      return;
    }
    if (camDisabled || !layerId || !job || displayChains.length > 0) {
      if (!job || displayChains.length > 0) {
        restoredOverlayDoneRef.current = true;
      }
      return;
    }
    // Wait until the toolpath overlay is shown — G-code itself remains usable.
    if (!showHatch) {
      return;
    }
    // Offset fill on dense boards (e.g. mchck B_Cu) is too heavy for a silent
    // restore rebuild in WKWebView — skip overlay; user can Generate again.
    if (settings.fillAlgorithm === "offset") {
      restoredOverlayDoneRef.current = true;
      return;
    }

    const layer = project.readResult.layers.find((item) => item.id === layerId);
    if (!layer || !isGcodeLayer(layer)) {
      restoredOverlayDoneRef.current = true;
      return;
    }

    restoredOverlayDoneRef.current = true;
    let cancelled = false;
    const requestId = generateRequestRef.current;

    void (async () => {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      if (cancelled || generateRequestRef.current !== requestId) {
        return;
      }

      try {
        const sourceUnits = detectSourceUnits(
          project.plotResult,
          project.readResult,
          project.viewBox,
        );
        const plan = await new Promise<ReturnType<typeof planExposureFromLayer>>((resolve, reject) => {
          window.setTimeout(() => {
            try {
              resolve(
                isOutlineLayer(layer)
                  ? planOutlineFromLayer(
                      project.plotResult,
                      layerId,
                      project.readResult.layers,
                      sourceUnits,
                      settings,
                      false,
                    )
                  : isDrillLayer(layer)
                    ? planDrillFromLayer(
                        project.plotResult,
                        layerId,
                        project.readResult.layers,
                        sourceUnits,
                        { ...settings, tool: camTool },
                        false,
                      )
                    : planExposureFromLayer(
                        project.plotResult,
                        project.renderLayersResult,
                        layerId,
                        project.viewBox,
                        sourceUnits,
                        settings,
                        project.readResult.layers,
                        project.readResult,
                        viewMode === "bottom",
                        false,
                      ),
              );
            } catch (err) {
              reject(err);
            }
          }, 0);
        });
        if (cancelled || generateRequestRef.current !== requestId) {
          return;
        }
        setDisplayChains(plan.displayChains);
        setEngraveLineCount((n) => n || plan.engraveLineCount);
        setChainCount((n) => n || plan.job.chainCount);
        setRingCount((n) => n || plan.debug.ringCount);
        if (plan.drillFit) {
          setDrillFit(plan.drillFit);
        }
      } catch {
        // Keep saved G-code; overlay stays empty until the user regenerates.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    camDisabled,
    layerId,
    job,
    displayChains.length,
    showHatch,
    project,
    settings,
    camTool,
    viewMode,
  ]);

  // Auto-regenerate the preview after a settings change (debounced).
  useEffect(() => {
    if (camDisabled || !layerId || !lastFingerprintRef.current) {
      return;
    }
    if (geometryKey === lastFingerprintRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      void generate();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [camDisabled, layerId, geometryKey, generate]);

  // Shared BoardViewer Alt-drag writes placeX/Y into this op's settings.
  useEffect(() => {
    if (!active || !onRegisterPlacement) {
      return;
    }
    onRegisterPlacement({
      setPlace: (nextX, nextY) => {
        setSettings((prev) => {
          const origin = {
            ...DEFAULT_EXPOSURE_SETTINGS.origin,
            ...(prev.origin ?? {}),
          };
          if (origin.placeX === nextX && origin.placeY === nextY && origin.mode === "absolute") {
            return prev;
          }
          return {
            ...prev,
            origin: { ...origin, mode: "absolute", placeX: nextX, placeY: nextY },
          };
        });
      },
      commit: () => {
        void generate();
      },
    });
    return () => onRegisterPlacement(null);
  }, [active, onRegisterPlacement, generate]);

  const handleLayerChange = useCallback(
    (id: string) => {
      setLayerId(id);
      const layer = project.readResult.layers.find((l) => l.id === id);
      const nextView = layer ? viewModeForLayerSide(layer) : null;
      if (nextView) {
        onRequestViewMode(nextView);
      }
    },
    [project, onRequestViewMode],
  );

  const handleDownload = useCallback(async () => {
    if (!job) {
      return;
    }
    const layer = project.readResult.layers.find((l) => l.id === layerId);
    const filename = layer ? gcodeFilenameForLayer(layer) : `${kind}.nc`;
    try {
      await downloadText(filename, job.gcode);
      setFlashMessage(t("exposure.downloadSaved", { filename }));
      onError(null);
    } catch (err) {
      onError(err instanceof Error ? translateError(err.message, t) : t("errors.downloadGcode"));
    }
  }, [job, project, layerId, kind, t, onError]);

  const handleShowHatch = useCallback(() => {
    setShowHatch((prev) => !prev);
  }, []);

  // Report the preview snapshot upward so the shared viewer can render this op.
  useEffect(() => {
    onPreview({
      op: kind,
      job,
      displayChains,
      showHatch,
      drillMode: isMillOp,
      spotDiameterSource,
      toolDiameterSource: isMillOp ? toolDiameterSource : undefined,
      engraveLengthMm,
      simDurationSec,
      simMotion,
      feedRate: settings.feedRate,
      previewStale,
      generating,
      settings,
      layerId,
      engraveLineCount,
      chainCount,
      ringCount,
      geometryFingerprint: lastFingerprintRef.current,
    });
  }, [
    kind,
    isMillOp,
    job,
    displayChains,
    showHatch,
    spotDiameterSource,
    toolDiameterSource,
    engraveLengthMm,
    simDurationSec,
    simMotion,
    settings,
    previewStale,
    generating,
    layerId,
    engraveLineCount,
    chainCount,
    ringCount,
    onPreview,
  ]);

  return (
    <div className="operation-workspace">
      <ExposurePanel
        settings={settings}
        job={job}
        engraveLineCount={engraveLineCount}
        exposureLayers={layerOptions}
        isDrillMode={isDrillLayerSelected}
        isOutlineMode={isOutlineLayerSelected}
        drillTool={camTool}
        drillFit={drillFit}
        exposureLayerId={layerId}
        onExposureLayerChange={handleLayerChange}
        onChange={(partial) => setSettings((prev) => ({ ...prev, ...partial }))}
        onGenerate={() => void generate()}
        onDownload={() => void handleDownload()}
        onGoToMachine={onGoToMachine}
        onSendToSd={onSendToSd}
        onSendAndRun={onSendAndRun}
        machineConnected={machineConnected}
        sendStatus={sendStatus}
        onShowHatch={handleShowHatch}
        onStartSim={onStartSim}
        onStopSim={onStopSim}
        showHatch={showHatch}
        simOpen={active && simOpen}
        exposureLayerMismatch={layerMismatch}
        previewStale={previewStale}
        generating={generating}
        flashMessage={flashMessage}
        disabled={camDisabled}
      />
    </div>
  );
}
