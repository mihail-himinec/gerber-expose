import { useEffect, useMemo, useRef, useCallback, useState } from "react";

import { isTauri } from "@tauri-apps/api/core";
import { useShallow } from "zustand/react/shallow";
import "./App.css";
import { AppSettingsModal } from "./components/AppSettingsModal";
import { HelpModal } from "./components/HelpModal";
import { AppStatusBar } from "./components/AppStatusBar";
import { AppToolbar } from "./components/AppToolbar";
import { BoardViewer, type ViewerActions } from "./components/BoardViewer";
import { ExposureSimIsland } from "./components/ExposureSimIsland";
import { LiveRunIsland } from "./components/LiveRunIsland";
import { GcodeSimMinimap } from "./components/GcodeSimMinimap";
import { LayerPanel } from "./components/LayerPanel";
import { LoadingSplash } from "./components/LoadingSplash";
import { MachineTerminalDock } from "./components/MachineTerminalDock";
import { MachinePanel } from "./components/MachinePanel";
import { MachineFilesPanel } from "./components/MachineFilesPanel";
import {
  OperationWorkspace,
  type CamRibbonHandlers,
  type PlacementHandlers,
} from "./components/OperationWorkspace";
import { ResizablePanel } from "./components/ResizablePanel";
import { StartScreen } from "./components/StartScreen";
import { ToastHost } from "./components/ToastHost";
import { ViewSideIsland } from "./components/ViewSideIsland";
import { DEFAULT_EXPOSURE_SETTINGS } from "./lib/cam/defaultSettings";
import type { OperationKind } from "./lib/machine";
import { OPERATION_KINDS } from "./lib/machine/profile";
import { getAssignedProfile } from "./lib/machine/profileStore";
import { buildBoardScene } from "./lib/viewer/boardScene";
import { jobMmToDisplay } from "./lib/viewer/jobDisplayMap";
import { mmToSourceUnits } from "./lib/gerber/sourceUnits";
import { syncNativeAppMenu } from "./lib/app/nativeMenu";
import { inlineProjectName } from "./lib/project/recentProjects";
import type { ProjectSource } from "./lib/project/types";
import { listSampleProjects } from "./lib/gerber/loadSamples";
import { useI18n } from "./i18n";
import { EMPTY_CHAINS } from "./app/appHelpers";
import { useCamSimControls } from "./app/useCamSimControls";
import { useLayerViewState } from "./app/useLayerViewState";
import { useMachineBridge } from "./app/useMachineBridge";
import { useProjectSession } from "./app/useProjectSession";
import { appStore, selectActivePreview, selectLiveRunActive, useAppStore } from "./app/store";

