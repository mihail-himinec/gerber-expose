import type { ReactNode } from "react";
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
import type { WorkspaceMode } from "../lib/ui/panelPrefs";
import type { MenuItem } from "./ui/Menu";
import { useI18n } from "../i18n";
import { BrandMark } from "./BrandMark";
import { Picker } from "./ui/FormControls";
import { Menu } from "./ui/Menu";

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
  const unitSuffix = unitLabel(displayUnit);
  const showGridTools = hasProject && workspaceMode !== "run";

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
    <header className="app-toolbar">
      <div className="toolbar-left">
        <button
          type="button"
          className="toolbar-brand"
          onClick={onGoHome}
          disabled={loading}
          aria-label={t("toolbar.goHome")}
        >
          <BrandMark />
          <span className="toolbar-brand__title">Gerber Expose</span>
        </button>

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

      {hasProject && onWorkspaceModeChange ? (
        <div className="toolbar-center">
          <div className="toolbar-app-tabs" role="tablist" aria-label={t("tabs.switcher")}>
            {WORKSPACE_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                className={`toolbar-app-tab${workspaceMode === mode ? " toolbar-app-tab--active" : ""}`}
                aria-selected={workspaceMode === mode}
                onClick={() => onWorkspaceModeChange(mode)}
              >
                {t(`tabs.${mode}`)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="toolbar-right">
        {showGridTools ? (
          <>
            <div className="toolbar-grid-group" role="group" aria-label={t("toolbar.gridStyle")}>
              {GRID_STYLES.map((style) => (
                <button
                  key={style}
                  type="button"
                  className={`toolbar-grid-style-btn${
                    gridStyle === style ? " toolbar-grid-style-btn--active" : ""
                  }`}
                  title={t(style === "lines" ? "toolbar.gridStyleLines" : "toolbar.gridStylePlus")}
                  aria-label={t(style === "lines" ? "toolbar.gridStyleLines" : "toolbar.gridStylePlus")}
                  aria-pressed={gridStyle === style}
                  onClick={() => onGridStyleChange(style)}
                >
                  {style === "lines" ? <IconGridLines /> : <IconGridPlus />}
                </button>
              ))}
            </div>

            <Picker
              className="ui-dropdown--toolbar"
              face={
                <>
                  {t("toolbar.grid", { step: gridStep, unit: unitSuffix })}
                </>
              }
              value={gridStep}
              options={GRID_STEP_OPTIONS[displayUnit].map((step) => ({
                value: step,
                label: `${step} ${unitSuffix}`,
              }))}
              onChange={(value) => onGridStepChange(Number(value))}
              ariaLabel={t("toolbar.gridStep")}
            />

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
          </>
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
              {onRightPanelToggle ? (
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
