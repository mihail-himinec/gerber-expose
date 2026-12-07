import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { DraftingCompass, Hand, Plug, Ruler, Unplug } from "lucide-react";
import {
  GRID_STEP_OPTIONS,
  type DisplayUnit,
  unitDisplayName,
  unitLabel,
} from "../lib/viewer/units";
import { GRID_STYLES, type GridStyle } from "../lib/viewer/gridStyle";
import type { Locale } from "../i18n";
import type { SampleProject } from "../lib/gerber/loadSamples";
import type { RecentProjectMeta } from "../lib/project/recentProjects";
import { buildSampleMenuItem } from "../lib/gerber/sampleMenu";
import type { OperationKind } from "../lib/machine";
import type { WorkspaceMode } from "../lib/ui/panelPrefs";
import { usePanelPref, type ViewerSceneMode } from "../lib/ui/panelPrefs";
import type { MenuItem } from "./ui/Menu";
import { useI18n } from "../i18n";
import { BrandMark } from "./BrandMark";
import { ProcessWorkspaceMenu } from "./ProcessWorkspaceMenu";
import { Picker } from "./ui/FormControls";
import { Menu } from "./ui/Menu";
import type { ViewerTool } from "./ViewerToolsIsland";

function isMacTitlebarOverlay(): boolean {
  if (!isTauri()) {
    return false;
  }
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData?.platform;
  if (platform) {
    return platform === "macOS";
  }
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

let lastTitlebarZoomAt = 0;

/** Overlay chrome: drag / dblclick-zoom (native titlebar is gone). */
function handleTitlebarMouseDown(event: ReactMouseEvent) {
  if (!isTauri() || event.button !== 0) {
    return;
  }
  // Don't start a drag when the user is using a control.
  const target = event.target as HTMLElement | null;
  if (
    target?.closest(
      "button, a, input, select, textarea, [role='button'], [role='menuitem'], [role='option'], .ui-dropdown",
    )
  ) {
    return;
  }
  // One handler only — stop bubbling so we don't toggleMaximize 2–3 times.
  event.preventDefault();
  event.stopPropagation();
  if (event.detail === 2) {
    const now = Date.now();
    if (now - lastTitlebarZoomAt < 500) {
      return;
    }
    lastTitlebarZoomAt = now;
    void getCurrentWindow().toggleMaximize();
    return;
  }
  void getCurrentWindow().startDragging();
}

export type { WorkspaceMode };

export type MachineChipTone = "offline" | "idle" | "run" | "alarm";

export interface MachineStatusChip {
  tone: MachineChipTone;
  connected: boolean;
  primary: string;
  secondary: string | null;
  detail: string | null;
}

const WORKSPACE_MODES: WorkspaceMode[] = ["board", "path", "run"];

interface AppToolbarProps {
  loading: boolean;
  hasProject: boolean;
  samples: SampleProject[];
  recentProjects: RecentProjectMeta[];
  gridStep: number;
  gridStyle: GridStyle;
  displayUnit: DisplayUnit;
  workspaceMode?: WorkspaceMode;
  onWorkspaceModeChange?: (mode: WorkspaceMode) => void;
  activeOp?: OperationKind;
  onActiveOpChange?: (op: OperationKind) => void;
  processMenuDisabled?: boolean;
  machineConnected?: boolean;
  machineConnecting?: boolean;
  machineConnectDisabled?: boolean;
  machineProfileName?: string | null;
  machineStatusLabel?: string | null;
  onMachineConnectToggle?: () => void;
  onGenerate?: () => void;
  onTogglePath?: () => void;
  onStartSim?: () => void;
  onFitView?: () => void;
  onResetView?: () => void;
  flipHorizontal?: boolean;
  onFlipHorizontalChange?: (flip: boolean) => void;
  viewerTool?: ViewerTool;
  onViewerToolChange?: (tool: ViewerTool) => void;
  pathVisible?: boolean;
  simActive?: boolean;
  generating?: boolean;
  generateDisabled?: boolean;
  pathDisabled?: boolean;
  simDisabled?: boolean;
  simLabelKey?: "exposure.simulate" | "exposure.simulateDrill" | "exposure.simulateOutline";
  onOpen: () => void;
  onGoHome: () => void;
  onLoadSample: (sampleId: string) => void;
  onOpenRecent: (id: string) => void;
  onSaveProject: () => void;
  onOpenProject: () => void;
  onNewProject: () => void;
  onGridStepChange: (step: number) => void;
  onGridStyleChange: (style: GridStyle) => void;
  onUnitChange: (unit: DisplayUnit) => void;
  leftPanelCollapsed?: boolean;
  rightPanelCollapsed?: boolean;
  terminalCollapsed?: boolean;
  onLeftPanelToggle?: () => void;
  onRightPanelToggle?: () => void;
  onTerminalToggle?: () => void;
  onOpenAppSettings?: () => void;
  onOpenHelp?: () => void;
  /** When true, Open / Project live in the native app menu instead of the toolbar. */
  useNativeFileMenu?: boolean;
}

export function AppToolbar({
  loading,
  hasProject,
  samples,
  recentProjects,
  gridStep,
  gridStyle,
  displayUnit,
  workspaceMode = "path",
  onWorkspaceModeChange,
  activeOp = "exposure",
  onActiveOpChange,
  processMenuDisabled = false,
  machineConnected = false,
  machineConnecting = false,
  machineConnectDisabled = false,
  machineProfileName = null,
  machineStatusLabel = null,
  onMachineConnectToggle,
  onGenerate,
  onTogglePath,
  onStartSim,
  onFitView,
  onResetView,
  flipHorizontal = false,
  onFlipHorizontalChange,
  viewerTool = "pan",
  onViewerToolChange,
  pathVisible = false,
  simActive = false,
  generating = false,
  generateDisabled = false,
  pathDisabled = false,
  simDisabled = false,
  simLabelKey = "exposure.simulate",
  onOpen,
  onGoHome,
  onLoadSample,
  onOpenRecent,
  onSaveProject,
  onOpenProject,
  onNewProject,
  onGridStepChange,
  onGridStyleChange,
  onUnitChange,
  leftPanelCollapsed = false,
  rightPanelCollapsed = false,
  terminalCollapsed = true,
  onLeftPanelToggle,
  onRightPanelToggle,
  onTerminalToggle,
  onOpenAppSettings,
  onOpenHelp,
  useNativeFileMenu = false,
}: AppToolbarProps) {
  const { t, locale, setLocale } = useI18n();
  const [sceneMode, setSceneMode] = usePanelPref("viewerSceneMode");
  const [explode, setExplode] = usePanelPref("viewerExplode");
  const unitSuffix = unitLabel(displayUnit);
  const showRibbon = hasProject && Boolean(onActiveOpChange);
  // Process rail always; grid only in 2D; CAM on Path; machine link on Run.
  const showGridTools = showRibbon && sceneMode !== "3d";
  const showViewerTools = showRibbon && sceneMode !== "3d" && Boolean(onViewerToolChange);
  const showExplode = showRibbon && sceneMode === "3d";
  const showProcessMenu = showRibbon;
  const showPathTools = showRibbon && workspaceMode === "path";
  const showRunTools = showRibbon && workspaceMode === "run";
  const macTitlebarOverlay = isMacTitlebarOverlay();

  const recentMenuItem: MenuItem =
    recentProjects.length === 0
      ? { label: t("toolbar.openRecent"), disabled: true, children: [] }
      : {
          label: t("toolbar.openRecent"),
          disabled: loading,
          children: recentProjects.map((recent) => ({
            label: recent.name,
            onClick: () => onOpenRecent(recent.id),
            disabled: loading,
          })),
        };

  return (
    <header
      className={`app-toolbar${showRibbon ? " app-toolbar--ribbon" : ""}${
        macTitlebarOverlay ? " app-toolbar--mac-overlay" : ""
      }`}
    >
      <div
        className="toolbar-row toolbar-row--app"
        onMouseDown={macTitlebarOverlay ? handleTitlebarMouseDown : undefined}
      >
        {/* Hit target under controls; drag/zoom handled once on the row above. */}
        {macTitlebarOverlay ? <div className="toolbar-titlebar-drag" aria-hidden /> : null}
        <div className="toolbar-left">
          <div className="toolbar-brand">
            <button
              type="button"
              className="toolbar-brand__home"
              onClick={onGoHome}
              disabled={loading}
              aria-label={t("toolbar.goHome")}
            >
              <BrandMark />
            </button>
            <span className="toolbar-brand__title">Gerber Expose</span>
          </div>

          {!useNativeFileMenu ? (
            <div className="toolbar-left__actions">
              <button type="button" className="toolbar-text-btn" onClick={onOpen} disabled={loading}>
                <IconFolderOpen />
                <span>{loading ? t("common.loading") : t("toolbar.open")}</span>
              </button>

              <Menu
                triggerClassName="toolbar-text-btn"
                ariaLabel={t("toolbar.projectMenu")}
                trigger={
                  <>
                    <IconSave />
                    <span>{t("toolbar.project")}</span>
                    <IconChevronDown />
                  </>
                }
                items={[
                  {
                    label: t("toolbar.saveProject"),
                    onClick: onSaveProject,
                    disabled: loading || !hasProject,
                  },
                  {
                    label: t("toolbar.openProject"),
                    onClick: onOpenProject,
                    disabled: loading,
                  },
                  {
                    label: t("toolbar.newProject"),
                    onClick: onNewProject,
                    disabled: loading || !hasProject,
                  },
                  recentMenuItem,
                  buildSampleMenuItem(samples, onLoadSample, loading, t),
                ]}
              />
            </div>
          ) : null}
        </div>

        <div className="toolbar-right">
          {!showRibbon ? (
            <Picker
              className="ui-dropdown--toolbar"
              face={
                <>
                  <span className="ui-dropdown__muted">{t("toolbar.unit")}</span>
                  <span className="ui-dropdown__value">{unitDisplayName(displayUnit)}</span>
                </>
              }
              value={displayUnit}
              options={[
                { value: "mm", label: "MM" },
                { value: "mil", label: "MIL" },
                { value: "inch", label: "INCH" },
              ]}
              onChange={(value) => onUnitChange(value as DisplayUnit)}
              ariaLabel={t("toolbar.unitPicker")}
            />
          ) : null}

          <Picker
            className="ui-dropdown--toolbar"
            face={t(`lang.${locale}`)}
            value={locale}
            options={[
              { value: "ru", label: t("lang.ru") },
              { value: "en", label: t("lang.en") },
            ]}
            onChange={(value) => setLocale(value as Locale)}
            ariaLabel={t("lang.label")}
          />

          {onOpenHelp ? (
            <button
              type="button"
              className="toolbar-icon-btn"
              onClick={onOpenHelp}
              disabled={loading}
              title={t("toolbar.help")}
              aria-label={t("toolbar.help")}
            >
              <IconHelp />
            </button>
          ) : null}

          {!useNativeFileMenu && onOpenAppSettings ? (
            <button
              type="button"
              className="toolbar-icon-btn"
              onClick={onOpenAppSettings}
              disabled={loading}
              title={t("toolbar.appSettings")}
              aria-label={t("toolbar.appSettings")}
            >
              <IconSettings />
            </button>
          ) : null}

          {hasProject && (onLeftPanelToggle || onRightPanelToggle || onTerminalToggle) ? (
            <>
              <div className="toolbar-divider" aria-hidden />
              <div className="toolbar-panel-toggles" role="group" aria-label={t("panels.layout")}>
                {onLeftPanelToggle ? (
                  <ToolbarPanelToggle
                    active={!leftPanelCollapsed}
                    label={
                      leftPanelCollapsed
                        ? workspaceMode === "run"
                          ? t("panels.showJobs")
                          : t("panels.showLayers")
                        : workspaceMode === "run"
                          ? t("panels.hideJobs")
                          : t("panels.hideLayers")
                    }
                    onClick={onLeftPanelToggle}
                  >
                    <IconLayoutSidebarLeft />
                  </ToolbarPanelToggle>
                ) : null}
                {onRightPanelToggle && workspaceMode !== "board" ? (
                  <ToolbarPanelToggle
                    active={!rightPanelCollapsed}
                    label={
                      rightPanelCollapsed
                        ? workspaceMode === "run"
                          ? t("panels.showMachine")
                          : t("panels.showProperties")
                        : workspaceMode === "run"
                          ? t("panels.hideMachine")
                          : t("panels.hideProperties")
                    }
                    onClick={onRightPanelToggle}
                  >
                    <IconLayoutSidebarRight />
                  </ToolbarPanelToggle>
                ) : null}
                {onTerminalToggle ? (
                  <ToolbarPanelToggle
                    active={!terminalCollapsed}
                    label={terminalCollapsed ? t("panels.showTerminal") : t("panels.hideTerminal")}
                    onClick={onTerminalToggle}
                  >
                    <IconLayoutPanel />
                  </ToolbarPanelToggle>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>

      {showRibbon && onActiveOpChange ? (
        <div
          className={`toolbar-ribbon${showProcessMenu ? " toolbar-ribbon--with-process" : ""}`}
          aria-label={t("toolbar.tools")}
        >
          {showProcessMenu ? (
            <ProcessWorkspaceMenu
              value={activeOp}
              onChange={onActiveOpChange}
              disabled={processMenuDisabled || loading}
            />
          ) : null}

          <div className="toolbar-ribbon__panel">
            {onWorkspaceModeChange ? (
              <div className="toolbar-ribbon__tabs" role="tablist" aria-label={t("tabs.switcher")}>
                {WORKSPACE_MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    className={`toolbar-mode-tab${workspaceMode === mode ? " toolbar-mode-tab--active" : ""}`}
                    aria-selected={workspaceMode === mode}
                    onClick={() => onWorkspaceModeChange(mode)}
                  >
                    {t(`tabs.${mode}`)}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="toolbar-ribbon__tools">
          <div className="toolbar-ribbon-group" role="group" aria-label={t("viewer.sceneMode")}>
            <div className="toolbar-ribbon-group__tools">
              {(["2d", "3d"] as ViewerSceneMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`toolbar-ribbon-btn toolbar-ribbon-btn--labeled${
                    sceneMode === mode ? " toolbar-ribbon-btn--active" : ""
                  }`}
                  aria-pressed={sceneMode === mode}
                  title={t(mode === "2d" ? "viewer.scene2d" : "viewer.scene3d")}
                  aria-label={t(mode === "2d" ? "viewer.scene2d" : "viewer.scene3d")}
                  onClick={() => setSceneMode(mode)}
                >
                  {mode === "2d" ? <IconScene2d /> : <IconScene3d />}
                  <span className="toolbar-ribbon-btn__caption">
                    {t(mode === "2d" ? "viewer.scene2d" : "viewer.scene3d")}
                  </span>
                </button>
              ))}
            </div>
            <span className="toolbar-ribbon-group__label">{t("toolbar.ribbonGroupScene")}</span>
          </div>

          {showExplode ? (
            <div className="toolbar-ribbon-group" role="group" aria-label={t("viewer.explode")}>
              <div className="toolbar-ribbon-group__tools">
                <label className="toolbar-ribbon-explode" title={t("viewer.explode")}>
                  <IconExplodeLayers />
                  <input
                    type="range"
                    className="toolbar-ribbon-explode__range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={explode}
                    onChange={(event) => setExplode(Number(event.target.value))}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(explode * 100)}
                    aria-label={t("viewer.explode")}
                  />
                </label>
              </div>
              <span className="toolbar-ribbon-group__label">{t("toolbar.ribbonExplode")}</span>
            </div>
          ) : null}

          {showViewerTools ? (
            <div className="toolbar-ribbon-group" role="group" aria-label={t("toolbar.ribbonGroupTools")}>
              <div className="toolbar-ribbon-group__tools">
                <button
                  type="button"
                  className={`toolbar-ribbon-btn toolbar-ribbon-btn--labeled${
                    viewerTool === "pan" ? " toolbar-ribbon-btn--active" : ""
                  }`}
                  onClick={() => onViewerToolChange?.("pan")}
                  title={t("viewer.pan")}
                  aria-label={t("viewer.pan")}
                  aria-pressed={viewerTool === "pan"}
                >
                  <Hand size={15} strokeWidth={2} aria-hidden />
                  <span className="toolbar-ribbon-btn__caption">{t("toolbar.ribbonPan")}</span>
                </button>
                <button
                  type="button"
                  className={`toolbar-ribbon-btn toolbar-ribbon-btn--labeled${
                    viewerTool === "measure-distance" ? " toolbar-ribbon-btn--active" : ""
                  }`}
                  onClick={() => onViewerToolChange?.("measure-distance")}
                  title={t("viewer.measureDistance")}
                  aria-label={t("viewer.measureDistance")}
                  aria-pressed={viewerTool === "measure-distance"}
                >
                  <Ruler size={15} strokeWidth={2} aria-hidden />
                  <span className="toolbar-ribbon-btn__caption">{t("toolbar.ribbonMeasure")}</span>
                </button>
                <button
                  type="button"
                  className={`toolbar-ribbon-btn toolbar-ribbon-btn--labeled${
                    viewerTool === "measure-angle" ? " toolbar-ribbon-btn--active" : ""
                  }`}
                  onClick={() => onViewerToolChange?.("measure-angle")}
                  title={t("viewer.measureAngle")}
                  aria-label={t("viewer.measureAngle")}
                  aria-pressed={viewerTool === "measure-angle"}
                >
                  <DraftingCompass size={15} strokeWidth={2} aria-hidden />
                  <span className="toolbar-ribbon-btn__caption">{t("toolbar.ribbonAngle")}</span>
                </button>
              </div>
              <span className="toolbar-ribbon-group__label">{t("toolbar.ribbonGroupTools")}</span>
            </div>
          ) : null}

          <div className="toolbar-ribbon-group" role="group" aria-label={t("viewer.toolbar")}>
            <div className="toolbar-ribbon-group__tools">
              {onFitView ? (
                <button
                  type="button"
                  className="toolbar-ribbon-btn toolbar-ribbon-btn--labeled"
                  onClick={onFitView}
                  title={t("viewer.fitView")}
                  aria-label={t("viewer.fitView")}
                >
                  <IconMaximize />
                  <span className="toolbar-ribbon-btn__caption">{t("toolbar.ribbonFit")}</span>
                </button>
              ) : null}
              {onResetView ? (
                <button
                  type="button"
                  className="toolbar-ribbon-btn toolbar-ribbon-btn--labeled"
                  onClick={onResetView}
                  title={t("viewer.resetView")}
                  aria-label={t("viewer.resetView")}
                >
                  <IconRotateCcw />
                  <span className="toolbar-ribbon-btn__caption">{t("toolbar.ribbonReset")}</span>
                </button>
              ) : null}
              {onFlipHorizontalChange ? (
                <button
                  type="button"
                  className={`toolbar-ribbon-btn toolbar-ribbon-btn--labeled${
                    flipHorizontal ? " toolbar-ribbon-btn--active" : ""
                  }`}
                  onClick={() => onFlipHorizontalChange(!flipHorizontal)}
                  title={t("viewer.flipHorizontal")}
                  aria-label={t("viewer.flipHorizontal")}
                  aria-pressed={flipHorizontal}
                >
                  <IconFlipHorizontal />
                  <span className="toolbar-ribbon-btn__caption">{t("toolbar.ribbonFlip")}</span>
                </button>
              ) : null}
            </div>
            <span className="toolbar-ribbon-group__label">{t("toolbar.ribbonGroupView")}</span>
          </div>

          {showGridTools ? (
            <div
              className="toolbar-ribbon-group toolbar-ribbon-group--pickers"
              role="group"
              aria-label={t("toolbar.gridStyle")}
            >
              <div className="toolbar-ribbon-group__tools">
                {GRID_STYLES.map((style) => (
                  <button
                    key={style}
                    type="button"
                    className={`toolbar-ribbon-btn toolbar-ribbon-btn--labeled${
                      gridStyle === style ? " toolbar-ribbon-btn--active" : ""
                    }`}
                    title={t(style === "lines" ? "toolbar.gridStyleLines" : "toolbar.gridStylePlus")}
                    aria-label={t(
                      style === "lines" ? "toolbar.gridStyleLines" : "toolbar.gridStylePlus",
                    )}
                    aria-pressed={gridStyle === style}
                    onClick={() => onGridStyleChange(style)}
                  >
                    {style === "lines" ? <IconGridLines /> : <IconGridPlus />}
                    <span className="toolbar-ribbon-btn__caption">
                      {t(style === "lines" ? "toolbar.gridStyleLines" : "toolbar.gridStylePlus")}
                    </span>
                  </button>
                ))}
                <Picker
                  className="ui-dropdown--toolbar ui-dropdown--ribbon"
                  face={
                    <span className="toolbar-ribbon-picker-face">
                      <IconGridStep />
                      <span className="toolbar-ribbon-picker-face__caption">
                        {gridStep}
                        {unitSuffix}
                      </span>
                    </span>
                  }
                  value={gridStep}
                  options={GRID_STEP_OPTIONS[displayUnit].map((step) => ({
                    value: step,
                    label: `${step} ${unitSuffix}`,
                  }))}
                  onChange={(value) => onGridStepChange(Number(value))}
                  ariaLabel={t("toolbar.gridStep")}
                />
              </div>
              <span className="toolbar-ribbon-group__label">{t("toolbar.ribbonGroupGrid")}</span>
            </div>
          ) : null}

          <div
            className="toolbar-ribbon-group toolbar-ribbon-group--pickers"
            role="group"
            aria-label={t("toolbar.unitPicker")}
          >
            <div className="toolbar-ribbon-group__tools">
              <Picker
                className="ui-dropdown--toolbar ui-dropdown--ribbon"
                face={
                  <span className="toolbar-ribbon-picker-face">
                    <IconUnits />
                    <span className="toolbar-ribbon-picker-face__caption">
                      {unitDisplayName(displayUnit)}
                    </span>
                  </span>
                }
                value={displayUnit}
                options={[
                  { value: "mm", label: "MM" },
                  { value: "mil", label: "MIL" },
                  { value: "inch", label: "INCH" },
                ]}
                onChange={(value) => onUnitChange(value as DisplayUnit)}
                ariaLabel={t("toolbar.unitPicker")}
              />
            </div>
            <span className="toolbar-ribbon-group__label">{t("toolbar.ribbonGroupUnits")}</span>
          </div>

          {showPathTools ? (
            <div className="toolbar-ribbon-group" role="group" aria-label={t("exposure.generate")}>
              <div className="toolbar-ribbon-group__tools">
                <button
                  type="button"
                  className="toolbar-ribbon-btn toolbar-ribbon-btn--labeled toolbar-ribbon-btn--primary"
                  onClick={onGenerate}
                  disabled={loading || generateDisabled || !onGenerate}
                  aria-busy={generating}
                  title={generating ? t("exposure.generating") : t("exposure.generate")}
                  aria-label={generating ? t("exposure.generating") : t("exposure.generate")}
                >
                  {generating ? (
                    <span className="toolbar-ribbon-spinner" aria-hidden />
                  ) : (
                    <IconGenerate />
                  )}
                  <span className="toolbar-ribbon-btn__caption">{t("toolbar.ribbonGenerate")}</span>
                </button>
                <button
                  type="button"
                  className={`toolbar-ribbon-btn toolbar-ribbon-btn--labeled${
                    pathVisible ? " toolbar-ribbon-btn--active" : ""
                  }`}
                  onClick={onTogglePath}
                  disabled={loading || pathDisabled || !onTogglePath}
                  aria-pressed={pathVisible}
                  title={pathVisible ? t("exposure.hidePath") : t("exposure.showPath")}
                  aria-label={pathVisible ? t("exposure.hidePath") : t("exposure.showPath")}
                >
                  <IconPath />
                  <span className="toolbar-ribbon-btn__caption">{t("toolbar.ribbonPath")}</span>
                </button>
                <button
                  type="button"
                  className={`toolbar-ribbon-btn toolbar-ribbon-btn--labeled${
                    simActive ? " toolbar-ribbon-btn--active" : ""
                  }`}
                  onClick={onStartSim}
                  disabled={loading || simDisabled || !onStartSim}
                  aria-pressed={simActive}
                  title={t(simLabelKey)}
                  aria-label={t(simLabelKey)}
                >
                  <IconSim />
                  <span className="toolbar-ribbon-btn__caption">{t("toolbar.ribbonSim")}</span>
                </button>
              </div>
              <span className="toolbar-ribbon-group__label">{t("toolbar.ribbonGroupCam")}</span>
            </div>
          ) : null}

          {showRunTools ? (
            <div className="toolbar-ribbon-group" role="group" aria-label={t("machine.barLabel")}>
              <div className="toolbar-ribbon-group__tools">
                <button
                  type="button"
                  className={`toolbar-ribbon-btn toolbar-ribbon-btn--labeled toolbar-ribbon-btn--primary${
                    machineConnected ? " toolbar-ribbon-btn--active" : ""
                  }`}
                  onClick={onMachineConnectToggle}
                  disabled={loading || machineConnectDisabled || !onMachineConnectToggle}
                  aria-busy={machineConnecting}
                  title={
                    machineConnected
                      ? t("machine.disconnect")
                      : t("machine.openConnection")
                  }
                  aria-label={
                    machineConnected
                      ? t("machine.disconnect")
                      : t("machine.openConnection")
                  }
                >
                  {machineConnecting ? (
                    <span className="toolbar-ribbon-spinner" aria-hidden />
                  ) : machineConnected ? (
                    <Plug size={15} strokeWidth={2} aria-hidden />
                  ) : (
                    <Unplug size={15} strokeWidth={2} aria-hidden />
                  )}
                  <span className="toolbar-ribbon-btn__caption">
                    {machineConnected
                      ? t("toolbar.ribbonDisconnect")
                      : t("toolbar.ribbonConnect")}
                  </span>
                </button>
                <span
                  className={`toolbar-ribbon-machine-status${
                    machineConnected
                      ? " toolbar-ribbon-machine-status--online"
                      : " toolbar-ribbon-machine-status--offline"
                  }`}
                  title={machineProfileName ?? undefined}
                >
                  <span className="toolbar-ribbon-machine-status__title">
                    {machineProfileName ?? t("machine.deviceLabel")}
                  </span>
                  <span className="toolbar-ribbon-machine-status__label">
                    {machineStatusLabel ??
                      (machineConnected
                        ? t("machine.summaryConnected")
                        : t("machine.offline"))}
                  </span>
                </span>
              </div>
              <span className="toolbar-ribbon-group__label">{t("toolbar.ribbonGroupMachine")}</span>
            </div>
          ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}

function IconFolderOpen() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

function IconSave() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7" />
      <path d="M7 3v4a1 1 0 0 0 1 1h7" />
    </svg>
  );
}

function IconHelp() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.5 2.5 0 1 1 3.8 2.1c-.7.4-1.3.9-1.3 1.9" />
      <circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconSettings() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function IconChevronDown() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function IconScene2d() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
      <path d="M4 14h16M14 4v16" opacity="0.55" />
    </svg>
  );
}

function IconScene3d() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
      <path d="M12 3 21 8v8l-9 5-9-5V8l9-5z" />
      <path d="M12 13v8M12 13 3 8M12 13l9-5" opacity="0.7" />
    </svg>
  );
}

/** Stacked shelves — explode layers along Z. */
function IconExplodeLayers() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
      <rect x="5" y="4.5" width="14" height="3.5" rx="0.7" />
      <rect x="5" y="10.25" width="14" height="3.5" rx="0.7" opacity="0.85" />
      <rect x="5" y="16" width="14" height="3.5" rx="0.7" opacity="0.65" />
    </svg>
  );
}

function IconMaximize() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M8 3H5a2 2 0 0 0-2 2v3" />
      <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
      <path d="M3 16v3a2 2 0 0 0 2 2h3" />
      <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

function IconRotateCcw() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function IconFlipHorizontal() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12 3v18" />
      <path d="m16 7 4 5-4 5" />
      <path d="m8 7-4 5 4 5" />
    </svg>
  );
}

