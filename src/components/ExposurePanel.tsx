import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import type { DrillFitInfo, ExposurePlanSettings } from "../lib/cam/exposure";
import type { GcodeJob } from "../lib/cam/gcode";
import { exposureLayerLabel } from "../lib/gerber/exposureLayer";
import {
  EXPOSURE_FILL_ALGORITHMS,
  EXPOSURE_FILL_ALGORITHM_I18N_KEY,
  isExposureFillAlgorithm,
} from "../lib/cam/exposureAlgorithm";
import {
  isTraceOffsetStrategy,
  TRACE_OFFSET_STRATEGIES,
  TRACE_OFFSET_STRATEGY_I18N_KEY,
} from "../lib/cam/traceOffsetStrategy";
import { PROCESS_MODES, PROCESS_MODE_I18N_KEY } from "../lib/cam/processMode";
import { LASER_DIALECTS, isLaserDialect } from "../lib/cam/laserDialect";
import type { Layer } from "../lib/gerber/types";
import type { MachineTool } from "../lib/machine/types";
import { usePanelPref } from "../lib/ui/panelPrefs";
import { useI18n } from "../i18n";
import { GcodeViewerModal } from "./GcodeViewerModal";
import { Checkbox, Field, Input, Select } from "./ui/FormControls";

interface ExposurePanelProps {
  settings: ExposurePlanSettings;
  job: GcodeJob | null;
  engraveLineCount: number;
  exposureLayers: Layer[];
  exposureLayerId: string | null;
  isDrillMode?: boolean;
  isOutlineMode?: boolean;
  /** Active machine head — decides laser-dwell vs mill peck drill params. */
  drillTool?: MachineTool;
  /** Mill bit-vs-hole size check (null unless a mill drill plan was generated). */
  drillFit?: DrillFitInfo | null;
  onExposureLayerChange: (layerId: string) => void;
  onChange: (settings: Partial<ExposurePlanSettings>) => void;
  onGenerate: () => void;
  onDownload: () => void;
  onGoToMachine?: () => void;
  onSendToSd?: (andRun: boolean) => void;
  onSendAndRun?: () => void;
  machineConnected?: boolean;
  sendStatus?: string | null;
  onShowHatch: () => void;
  onStartSim: () => void;
  showHatch: boolean;
  simOpen?: boolean;
  exposureLayerMismatch?: boolean;
  generating?: boolean;
  flashMessage?: string | null;
  previewStale?: boolean;
  disabled?: boolean;
}

function PanelSection({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className={`cam-section${open ? " cam-section--open" : ""}`}>
      <button
        type="button"
        className="cam-section__toggle"
        onClick={onToggle}
        aria-expanded={open}
      >
        <span className="cam-section__title">{title}</span>
        <svg
          className="cam-section__chevron"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open ? <div className="cam-section__body">{children}</div> : null}
    </section>
  );
}

type SendAction = "send" | "sendAndRun" | "sendToSd" | "sendToSdAndRun" | "download";

const SEND_ACTIONS: SendAction[] = ["send", "sendAndRun", "sendToSd", "sendToSdAndRun", "download"];

const SEND_ACTION_I18N: Record<SendAction, string> = {
  send: "exposure.send",
  sendAndRun: "exposure.sendAndRun",
  sendToSd: "exposure.sendToSd",
  sendToSdAndRun: "exposure.sendToSdAndRun",
  download: "exposure.download",
};

const SEND_PREF_KEY = "laser:sendAction";

function useSendAction(): [SendAction, (a: SendAction) => void] {
  const [action, setAction] = useState<SendAction>(() => {
    const saved = localStorage.getItem(SEND_PREF_KEY);
    return SEND_ACTIONS.includes(saved as SendAction) ? (saved as SendAction) : "send";
  });
  const set = useCallback((a: SendAction) => {
    setAction(a);
    localStorage.setItem(SEND_PREF_KEY, a);
  }, []);
  return [action, set];
}