function App() {
  const { t, locale } = useI18n();
  const sampleProjects = useMemo(() => listSampleProjects(), []);
  const viewerActionsRef = useRef<ViewerActions | null>(null);
  const placementHandlersRef = useRef<PlacementHandlers | null>(null);
  const camRibbonHandlersRef = useRef<CamRibbonHandlers | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const {
    project,
    activeOp,
    workspaceMode,
    leftPanelCollapsed,
    rightPanelCollapsed,
    terminalCollapsed,
    terminalHeight,
    appSettingsOpen,
  } = useAppStore(
    useShallow((s) => ({
      project: s.project,
      activeOp: s.activeOp,
      workspaceMode: s.workspaceMode,
      leftPanelCollapsed: s.leftPanelCollapsed,
      rightPanelCollapsed: s.rightPanelCollapsed,
      terminalCollapsed: s.terminalCollapsed,
      terminalHeight: s.terminalHeight,
      appSettingsOpen: s.appSettingsOpen,
    })),
  );
  const activePreview = useAppStore(selectActivePreview);
  const liveRunActive = useAppStore(selectLiveRunActive);
  const {
    setActiveOp,
    setPreview,
    setError,
    setWorkspaceMode,
    setLeftPanelCollapsed,
    setRightPanelCollapsed,
    setTerminalCollapsed,
    setTerminalHeight,
    setAppSettingsOpen,
  } = appStore.getState();

  const projectDisplayName = useCallback(
    (source: ProjectSource): string => {
      if (source.kind === "sample") {
        return sampleProjects.find((sample) => sample.id === source.id)?.title ?? source.id;
      }
      return inlineProjectName(source.files.map((file) => file.name));
    },
    [sampleProjects],
  );

  const {
    visibleLayerIds,
    selectedLayerId,
    layerOpacities,
    layerColors,
    viewMode,
    setViewMode,
    displayUnit,
    gridStep,
    setGridStep,
    gridStyle,
    setGridStyle,
    viewerCursor,
    viewerZoom,
    viewerTool,
    setViewerTool,
    viewerMeasureMm,
    viewerMeasureAngleDeg,
    flipHorizontal,
    setFlipHorizontal,
    handleViewerStatus,
    toggleLayerVisibility,
    showAllLayers,
    hideAllLayers,
    selectLayer,
    setLayerOpacity,
    setLayerColor,
    resetLayerColor,
    handleUnitChange,
  } = useLayerViewState();

  // ── Derived: active operation drives the shared viewer / simulation ─────────
  const displayChains = activePreview?.displayChains ?? EMPTY_CHAINS;
  const displayMesh = activePreview?.displayMesh ?? null;
  const job = activePreview?.job ?? null;
  const showHatch = activePreview?.showHatch ?? false;
  const camDrillMode = activePreview?.drillMode ?? false;
  const millLayerType = useMemo(() => {
    if (activeOp !== "mill" || !project || !activePreview?.layerId) {
      return null;
    }
    return project.readResult.layers.find((l) => l.id === activePreview.layerId)?.type ?? null;
  }, [activeOp, project, activePreview?.layerId]);
  const previewStale = activePreview?.previewStale ?? false;
  const generatingExposure = activePreview?.generating ?? false;
  const engraveLengthMm = activePreview?.engraveLengthMm ?? 0;
  const simDurationSec = activePreview?.simDurationSec ?? 0;
  const simMotion = activePreview?.simMotion ?? null;
  const feedRate = activePreview?.feedRate ?? DEFAULT_EXPOSURE_SETTINGS.feedRate;
  const camSpotDiameterSource = activePreview?.spotDiameterSource;
  const camToolDiameterSource = activePreview?.toolDiameterSource;

  const {
    profilesData,
    persistProfiles,
    assignProfile,
    machineStatus,
    machineBusy,
    machineConsoleRef,
    terminalBinding,
    jobBinding,
    sdBinding,
    pendingSdUpload,
    setPendingSdUpload,
    sdUploadStatus,
    setSdUploadStatus,
    sdUploadProgress,
    setSdUploadProgress,
    gcodeFiles,
    selectedGcodeId,
    setSelectedGcodeId,
    liveExecutionProgressRef,
    liveExecutionStreamingRef,
    liveExecutionSentRef,
    liveExecutionTickRef,
    handleStreamUiFrame,
    handleMachineStatus,
    handleTerminalBinding,
    handleJobBinding,
    handleSdBinding,
    sharedProfileWarning,
    refreshGcodeFiles,
    selectMachineGcode,
    handleSendToMachine,
    handleSendAndRun,
    handleSendToSd,
    handleDeleteGcodeFile,
    machineFooterLine,
    machineChip,
  } = useMachineBridge({ projectDisplayName });

  const {
    simOpen,
    simPlaying,
    simProgress,
    simSpeed,
    setSimSpeed,
    showGcodeMinimap,
    setShowGcodeMinimap,
    exposureSimRef,
    camSimUiRef,
    camSimActive,
    gcodeMinimapRef,
    gcodeSimMapRef,
    handleCamSimComplete,
    handleStartSim,
    handleCloseSim,
    handleSimPlayPause,
    handleSimReset,
    handleSimProgressChange,
  } = useCamSimControls({ viewerActionsRef });

  const {
    fileInputRef,
    projectInputRef,
    recentProjects,
    bootstrapping,
    loading,
    loadingPhase,
    loadingFileCount,
    loadingSample,
    initialOps,
    workspaceEpoch,
    loadFiles,
    loadSample,
    handleSaveProject,
    handleOpenProject,
    handleProjectFileInput,
    handleOpenRecent,
    handleRemoveRecent,
    handleNewProject,
  } = useProjectSession({ projectDisplayName });

  const handleRegisterPlacement = useCallback((handlers: PlacementHandlers | null) => {
    placementHandlersRef.current = handlers;
  }, []);

  const handleRegisterCamRibbon = useCallback((handlers: CamRibbonHandlers | null) => {
    camRibbonHandlersRef.current = handlers;
  }, []);

  const handlePlacementChange = useCallback((nextX: number, nextY: number) => {
    placementHandlersRef.current?.setPlace(nextX, nextY);
  }, []);

  const handlePlacementCommit = useCallback(() => {
    placementHandlersRef.current?.commit();
  }, []);

  const handleViewerActions = useCallback((actions: ViewerActions) => {
    viewerActionsRef.current = actions;
  }, []);

  // H / M / A — pan / length / angle (2D tools; ignored while typing).
  useEffect(() => {
    if (!project) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "h") {
        setViewerTool("pan");
      } else if (key === "m") {
        setViewerTool("measure-distance");
      } else if (key === "a") {
        setViewerTool("measure-angle");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [project, setViewerTool]);

  const handleRibbonGenerate = useCallback(() => {
    camRibbonHandlersRef.current?.generate();
  }, []);

  const handleRibbonToggleHatch = useCallback(() => {
    camRibbonHandlersRef.current?.toggleHatch();
  }, []);

  const boardScene = useMemo(() => {
    if (!project) {
      return null;
    }

    const exposureLayerId = activePreview?.layerId ?? null;
    const opacities =
      showHatch && exposureLayerId
        ? {
            ...layerOpacities,
            [exposureLayerId]: Math.min(layerOpacities[exposureLayerId] ?? 100, 40),
          }
        : layerOpacities;

    return buildBoardScene(project, viewMode, visibleLayerIds, opacities, layerColors);
  }, [
    project,
    viewMode,
    visibleLayerIds,
    layerOpacities,
    layerColors,
    showHatch,
    activePreview?.layerId,
  ]);

  const camOverlayVisible =
    workspaceMode !== "board" &&
    showHatch &&
    !camSimActive &&
    !liveRunActive &&
    displayChains.length > 0;

  const machineOverlay = useMemo<{
    head: [number, number] | null;
    area: [number, number, number, number] | null;
    zero: [number, number] | null;
  }>(() => {
    const empty = { head: null, area: null, zero: null };
    // Do not require displayChains: layer toggles / CAM regen briefly clear them and
    // used to null the bed → 3D table snapped to the board AABB.
    if (!job || !project) {
      return empty;
    }

    const units = project.sourceUnits;
    const origin = activePreview?.settings.origin;
    // Live placeX/Y from settings so panel edits and Alt-drag move the bed
    // immediately — G-code catches up on the next regenerate.
    const overlayJob =
      job.originAnchorMm && origin?.mode === "absolute"
        ? {
            ...job,
            originAnchorMm: {
              ...job.originAnchorMm,
              placeX: origin.placeX,
              placeY: origin.placeY,
            },
          }
        : job;

    const zero = jobMmToDisplay(0, 0, overlayJob, displayChains, units);
    if (!zero) {
      return empty;
    }

    let area: [number, number, number, number] | null = null;
    const wa = machineStatus.workAreaMm;
    if (wa && wa.width > 0 && wa.height > 0) {
      // Stable bed = work zero + machine size in source units (not chain AABB).
      const w = mmToSourceUnits(wa.width, units);
      const h = mmToSourceUnits(wa.height, units);
      const bedZero =
        jobMmToDisplay(0, 0, overlayJob, displayChains, units, {
          keepGcodeOrientation: true,
        }) ?? zero;
      // Display Y is -plotY: machine +Y shrinks display Y.
      area = [bedZero[0], bedZero[1] - h, bedZero[0] + w, bedZero[1]];
    }

    let head: [number, number] | null = null;
    if (liveRunActive) {
      // Toolhead during live run is driven from streamed G-code in BoardViewer
      // (wpos is not polled while commandBusy / streaming).
    }
    // Idle: only work-zero crosshair — do not park a cutter disc on the board corner.

    return { head, area, zero };
  }, [
    job,
    displayChains,
    project,
    machineStatus.workAreaMm,
    liveRunActive,
    activePreview?.settings.origin,
  ]);

  const renderWorkspace = (op: OperationKind) =>
    project ? (
      <OperationWorkspace
        key={`${op}-${workspaceEpoch}`}
        kind={op}
        project={project}
        viewMode={viewMode}
        onRequestViewMode={setViewMode}
        tool={getAssignedProfile(profilesData, op).tool}
        active={activeOp === op}
        camDisabled={machineBusy}
        panelLayerId={selectedLayerId}
        onGoToMachine={() => void handleSendToMachine()}
        onSendAndRun={() => void handleSendAndRun()}
        onSendToSd={handleSendToSd}
        machineConnected={machineStatus.connected}
        sendStatus={sdUploadStatus}
        onPreview={setPreview}
        onError={setError}
        initial={initialOps[op]}
        onRegisterPlacement={activeOp === op ? handleRegisterPlacement : undefined}
        onRegisterCamRibbon={activeOp === op ? handleRegisterCamRibbon : undefined}
      />
    ) : null;

  useEffect(() => {
    if (!isTauri()) {
      return;
    }
    void syncNativeAppMenu({
      t,
      loading: loading || bootstrapping,
      hasProject: project !== null,
      recentProjects,
      samples: sampleProjects,
      actions: {
        openGerbers: () => fileInputRef.current?.click(),
        openProject: () => void handleOpenProject(),
        saveProject: () => void handleSaveProject(),
        newProject: handleNewProject,
        openRecent: (id) => void handleOpenRecent(id),
        loadSample: (sampleId) => void loadSample(sampleId),
        openAppSettings: () => setAppSettingsOpen(true),
        openHelp: () => setHelpOpen(true),
      },
    }).catch((err) => {
      console.warn("Failed to sync native app menu:", err);
    });
  }, [
    t,
    locale,
    loading,
    bootstrapping,
    project,
    recentProjects,
    sampleProjects,
  ]);

  return (
    <main className="app-shell">
      <AppToolbar
        loading={loading || bootstrapping}
        hasProject={project !== null}
        samples={sampleProjects}
        recentProjects={recentProjects}
        gridStep={gridStep}
        gridStyle={gridStyle}
        displayUnit={displayUnit}
        onOpen={() => fileInputRef.current?.click()}
        onGoHome={handleNewProject}
        onLoadSample={(sampleId) => void loadSample(sampleId)}
        onOpenRecent={(id) => void handleOpenRecent(id)}
        onSaveProject={() => void handleSaveProject()}
        onOpenProject={() => void handleOpenProject()}
        onNewProject={handleNewProject}
        onGridStepChange={setGridStep}
        onGridStyleChange={setGridStyle}
        onUnitChange={handleUnitChange}
        workspaceMode={workspaceMode}
        onWorkspaceModeChange={setWorkspaceMode}
        leftPanelCollapsed={leftPanelCollapsed}
        rightPanelCollapsed={rightPanelCollapsed}
        terminalCollapsed={terminalCollapsed}
        onLeftPanelToggle={() => setLeftPanelCollapsed((prev) => !prev)}
        onRightPanelToggle={() => setRightPanelCollapsed((prev) => !prev)}
        onTerminalToggle={() => setTerminalCollapsed((prev) => !prev)}
        onOpenAppSettings={() => setAppSettingsOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        useNativeFileMenu={isTauri()}
        viewerTool={viewerTool}
        onViewerToolChange={setViewerTool}
        activeOp={activeOp}
        onActiveOpChange={setActiveOp}
        processMenuDisabled={machineBusy}
        machineConnected={Boolean(jobBinding?.connected ?? machineStatus.connected)}
        machineConnecting={Boolean(jobBinding?.connecting)}
        machineConnectDisabled={
          !jobBinding || jobBinding.connectDisabled || machineBusy
        }
        machineProfileName={jobBinding?.profileName ?? null}
        machineStatusLabel={machineChip?.secondary ?? machineChip?.primary ?? null}
        onMachineConnectToggle={
          jobBinding ? () => jobBinding.onConnectToggle() : undefined
        }
        onGenerate={handleRibbonGenerate}
        onTogglePath={handleRibbonToggleHatch}
        onStartSim={handleStartSim}
        onFitView={() => viewerActionsRef.current?.fitView()}
        onResetView={() => viewerActionsRef.current?.resetView()}
        flipHorizontal={flipHorizontal}
        onFlipHorizontalChange={setFlipHorizontal}
        pathVisible={showHatch}
        simActive={camSimActive}
        generating={generatingExposure}
        generateDisabled={
          machineBusy ||
          !activePreview?.layerId ||
          generatingExposure
        }
        pathDisabled={
          machineBusy ||
          generatingExposure ||
          (activePreview?.engraveLineCount ?? 0) === 0 ||
          simOpen
        }
        simDisabled={
          machineBusy ||
          generatingExposure ||
          (activePreview?.engraveLineCount ?? 0) === 0 ||
          previewStale
        }
        simLabelKey={
          activeOp === "mill" && millLayerType === "outline"
            ? "exposure.simulateOutline"
            : activeOp === "mill" && millLayerType === "drill"
              ? "exposure.simulateDrill"
              : "exposure.simulate"
        }
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        accept=".gbr,.gtl,.gbl,.gko,.gts,.gbs,.gto,.gbo,.drl,.GTL,.GBL,.GKO,.GTS,.GBS,.GTO,.GBO,.DRL"
        onChange={(event) => void loadFiles(event.target.files)}
      />
      <input
        ref={projectInputRef}
        type="file"
        hidden
        accept=".json,.gerber-expose.json,application/json"
        onChange={(event) => {
          void handleProjectFileInput(event.target.files);
          event.target.value = "";
        }}
      />

      {loading || bootstrapping ? (
        <LoadingSplash
          phase={loadingPhase}
          fileCount={loadingFileCount}
          sampleLoad={loadingSample}
        />
      ) : null}

      {!project && !bootstrapping && !loading ? (
        <StartScreen
          loading={loading}
          samples={sampleProjects}
          recentProjects={recentProjects}
          onFiles={(files) => void loadFiles(files)}
          onLoadSample={(sampleId) => void loadSample(sampleId)}
          onOpenRecent={(id) => void handleOpenRecent(id)}
          onRemoveRecent={(id) => void handleRemoveRecent(id)}
          onOpenProject={() => void handleOpenProject()}
        />
      ) : project ? (
        <div className="workspace-stack">
          <div className="workspace">
            <ResizablePanel
              side="left"
              title={workspaceMode === "run" ? t("machine.filesTitle") : t("panels.layers")}
              defaultWidth={300}
              collapsed={leftPanelCollapsed}
              onExpand={() => setLeftPanelCollapsed(false)}
            >
              <div hidden={workspaceMode === "run"} className="left-panel-slot">
                <LayerPanel
                  layers={project.readResult.layers}
                  visibleLayerIds={visibleLayerIds}
                  selectedLayerId={selectedLayerId}
                  exposureLayerId={activePreview?.layerId ?? null}
                  layerOpacities={layerOpacities}
                  layerColors={layerColors}
                  onToggleVisibility={toggleLayerVisibility}
                  onShowAll={showAllLayers}
                  onHideAll={hideAllLayers}
                  onSelectLayer={selectLayer}
                  onOpacityChange={setLayerOpacity}
                  onColorChange={setLayerColor}
                  onColorReset={resetLayerColor}
                />
              </div>
              <div hidden={workspaceMode !== "run"} className="left-panel-slot">
                <MachineFilesPanel
                  files={gcodeFiles}
                  selectedId={selectedGcodeId}
                  disabled={machineBusy}
                  jobBinding={jobBinding}
                  sdBinding={sdBinding}
                  sdGrblState={machineStatus.grblState?.toLowerCase().split(":")[0] ?? null}
                  sdControllerActive={machineStatus.sdActive}
                  pendingSdUpload={pendingSdUpload}
                  onSdUploadDone={() => setPendingSdUpload(null)}
                  onSdStatus={setSdUploadStatus}
                  onSdProgress={setSdUploadProgress}
                  onSelect={(id) => void selectMachineGcode(id)}
                  onDelete={(id) => void handleDeleteGcodeFile(id)}
                />
              </div>
            </ResizablePanel>

            <section className="center-stage">
              <div className="center-stage__viewer">
                {(camSimActive || liveRunActive) && showGcodeMinimap && job ? (
                  <GcodeSimMinimap ref={gcodeMinimapRef} job={job} />
                ) : null}
                <BoardViewer
                  boardScene={boardScene}
                  camChains={displayChains}
                  camMesh={displayMesh}
                  camOverlayVisible={camOverlayVisible}
                  camSimActive={camSimActive}
                  liveExecutionActive={liveRunActive}
                  liveExecutionProgressRef={liveExecutionProgressRef}
                  liveExecutionStreamingRef={liveExecutionStreamingRef}
                  liveExecutionSentRef={liveExecutionSentRef}
                  liveExecutionTickRef={liveExecutionTickRef}
                  camSimPlaying={simPlaying}
                  camSimProgress={simProgress}
                  camSimSpeed={simSpeed}
                  camSimFeedRate={feedRate}
                  camSimLengthMm={engraveLengthMm}
                  camSimDurationSec={simDurationSec}
                  camSimMotion={simMotion}
                  camJob={job}
                  camSimUiRef={camSimUiRef}
                  gcodeSimMapRef={gcodeSimMapRef}
                  onCamSimComplete={handleCamSimComplete}
                  camSpotDiameterSource={camSpotDiameterSource}
                  camToolDiameterSource={camToolDiameterSource}
                  camDrillMode={camDrillMode}
                  headMarkerSource={machineOverlay.head}
                  workAreaSource={machineOverlay.area}
                  workZeroSource={machineOverlay.zero}
                  camSimShowHead
                  viewMode={viewMode}
                  viewBox={project.viewBox}
                  sourceUnits={project.sourceUnits}
                  unit={displayUnit}
                  gridStep={gridStep}
                  gridStyle={gridStyle}
                  flipHorizontal={flipHorizontal}
                  viewerTool={viewerTool}
                  placementActive={
                    (activePreview?.settings.origin?.mode ?? "current") === "absolute"
                  }
                  placeX={activePreview?.settings.origin?.placeX ?? 0}
                  placeY={activePreview?.settings.origin?.placeY ?? 0}
                  onPlacementChange={handlePlacementChange}
                  onPlacementCommit={handlePlacementCommit}
                  onStatusChange={handleViewerStatus}
                  onRegisterActions={handleViewerActions}
                />
                <div className="viewer-islands-bar">
                  <ViewSideIsland viewMode={viewMode} onViewModeChange={setViewMode} />
                  {liveRunActive ? (
                    <LiveRunIsland
                      progress={
                        machineStatus.progressTotal > 0
                          ? machineStatus.progressSent / machineStatus.progressTotal
                          : 0
                      }
                      durationSec={simDurationSec > 0 ? simDurationSec : 0}
                      paused={Boolean(jobBinding?.paused)}
                      canPause={Boolean(jobBinding?.canPause)}
                      pauseDisabled={!jobBinding || jobBinding.pauseDisabled}
                      onPauseResume={() => jobBinding?.onPauseResume()}
                      stopDisabled={!jobBinding || jobBinding.stopDisabled}
                      onStop={() => jobBinding?.onStop()}
                      canEmergencyStop={Boolean(jobBinding?.canEmergencyStop)}
                      emergencyStopDisabled={!jobBinding || jobBinding.emergencyStopDisabled}
                      onEmergencyStop={() => jobBinding?.onEmergencyStop()}
                      showMinimap={showGcodeMinimap}
                      onToggleMinimap={() => setShowGcodeMinimap((prev) => !prev)}
                    />
                  ) : camSimActive ? (
                    <ExposureSimIsland
                      ref={exposureSimRef}
                      playing={simPlaying}
                      progress={simProgress}
                      speed={simSpeed}
                      engraveLengthMm={engraveLengthMm}
                      feedRate={feedRate}
                      simDurationSec={simDurationSec}
                      isDrillMode={activeOp === "mill" && millLayerType === "drill"}
                      isOutlineMode={activeOp === "mill" && millLayerType === "outline"}
                      disabled={previewStale || generatingExposure}
                      onPlayPause={handleSimPlayPause}
                      onReset={handleSimReset}
                      onProgressChange={handleSimProgressChange}
                      onSpeedChange={setSimSpeed}
                      onClose={handleCloseSim}
                      showMinimap={showGcodeMinimap}
                      onToggleMinimap={() => setShowGcodeMinimap((prev) => !prev)}
                    />
                  ) : null}
                </div>
              </div>
            </section>

            <ResizablePanel
              side="right"
              title={workspaceMode === "run" ? t("panels.machine") : t("panels.operation")}
              defaultWidth={340}
              collapsed={rightPanelCollapsed}
              hidden={workspaceMode === "board"}
              onExpand={() => setRightPanelCollapsed(false)}
            >
              <div
                className="right-panel right-panel--machine"
                hidden={workspaceMode !== "run"}
                aria-hidden={workspaceMode !== "run"}
              >
                <MachinePanel
                  profilesData={profilesData}
                  onProfilesChange={persistProfiles}
                  profileId={profilesData.assignments[activeOp]}
                  onSelectProfile={(id) => assignProfile(activeOp, id)}
                  panelActive
                  consoleRef={machineConsoleRef}
                  onTerminalBinding={handleTerminalBinding}
                  onJobBinding={handleJobBinding}
                  onSdBinding={handleSdBinding}
                  onStatusChange={(snapshot) => handleMachineStatus(activeOp, snapshot)}
                  onStreamUiFrame={(progress, streaming) =>
                    handleStreamUiFrame(activeOp, progress, streaming)
                  }
                  sharedWarning={sharedProfileWarning}
                />
              </div>
              <div
                className="right-panel"
                hidden={workspaceMode !== "path"}
                aria-hidden={workspaceMode !== "path"}
              >
                <div className="right-panel__content">
                  <div className="right-panel__cam">
                    {OPERATION_KINDS.map((op) => (
                      <div
                        key={op}
                        className="right-panel__workspace"
                        hidden={activeOp !== op}
                        aria-hidden={activeOp !== op}
                      >
                        {renderWorkspace(op)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </ResizablePanel>
          </div>

          <MachineTerminalDock
            consoleRef={machineConsoleRef}
            binding={terminalBinding}
            collapsed={terminalCollapsed}
            height={terminalHeight}
            onHeightChange={setTerminalHeight}
          />

        </div>
      ) : null}

      {appSettingsOpen ? (
        <AppSettingsModal
          onClose={() => setAppSettingsOpen(false)}
          onStoragePathChange={() => {
            setSelectedGcodeId(null);
            void refreshGcodeFiles();
          }}
        />
      ) : null}

      <AppStatusBar
        unit={displayUnit}
        cursor={viewerCursor}
        zoom={project ? viewerZoom : 100}
        measureMm={project ? viewerMeasureMm : null}
        measureAngleDeg={project ? viewerMeasureAngleDeg : null}
        workspaceMode={project ? workspaceMode : "path"}
        hasProject={project !== null}
        machineLine={machineFooterLine}
        chip={machineChip}
        streaming={Boolean(jobBinding?.streaming || machineStatus.streaming)}
        paused={Boolean(jobBinding?.paused)}
        canPause={Boolean(jobBinding?.canPause)}
        pauseDisabled={!jobBinding || jobBinding.pauseDisabled}
        stopDisabled={!jobBinding || jobBinding.stopDisabled}
        canEmergencyStop={Boolean(jobBinding?.canEmergencyStop)}
        emergencyStopDisabled={!jobBinding || jobBinding.emergencyStopDisabled}
        onPauseResume={() => jobBinding?.onPauseResume()}
        onStop={() => jobBinding?.onStop()}
        onEmergencyStop={() => jobBinding?.onEmergencyStop()}
        onFocusRun={() => setWorkspaceMode("run")}
        message={
          loading || bootstrapping
            ? t(`load.${loadingPhase}`)
            : generatingExposure || previewStale
              ? t("exposure.generatingGcode")
              : project
                ? t("common.ready")
                : t("status.dropHint")
        }
      />

      <ToastHost />

      {helpOpen ? <HelpModal onClose={() => setHelpOpen(false)} /> : null}

      {sdUploadStatus ? (
        <div className="upload-toast">
          <div className="upload-toast__row">
            <span className="cam-panel__spinner" aria-hidden />
            <span className="upload-toast__label">{sdUploadStatus}</span>
            {sdUploadProgress !== null ? (
              <span className="upload-toast__pct">{Math.round(sdUploadProgress * 100)}%</span>
            ) : null}
          </div>
          {sdUploadProgress !== null ? (
            <div className="upload-toast__bar">
              <div
                className="upload-toast__fill"
                style={{ width: `${Math.round(sdUploadProgress * 100)}%` }}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}

export default App;
