import { useState } from "react";

import type { ExposurePlanSettings } from "../lib/cam/exposure";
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
import { formatCount } from "../lib/formatCount";
import type { Layer } from "../lib/gerber/types";
import { useI18n } from "../i18n";
import { GcodeViewerModal } from "./GcodeViewerModal";
import { Checkbox, Field, Input, Select } from "./ui/FormControls";

interface ExposurePanelProps {
  settings: ExposurePlanSettings;
  job: GcodeJob | null;
  engraveLineCount: number;
  chainCount: number;
  ringCount: number;
  effectivePitchMm: number;
  exposureLayers: Layer[];
  exposureLayerId: string | null;
  onExposureLayerChange: (layerId: string) => void;
  onChange: (settings: Partial<ExposurePlanSettings>) => void;
  onGenerate: () => void;
  onDownload: () => void;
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

export function ExposurePanel({
  settings,
  job,
  engraveLineCount,
  chainCount,
  ringCount,
  effectivePitchMm,
  exposureLayers,
  exposureLayerId,
  onExposureLayerChange,
  onChange,
  onGenerate,
  onDownload,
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
  const { t, locale } = useI18n();
  const [gcodeViewerOpen, setGcodeViewerOpen] = useState(false);
  const hasResult = job !== null || engraveLineCount > 0;
  const generateBusy = generating || (previewStale && hasResult);

  return (
    <div className="panel-pane">
      <div className="form-grid">
        <Select
          className="form-grid__span"
          label={t("exposure.gcodeLayer")}
          value={exposureLayerId ?? ""}
          disabled={disabled || exposureLayers.length === 0}
          options={exposureLayers.map((layer) => ({
            value: layer.id,
            label: exposureLayerLabel(layer, t),
          }))}
          onChange={onExposureLayerChange}
        />

        <div className="ui-field form-grid__span">
          <span className="ui-field__label">{t("exposure.processMode")}</span>
          <div
            className="toggle-group"
            role="group"
            aria-label={t("exposure.processMode")}
          >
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

        {settings.processMode === "engrave" ? (
          <Select
            className="form-grid__span"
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

        {settings.processMode === "engrave" && settings.fillAlgorithm === "offset" ? (
          <Select
            className="form-grid__span"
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

        {settings.processMode === "clear" ? (
          <Field className="form-grid__span" label={t("exposure.clearBorder")}>
            <Input
              type="number"
              min={0}
              step={0.1}
              value={settings.clearBorderMm ?? 1}
              onChange={(e) => onChange({ clearBorderMm: Number(e.target.value) })}
            />
          </Field>
        ) : null}

        {settings.processMode === "isolation" ? (
          <Field className="form-grid__span" label={t("exposure.isolationPasses")}>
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
        <Field label={t("exposure.travelFeed")}>
          <Input
            type="number"
            min={100}
            step={100}
            value={settings.travelFeed}
            onChange={(e) => onChange({ travelFeed: Number(e.target.value) })}
          />
        </Field>

        <Select
          className="form-grid__span"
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

        <div className="ui-field form-grid__span">
          <span className="ui-field__label">{t("exposure.jobOrigin")}</span>
          <div className="toggle-group" role="group" aria-label={t("exposure.jobOrigin")}>
            {(["current", "absolute"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`toggle-group__btn${
                  settings.origin.mode === mode ? " toggle-group__btn--active" : ""
                }`}
                aria-pressed={settings.origin.mode === mode}
                onClick={() => onChange({ origin: { ...settings.origin, mode } })}
              >
                {t(mode === "current" ? "exposure.originCurrent" : "exposure.originAbsolute")}
              </button>
            ))}
          </div>
          <p className="ui-field__hint">
            {t(
              settings.origin.mode === "current"
                ? "exposure.originCurrentHint"
                : "exposure.originAbsoluteHint",
            )}
          </p>
        </div>

        {settings.origin.mode === "absolute" ? (
          <>
            <Field label={t("exposure.originPlaceX")}>
              <Input
                type="number"
                step={1}
                value={settings.origin.placeX}
                onChange={(e) =>
                  onChange({ origin: { ...settings.origin, placeX: Number(e.target.value) } })
                }
              />
            </Field>
            <Field label={t("exposure.originPlaceY")}>
              <Input
                type="number"
                step={1}
                value={settings.origin.placeY}
                onChange={(e) =>
                  onChange({ origin: { ...settings.origin, placeY: Number(e.target.value) } })
                }
              />
            </Field>
          </>
        ) : null}

        <div className="form-grid__checkboxes form-grid__span">
          <Checkbox
            label={t("exposure.autoPitch")}
            checked={settings.autoPitch}
            onChange={(e) => onChange({ autoPitch: e.target.checked })}
          />
          <Checkbox
            label={t("exposure.m4Dynamic")}
            checked={settings.useDynamicPower}
            onChange={(e) => onChange({ useDynamicPower: e.target.checked })}
          />
        </div>
      </div>

      {exposureLayerMismatch ? (
        <p className="exposure-notice">{t("exposure.layerMismatch")}</p>
      ) : null}

      <div className="exposure-actions">
        <button
          type="button"
          className="exposure-actions__primary"
          onClick={onGenerate}
          disabled={disabled || !exposureLayerId || generateBusy}
          aria-busy={generateBusy}
        >
          {generateBusy ? (
            <>
              <span className="exposure-actions__spinner" aria-hidden="true" />
              <span>{t("exposure.generating")}</span>
            </>
          ) : (
            t("exposure.generate")
          )}
        </button>

        {!generateBusy && flashMessage ? (
          <div className="exposure-summary exposure-summary--flash">{flashMessage}</div>
        ) : null}

        {!generateBusy && hasResult ? (
          <div
            className={`exposure-summary${previewStale ? " exposure-summary--stale" : ""}`}
          >
            <div className="exposure-summary__head">
              <span
                className={`exposure-summary__badge${
                  previewStale ? " exposure-summary__badge--stale" : ""
                }`}
              >
                {previewStale ? t("exposure.summaryStale") : t("exposure.summaryReady")}
              </span>
              <span className="exposure-summary__pitch">
                {t("exposure.summaryPitch", { pitch: effectivePitchMm.toFixed(3) })}
              </span>
            </div>
            <dl className="exposure-summary__metrics">
              <div>
                <dt>{t("exposure.summaryEngrave")}</dt>
                <dd>{formatCount(engraveLineCount, locale)}</dd>
              </div>
              <div>
                <dt>{t("exposure.summaryContours")}</dt>
                <dd>{formatCount(ringCount, locale)}</dd>
              </div>
              <div>
                <dt>{t("exposure.summaryChains")}</dt>
                <dd>{formatCount(chainCount, locale)}</dd>
              </div>
              <div>
                <dt>{t("exposure.summaryGcode")}</dt>
                <dd>{job ? formatCount(job.lineCount, locale) : "—"}</dd>
              </div>
            </dl>
          </div>
        ) : null}

        {hasResult ? (
          <div className="exposure-actions__secondary">
            <button
              type="button"
              className={`exposure-action-btn${showHatch ? " exposure-action-btn--active" : ""}`}
              onClick={onShowHatch}
              disabled={disabled || generateBusy || engraveLineCount === 0 || simOpen}
              aria-pressed={showHatch}
            >
              <IconPath />
              <span>{showHatch ? t("exposure.hidePath") : t("exposure.showPath")}</span>
            </button>
            <button
              type="button"
              className="exposure-action-btn"
              onClick={onStartSim}
              disabled={disabled || generateBusy || engraveLineCount === 0 || previewStale}
            >
              <IconPlay />
              <span>{t("exposure.simulate")}</span>
            </button>
            {job ? (
              <>
                <button
                  type="button"
                  className="exposure-action-btn"
                  onClick={() => setGcodeViewerOpen(true)}
                >
                  <IconCode />
                  <span>{t("exposure.viewGcode")}</span>
                </button>
                <button
                  type="button"
                  className="exposure-action-btn exposure-action-btn--download"
                  onClick={onDownload}
                >
                  <IconDownload />
                  <span>{t("exposure.download")}</span>
                </button>
              </>
            ) : null}
          </div>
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

function IconDownload() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}