function SendBar({
  disabled,
  machineConnected,
  sendStatus,
  onSend,
  onSendAndRun,
  onSendToSd,
  onDownload,
  t,
}: {
  disabled: boolean;
  machineConnected: boolean;
  sendStatus?: string | null;
  onSend: () => void;
  onSendAndRun?: () => void;
  onSendToSd?: (andRun: boolean) => void;
  onDownload: () => void;
  t: (key: string) => string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [action, setAction] = useSendAction();

  useEffect(() => {
    if (!menuOpen) return;
    function close(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen]);

  const noMachine = disabled || !machineConnected;

  const needsMachine = (a: SendAction) =>
    a === "sendAndRun" || a === "sendToSd" || a === "sendToSdAndRun";

  function exec(a: SendAction) {
    switch (a) {
      case "send": onSend(); break;
      case "sendAndRun": onSendAndRun?.(); break;
      case "sendToSd": onSendToSd?.(false); break;
      case "sendToSdAndRun": onSendToSd?.(true); break;
      case "download": onDownload(); break;
    }
  }

  function pick(a: SendAction) {
    setAction(a);
    setMenuOpen(false);
  }

  const primaryDisabled = needsMachine(action) ? noMachine : disabled;

  return (
    <div className="send-bar" ref={ref}>
      <button
        type="button"
        className="machine-run-primary machine-run-primary--send"
        onClick={() => exec(action)}
        disabled={primaryDisabled || !!sendStatus}
      >
        <span>{t(SEND_ACTION_I18N[action])}</span>
      </button>
      <button
        type="button"
        className="send-bar__toggle"
        onClick={() => setMenuOpen((v) => !v)}
        disabled={disabled}
        aria-label="More send options"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5">
          <polyline points="2 4 5 7 8 4" />
        </svg>
      </button>
      {menuOpen ? (
        <div className="send-bar__menu">
          {SEND_ACTIONS.map((a) => (
            <button
              key={a}
              type="button"
              className={`send-bar__item${a === action ? " send-bar__item--active" : ""}`}
              onClick={() => pick(a)}
              disabled={needsMachine(a) ? noMachine : disabled}
            >
              {t(SEND_ACTION_I18N[a])}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ExposurePanel({
  settings,
  job,
  engraveLineCount,
  exposureLayers,
  exposureLayerId,
  isDrillMode = false,
  isOutlineMode = false,
  drillTool = "laser",
  drillFit = null,
  onExposureLayerChange,
  onChange,
  onGenerate,
  onDownload,
  onGoToMachine,
  onSendToSd,
  onSendAndRun,
  machineConnected = false,
  sendStatus = null,
  onShowHatch,
  onStartSim,
  showHatch,
  simOpen = false,
  exposureLayerMismatch = false,
  generating = false,
  flashMessage = null,
  previewStale = false,
  disabled = false,
}: ExposurePanelProps) {
  const { t } = useI18n();
  const [gcodeViewerOpen, setGcodeViewerOpen] = useState(false);
  const [outputsOpen, setOutputsOpen] = usePanelPref("camOutputOpen");
  const [toolOpen, setToolOpen] = usePanelPref("camToolOpen");
  const hasResult = job !== null || engraveLineCount > 0;
  const generateBusy = generating || (previewStale && hasResult);
  const origin = settings.origin ?? { mode: "current" as const, placeX: 0, placeY: 0 };
  const isMillDrill = isDrillMode && drillTool === "mill";
  const isLaserDrill = isDrillMode && drillTool === "laser";
  const isMillOutline = isOutlineMode;
  const isMillCut = isMillDrill || isMillOutline;
  const isCamOp = isDrillMode || isOutlineMode;
  const selectedExposureLayer = exposureLayers.find((layer) => layer.id === exposureLayerId) ?? null;

  return (
    <div className="cam-panel">
      <div className="cam-op-summary" aria-live="polite">
        <span className="cam-op-summary__mode">
          {isMillOutline
            ? t("outline.title")
            : isDrillMode
              ? t("drill.title")
              : t("exposure.title")}
        </span>
        <span className="cam-op-summary__layer">
          {selectedExposureLayer ? exposureLayerLabel(selectedExposureLayer, t) : t("common.empty")}
        </span>
        <span
          className={`cam-op-summary__status${
            previewStale || generateBusy
              ? " cam-op-summary__status--stale"
              : job
                ? " cam-op-summary__status--ready"
                : ""
          }`}
        >
          {generateBusy
            ? t("exposure.generating")
            : previewStale
              ? t("exposure.summaryStale")
              : job
                ? t("exposure.summaryReady")
                : t("exposure.summaryNoJob")}
        </span>
        {job ? (
          <span className="cam-op-summary__meta">
            {t("exposure.summaryLines", { count: job.lineCount })}
          </span>
        ) : null}
      </div>

      <div className="cam-panel__scroll">
        <div className="cam-panel__setup">
          <Select
            className="cam-panel__layer"
            label={t("exposure.gcodeLayer")}
            value={exposureLayerId ?? ""}
            disabled={disabled || exposureLayers.length === 0}
            options={exposureLayers.map((layer) => ({
              value: layer.id,
              label: exposureLayerLabel(layer, t),
            }))}
            onChange={onExposureLayerChange}
          />

          {exposureLayerMismatch ? (
            <p className="cam-notice cam-notice--warn">{t("exposure.layerMismatch")}</p>
          ) : null}

          {!isCamOp ? (
            <div className="cam-field">
              <span className="cam-field__label">{t("exposure.processMode")}</span>
              <div className="toggle-group" role="group" aria-label={t("exposure.processMode")}>
                {PROCESS_MODES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`toggle-group__btn${
                      settings.processMode === value ? " toggle-group__btn--active" : ""
                    }`}
                    aria-pressed={settings.processMode === value}
                    onClick={() => onChange({ processMode: value })}
                  >
                    {t(PROCESS_MODE_I18N_KEY[value])}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {!isCamOp && settings.processMode === "engrave" ? (
            <Select
              label={t("exposure.fillAlgorithm")}
              value={settings.fillAlgorithm}
              options={EXPOSURE_FILL_ALGORITHMS.map((value) => ({
                value,
                label: t(EXPOSURE_FILL_ALGORITHM_I18N_KEY[value]),
              }))}
              onChange={(value) => {
                if (isExposureFillAlgorithm(value)) {
                  onChange({ fillAlgorithm: value });
                }
              }}
            />
          ) : null}

          {!isCamOp && settings.processMode === "engrave" && settings.fillAlgorithm === "offset" ? (
            <Select
              label={t("exposure.traceOffset")}
              value={settings.traceOffsetStrategy}
              options={TRACE_OFFSET_STRATEGIES.map((value) => ({
                value,
                label: t(TRACE_OFFSET_STRATEGY_I18N_KEY[value]),
              }))}
              onChange={(value) => {
                if (isTraceOffsetStrategy(value)) {
                  onChange({ traceOffsetStrategy: value });
                }
              }}
            />
          ) : null}

          {!isCamOp && settings.processMode === "clear" ? (
            <Field label={t("exposure.clearBorder")}>
              <Input
                type="number"
                min={0}
                step={0.1}
                value={settings.clearBorderMm ?? 1}
                onChange={(e) => onChange({ clearBorderMm: Number(e.target.value) })}
              />
            </Field>
          ) : null}

          {!isCamOp && settings.processMode === "isolation" ? (
            <Field label={t("exposure.isolationPasses")}>
              <Input
                type="number"
                min={1}
                max={20}
                step={1}
                value={settings.isolationPasses ?? 4}
                onChange={(e) => onChange({ isolationPasses: Math.round(Number(e.target.value)) })}
              />
            </Field>
          ) : null}
        </div>

        <PanelSection
          title={t("exposure.sectionTool")}
          open={toolOpen}
          onToggle={() => setToolOpen((prev) => !prev)}
        >
          <div className="cam-grid">
            {isLaserDrill ? (
              <>
                <Field label={t("exposure.drillDwell")}>
                  <Input
                    type="number"
                    min={1}
                    max={5000}
                    step={10}
                    value={settings.drillDwellMs ?? 120}
                    onChange={(e) => onChange({ drillDwellMs: Math.round(Number(e.target.value)) })}
                  />
                </Field>
                <Field label={t("exposure.spotDiameterDrill")}>
                  <Input
                    type="number"
                    min={0.01}
                    step={0.01}
                    value={settings.spotDiameterMm}
                    onChange={(e) => onChange({ spotDiameterMm: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.feed")}>
                  <Input
                    type="number"
                    min={100}
                    step={50}
                    value={settings.feedRate}
                    onChange={(e) => onChange({ feedRate: Number(e.target.value) })}
                  />
                </Field>
              </>
            ) : null}

            {isMillCut ? (
              <>
                <Field label={t("exposure.millToolDiameter")}>
                  <Input
                    type="number"
                    min={0.05}
                    step={0.05}
                    value={settings.toolDiameterMm ?? 0.8}
                    onChange={(e) => onChange({ toolDiameterMm: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.millSafeZ")}>
                  <Input
                    type="number"
                    min={0.2}
                    step={0.1}
                    value={settings.safeZMm ?? 2}
                    onChange={(e) => onChange({ safeZMm: Number(e.target.value) })}
                  />
                </Field>
                <Field label={isOutlineMode ? t("exposure.millCutDepthOutline") : t("exposure.millCutDepth")}>
                  <Input
                    type="number"
                    min={0.05}
                    step={0.1}
                    value={settings.cutDepthMm ?? 1.8}
                    onChange={(e) => onChange({ cutDepthMm: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.millPeckDepth")}>
                  <Input
                    type="number"
                    min={0}
                    step={0.1}
                    value={settings.peckDepthMm ?? 0.6}
                    onChange={(e) => onChange({ peckDepthMm: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.millPlungeFeed")}>
                  <Input
                    type="number"
                    min={1}
                    step={10}
                    value={settings.plungeFeedMm ?? 120}
                    onChange={(e) => onChange({ plungeFeedMm: Math.round(Number(e.target.value)) })}
                  />
                </Field>
                {isOutlineMode ? (
                  <>
                    <Field label={t("exposure.feed")}>
                      <Input
                        type="number"
                        min={100}
                        step={50}
                        value={settings.feedRate}
                        onChange={(e) => onChange({ feedRate: Number(e.target.value) })}
                      />
                    </Field>
                    <Field className="cam-grid__span" label={t("exposure.outlineOffset")}>
                      <Input
                        type="number"
                        min={0}
                        step={0.1}
                        value={settings.margin ?? 0}
                        onChange={(e) => onChange({ margin: Number(e.target.value) })}
                      />
                    </Field>
                  </>
                ) : null}
              </>
            ) : null}

            {!isCamOp ? (
              <>
                <Field label={t("exposure.spotDiameter")}>
                  <Input
                    type="number"
                    min={0.01}
                    step={0.01}
                    value={settings.spotDiameterMm}
                    onChange={(e) => onChange({ spotDiameterMm: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.overlap")}>
                  <Input
                    type="number"
                    min={0}
                    max={90}
                    step={5}
                    value={Math.round(settings.overlapRatio * 100)}
                    onChange={(e) => onChange({ overlapRatio: Number(e.target.value) / 100 })}
                  />
                </Field>
                <Field label={t("exposure.pitch")}>
                  <Input
                    type="number"
                    min={0.01}
                    step={0.005}
                    value={settings.linePitch}
                    disabled={settings.autoPitch}
                    onChange={(e) => onChange({ linePitch: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.feed")}>
                  <Input
                    type="number"
                    min={100}
                    step={50}
                    value={settings.feedRate}
                    onChange={(e) => onChange({ feedRate: Number(e.target.value) })}
                  />
                </Field>
                <div className="cam-grid__checks cam-grid__span">
                  <Checkbox
                    label={t("exposure.autoPitch")}
                    checked={settings.autoPitch}
                    onChange={(e) => onChange({ autoPitch: e.target.checked })}
                  />
                </div>
              </>
            ) : null}

            {drillFit && isMillDrill && drillFit.oversizedCount > 0 ? (
              <p className="cam-notice cam-notice--warn cam-grid__span">
                {t("exposure.drillOversizeWarn", {
                  tool: drillFit.toolDiameterMm.toFixed(2),
                  count: drillFit.oversizedCount,
                  min: drillFit.minHoleMm.toFixed(2),
                })}
              </p>
            ) : null}
          </div>
        </PanelSection>

        <PanelSection
          title={t("exposure.sectionOutput")}
          open={outputsOpen}
          onToggle={() => setOutputsOpen((prev) => !prev)}
        >
          <div className="cam-grid">
            {isMillCut ? (
              <Field label={t("exposure.millSpindleRpm")}>
                <Input
                  type="number"
                  min={0}
                  step={1000}
                  value={settings.spindleRpm ?? 12000}
                  onChange={(e) => onChange({ spindleRpm: Math.round(Number(e.target.value)) })}
                />
              </Field>
            ) : null}

            {!isMillDrill ? (
              <>
                <Field label={t("exposure.power")}>
                  <Input
                    type="number"
                    min={0}
                    max={settings.sMax}
                    step={10}
                    value={settings.laserPower}
                    onChange={(e) => onChange({ laserPower: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.sMax")}>
                  <Input
                    type="number"
                    min={1}
                    step={1}
                    value={settings.sMax}
                    onChange={(e) => onChange({ sMax: Number(e.target.value) })}
                  />
                </Field>
              </>
            ) : null}

            <Field label={t("exposure.travelFeed")}>
              <Input
                type="number"
                min={100}
                step={100}
                value={settings.travelFeed}
                onChange={(e) => onChange({ travelFeed: Number(e.target.value) })}
              />
            </Field>

            {!isMillDrill ? (
              <Select
                className="cam-grid__span"
                label={t("exposure.dialect")}
                value={settings.dialect}
                options={LASER_DIALECTS.map((value) => ({
                  value,
                  label: t(`exposure.dialect_${value}`),
                }))}
                onChange={(value) => {
                  if (isLaserDialect(value)) {
                    onChange({ dialect: value });
                  }
                }}
              />
            ) : null}

            <div className="cam-field cam-grid__span">
              <span className="cam-field__label">{t("exposure.jobOrigin")}</span>
              <div className="toggle-group" role="group" aria-label={t("exposure.jobOrigin")}>
                {(["current", "absolute"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`toggle-group__btn${
                      origin.mode === mode ? " toggle-group__btn--active" : ""
                    }`}
                    aria-pressed={origin.mode === mode}
                    onClick={() => onChange({ origin: { ...origin, mode } })}
                  >
                    {t(mode === "current" ? "exposure.originCurrent" : "exposure.originAbsolute")}
                  </button>
                ))}
              </div>
              {origin.mode === "current" ? (
                <p className="cam-field__hint">
                  {t(
                    isMillOutline
                      ? "exposure.originCurrentHintOutline"
                      : "exposure.originCurrentHint",
                  )}
                </p>
              ) : (
                <p className="cam-field__hint">{t("exposure.originAbsoluteHint")}</p>
              )}
            </div>

            {origin.mode === "absolute" ? (
              <>
                <Field label={t("exposure.originPlaceX")}>
                  <Input
                    type="number"
                    step={1}
                    value={origin.placeX}
                    onChange={(e) =>
                      onChange({ origin: { ...origin, placeX: Number(e.target.value) } })
                    }
                  />
                </Field>
                <Field label={t("exposure.originPlaceY")}>
                  <Input
                    type="number"
                    step={1}
                    value={origin.placeY}
                    onChange={(e) =>
                      onChange({ origin: { ...origin, placeY: Number(e.target.value) } })
                    }
                  />
                </Field>
              </>
            ) : null}

            {!isMillDrill ? (
              <div className="cam-grid__checks cam-grid__span">
                <Checkbox
                  label={t("exposure.m4Dynamic")}
                  checked={settings.useDynamicPower}
                  onChange={(e) => onChange({ useDynamicPower: e.target.checked })}
                />
              </div>
            ) : null}
          </div>
        </PanelSection>
      </div>

      <div className="cam-panel__footer">
        {flashMessage ? <div className="cam-summary cam-summary--flash">{flashMessage}</div> : null}

        <div className="machine-run-row">
          <button
            type="button"
            className="machine-run-primary"
            onClick={onGenerate}
            disabled={disabled || !exposureLayerId || generateBusy}
            aria-busy={generateBusy}
          >
            {generateBusy ? (
              <>
                <span className="cam-panel__spinner" aria-hidden />
                <span>{t("exposure.generating")}</span>
              </>
            ) : (
              <span>{t("exposure.generate")}</span>
            )}
          </button>

          {hasResult ? (
            <>
              <button
                type="button"
                className={`machine-tool${showHatch ? " machine-tool--active" : ""}`}
                onClick={onShowHatch}
                disabled={disabled || generateBusy || engraveLineCount === 0 || simOpen}
                aria-pressed={showHatch}
                title={showHatch ? t("exposure.hidePath") : t("exposure.showPath")}
                aria-label={showHatch ? t("exposure.hidePath") : t("exposure.showPath")}
              >
                <IconPath />
              </button>
              <button
                type="button"
                className="machine-tool"
                onClick={onStartSim}
                disabled={disabled || generateBusy || engraveLineCount === 0 || previewStale}
                title={t(
                  isOutlineMode
                    ? "exposure.simulateOutline"
                    : isDrillMode
                      ? "exposure.simulateDrill"
                      : "exposure.simulate",
                )}
                aria-label={t(
                  isOutlineMode
                    ? "exposure.simulateOutline"
                    : isDrillMode
                      ? "exposure.simulateDrill"
                      : "exposure.simulate",
                )}
              >
                <IconPlay />
              </button>
              {job ? (
                <button
                  type="button"
                  className="machine-tool"
                  onClick={() => setGcodeViewerOpen(true)}
                  title={t("exposure.viewGcode")}
                  aria-label={t("exposure.viewGcode")}
                >
                  <IconCode />
                </button>
              ) : null}
            </>
          ) : null}
        </div>

        {job && onGoToMachine ? (
          <SendBar
            disabled={disabled || previewStale || generateBusy}
            machineConnected={machineConnected}
            sendStatus={sendStatus}
            onSend={onGoToMachine}
            onSendAndRun={onSendAndRun}
            onSendToSd={onSendToSd}
            onDownload={onDownload}
            t={t}
          />
        ) : null}
      </div>

      {gcodeViewerOpen && job ? (
        <GcodeViewerModal job={job} onClose={() => setGcodeViewerOpen(false)} />
      ) : null}
    </div>
  );
}

function IconPath() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 18c4 0 4-12 8-12s4 12 8 12" />
      <circle cx="4" cy="18" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="20" cy="18" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconPlay() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M8 5.5v13a1 1 0 0 0 1.54.84l10-6.5a1 1 0 0 0 0-1.68l-10-6.5A1 1 0 0 0 8 5.5z" />
    </svg>
  );
}

function IconCode() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m8 6-6 6 6 6M16 6l6 6-6 6" />
    </svg>
  );
}