function IconGenerate() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  );
}

function IconPath() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M4 18c4 0 4-12 8-12s4 12 8 12" />
    </svg>
  );
}

function IconSim() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M6 16c3-8 4 4 7-2s3-2 5 1" />
      <circle cx="18" cy="15" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconGridLines() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M3 8h18M3 16h18M8 3v18M16 3v18" />
    </svg>
  );
}

function IconGridPlus() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M5 6h2M6 5v2" />
      <path d="M5 6h2M6 5v2" transform="translate(12,0)" />
      <path d="M5 6h2M6 5v2" transform="translate(0,12)" />
      <path d="M5 6h2M6 5v2" transform="translate(12,12)" />
    </svg>
  );
}

function IconGridStep() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <circle cx="5" cy="12" r="2.25" />
      <circle cx="19" cy="12" r="2.25" />
      <path d="M7.5 12h9" />
    </svg>
  );
}

function IconUnits() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 7h16v10H4z" />
      <path d="M8 7v4M12 7v6M16 7v4M20 7v6" />
    </svg>
  );
}

function ToolbarPanelToggle({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`toolbar-panel-toggle${active ? " toolbar-panel-toggle--active" : ""}`}
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}

function IconLayoutSidebarLeft() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect
        className="toolbar-panel-icon__frame"
        x="2"
        y="2.5"
        width="12"
        height="11"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <rect className="toolbar-panel-icon__region" x="2" y="2.5" width="4.25" height="11" rx="1.5" />
    </svg>
  );
}

function IconLayoutSidebarRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect
        className="toolbar-panel-icon__frame"
        x="2"
        y="2.5"
        width="12"
        height="11"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <rect className="toolbar-panel-icon__region" x="9.75" y="2.5" width="4.25" height="11" rx="1.5" />
    </svg>
  );
}

function IconLayoutPanel() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect
        className="toolbar-panel-icon__frame"
        x="2"
        y="2.5"
        width="12"
        height="11"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <rect className="toolbar-panel-icon__region" x="2" y="8.75" width="12" height="4.75" rx="1.25" />
    </svg>
  );
}
