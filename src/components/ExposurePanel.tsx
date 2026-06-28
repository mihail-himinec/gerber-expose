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
    <section className="panel">
      <header className="panel-header">
        <h2>{t("exposure.title")}</h2>
      </header>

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

        {settings.fillAlgorithm === "offset" ? (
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
              onClick={onShowHatch}
              disabled={disabled || generateBusy || engraveLineCount === 0 || simOpen}
            >
              {showHatch ? t("exposure.hidePath") : t("exposure.showPath")}
            </button>
            <button
              type="button"
              onClick={onStartSim}
              disabled={disabled || generateBusy || engraveLineCount === 0 || previewStale}
            >
              {t("exposure.simulate")}
            </button>
            {job ? (
              <>
                <button type="button" onClick={() => setGcodeViewerOpen(true)}>
                  {t("exposure.viewGcode")}
                </button>
                <button type="button" onClick={onDownload}>
                  {t("exposure.download")}
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {gcodeViewerOpen && job ? (
        <GcodeViewerModal job={job} onClose={() => setGcodeViewerOpen(false)} />
      ) : null}
    </section>
  );
}
