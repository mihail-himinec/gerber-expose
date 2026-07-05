import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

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
  outlineLayers,
  pickExposureLayerForView,
  pickExposureLayerForViewChange,
  viewModeForLayerSide,
} from "../lib/gerber/exposureLayer";
import { downloadText } from "../lib/gerber/loadGerber";
import type { GerberProject } from "../lib/gerber/types";
import type { BoardViewMode } from "../lib/viewer/viewMode";
import { engravePathLength } from "../lib/viewer/camSimulation";
import type { MachineStatusSnapshot } from "../lib/grbl/machineStatus";
import type { MachineProfilesData, OperationKind, MachineStreamProgress } from "../lib/machine";
import type { MachineTool } from "../lib/machine/types";
import { translateError, useI18n } from "../i18n";
import { ExposurePanel } from "./ExposurePanel";
import type { MachineConsoleHandle } from "./MachineConsole";
import { MachinePanel } from "./MachinePanel";
import type { MachineTerminalBinding } from "./MachineTerminalDock";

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

interface OperationWorkspaceProps {
  kind: OperationKind;
  project: GerberProject;
  viewMode: BoardViewMode;
  onRequestViewMode: (view: BoardViewMode) => void;
  /** Head assigned to this operation — decides drill postprocessor (laser vs mill). */
  tool: MachineTool;
  active: boolean;
  simOpen: boolean;
  onStartSim: () => void;
  onPreview: (snap: OperationPreviewSnapshot) => void;
  onError: (message: string | null) => void;
  profilesData: MachineProfilesData;
  onProfilesChange: (data: MachineProfilesData) => void;
  assignedProfileId: string;
  onAssignProfile: (id: string) => void;
  onMachineStatus: (op: OperationKind, snapshot: MachineStatusSnapshot) => void;
  onStreamUiFrame?: (progress: MachineStreamProgress | null, streaming: boolean) => void;
  sharedProfileWarning?: string | null;
  consoleRef: RefObject<MachineConsoleHandle | null>;
  onTerminalBinding: (op: OperationKind, binding: MachineTerminalBinding | null) => void;
  initial?: OperationInitialState;
}

export function OperationWorkspace({
  kind,
  project,
  viewMode,
  onRequestViewMode,
  tool,
  active,
  simOpen,
  onStartSim,
  onPreview,
  onError,
  profilesData,
  onProfilesChange,
  assignedProfileId,
  onAssignProfile,
  onMachineStatus,
  onStreamUiFrame,
  sharedProfileWarning,
  consoleRef,
  onTerminalBinding,
  initial,
}: OperationWorkspaceProps) {
  const { t } = useI18n();
  const isDrill = kind === "drill";
  const isOutline = kind === "outline";
  const isMillOp = isDrill || isOutline;

  const layerOptions = useMemo(
    () =>
      isDrill
        ? project.readResult.layers.filter(isDrillLayer)
        : isOutline
          ? outlineLayers(project.readResult.layers)
          : exposableLayers(project.readResult.layers),
    [project, isDrill, isOutline],
  );

  const [settings, setSettings] = useState<ExposurePlanSettings>(
    () => initial?.settings ?? DEFAULT_EXPOSURE_SETTINGS,
  );
  const [layerId, setLayerId] = useState<string | null>(() => {
    if (initial?.layerId && layerOptions.some((l) => l.id === initial.layerId)) {
      return initial.layerId;
    }
    if (isDrill) {
      return layerOptions[0]?.id ?? null;
    }
    if (isOutline) {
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

  const fingerprintFor = useCallback(
    (id: string, s: ExposurePlanSettings) =>
      `${exposureGeometryFingerprint(id, s)}|${viewMode}|${
        isOutline ? "outline" : isDrill ? tool : "laser"
      }`,
    [viewMode, isDrill, isOutline, tool],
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

  const simMotion = useMemo(() => {
    if (!job) {
      return null;
    }
    const cutFeed =
      isOutline
        ? settings.feedRate
        : isDrill && tool === "mill"
          ? (settings.plungeFeedMm ?? 120)
          : settings.feedRate;
    return buildGcodeSimMotion(job.gcode, {
      travelFeed: settings.travelFeed,
      cutFeed,
      plungeFeed: settings.plungeFeedMm ?? 120,
    });
  }, [
    job,
    settings.travelFeed,
    settings.feedRate,
    settings.plungeFeedMm,
    isDrill,
    isOutline,
    tool,
  ]);

  const simDurationSec = simMotion?.totalTimeSec ?? 0;

  const layerMismatch = useMemo(() => {
    if (isDrill || isOutline) {
      return false;
    }
    return !exposureLayerMatchesView(project.readResult.layers, layerId, viewMode);
  }, [isDrill, isOutline, project, layerId, viewMode]);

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
    if (isDrill || isOutline || viewMode === "layers") {
      return;
    }
    setLayerId((current) =>
      pickExposureLayerForViewChange(project.readResult.layers, current, viewMode),
    );
  }, [isDrill, isOutline, project, viewMode]);

  // Clear stale results when the selected layer changes.
  useEffect(() => {
    if (prevLayerIdRef.current !== null && prevLayerIdRef.current !== layerId) {
      resetResult();
    }
    prevLayerIdRef.current = layerId;
  }, [layerId, resetResult]);

  const generate = useCallback(async () => {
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
      const plan = isOutline
        ? planOutlineFromLayer(
            project.plotResult,
            layerId,
            project.readResult.layers,
            sourceUnits,
            settings,
          )
        : isDrill
          ? planDrillFromLayer(
              project.plotResult,
              layerId,
              project.readResult.layers,
              sourceUnits,
              { ...settings, tool },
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
          );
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
    isDrill,
    isOutline,
    settings,
    tool,
    viewMode,
    fingerprintFor,
    onError,
    resetResult,
    t,
  ]);

  // Auto-regenerate the preview after a settings change (debounced).
  useEffect(() => {
    if (!layerId || !lastFingerprintRef.current) {
      return;
    }
    if (geometryKey === lastFingerprintRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      void generate();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [layerId, geometryKey, generate]);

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

  const handleMachineStatus = useCallback(
    (snapshot: MachineStatusSnapshot) => onMachineStatus(kind, snapshot),
    [onMachineStatus, kind],
  );

  const handleTerminalBinding = useCallback(
    (binding: MachineTerminalBinding | null) => onTerminalBinding(kind, binding),
    [onTerminalBinding, kind],
  );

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
    isDrill,
    isOutline,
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

  const effectivePitchMm = settings.autoPitch
    ? settings.spotDiameterMm * (1 - settings.overlapRatio)
    : settings.linePitch;

  return (
    <div className="operation-workspace">
      <ExposurePanel
        settings={settings}
        job={job}
        engraveLineCount={engraveLineCount}
        chainCount={chainCount}
        ringCount={ringCount}
        effectivePitchMm={effectivePitchMm}
        exposureLayers={layerOptions}
        isDrillMode={isDrill}
        isOutlineMode={isOutline}
        drillTool={tool}
        drillFit={drillFit}
        exposureLayerId={layerId}
        onExposureLayerChange={handleLayerChange}
        onChange={(partial) => setSettings((prev) => ({ ...prev, ...partial }))}
        onGenerate={() => void generate()}
        onDownload={() => void handleDownload()}
        onShowHatch={handleShowHatch}
        onStartSim={onStartSim}
        showHatch={showHatch}
        simOpen={active && simOpen}
        exposureLayerMismatch={layerMismatch}
        previewStale={previewStale}
        generating={generating}
        flashMessage={flashMessage}
        disabled={false}
      />

      <div className="operation-workspace__machine">
        <p className="operation-workspace__machine-label">{t("machine.title")}</p>
        <MachinePanel
          profilesData={profilesData}
          onProfilesChange={onProfilesChange}
          profileId={assignedProfileId}
          onSelectProfile={onAssignProfile}
          job={job}
          panelActive={active}
          consoleRef={consoleRef}
          onTerminalBinding={handleTerminalBinding}
          onStatusChange={handleMachineStatus}
          onStreamUiFrame={onStreamUiFrame}
          sharedWarning={sharedProfileWarning}
        />
      </div>
    </div>
  );
}
