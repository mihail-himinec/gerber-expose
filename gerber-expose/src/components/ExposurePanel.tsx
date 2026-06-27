import type { ExposurePlanSettings } from "../lib/cam/exposure";
import type { GcodeJob } from "../lib/cam/gcode";
import { exposureLayerLabel } from "../lib/gerber/exposureLayer";
import {
  isTraceOffsetStrategy,
  TRACE_OFFSET_STRATEGIES,
  TRACE_OFFSET_STRATEGY_I18N_KEY,
} from "../lib/cam/traceOffsetStrategy";
import type { Layer } from "../lib/gerber/types";
import { useI18n } from "../i18n";
import { Checkbox, Field, Input, Select } from "./ui/FormControls";

interface ExposurePanelProps {
  settings: ExposurePlanSettings;
  job: GcodeJob | null;
  engraveLineCount: number;
  chainCount: number;
  effectivePitchMm: number;
  exposureLayers: Layer[];
  exposureLayerId: string | null;
  onExposureLayerChange: (layerId: string) => void;
  onChange: (settings: Partial<ExposurePlanSettings>) => void;
  onGenerate: () => void;
  onDownload: () => void;
  onShowHatch: () => void;
  showHatch: boolean;
  exposureLayerMismatch?: boolean;
  generating?: boolean;
  statusMessage?: string | null;
  previewStale?: boolean;
  disabled?: boolean;
}

export function ExposurePanel({
  settings,
  job,
  engraveLineCount,
  chainCount,
  effectivePitchMm,
  exposureLayers,
  exposureLayerId,
  onExposureLayerChange,
  onChange,
  onGenerate,
  onDownload,
  onShowHatch,
  showHatch,
  exposureLayerMismatch = false,
  generating = false,
  statusMessage = null,
  previewStale = false,
  disabled = false,
}: ExposurePanelProps) {
  const { t } = useI18n();

  return (
    <section className="panel">
      <header className="panel-header">
        <h2>{t("exposure.title")}</h2>
      </header>

      {previewStale && !generating ? (
        <p className="exposure-notice">{t("exposure.previewStale")}</p>
      ) : null}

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

      <div className="stats">
        {generating ? <span className="stats__busy">{t("exposure.generating")}</span> : null}
        {statusMessage && !generating ? <span className="stats__ok">{statusMessage}</span> : null}
        <span>{t("exposure.statPitch", { pitch: effectivePitchMm.toFixed(3) })}</span>
        <span>{t("exposure.statLines", { count: engraveLineCount })}</span>
        <span>{t("exposure.statChains", { count: chainCount })}</span>
        {job ? <span>{t("exposure.statGcodeLines", { count: job.lineCount })}</span> : null}
      </div>

      {exposureLayerMismatch ? (
        <p className="exposure-notice">{t("exposure.layerMismatch")}</p>
      ) : null}

      <div className="button-row">
        <button
          type="button"
          onClick={onGenerate}
          disabled={disabled || !exposureLayerId || generating}
        >
          {generating ? t("exposure.generating") : t("exposure.generate")}
        </button>
        <button
          type="button"
          onClick={onShowHatch}
          disabled={disabled || generating || engraveLineCount === 0}
        >
          {showHatch ? t("exposure.hidePath") : t("exposure.showPath")}
        </button>
        <button type="button" onClick={onDownload} disabled={!job}>
          {t("exposure.download")}
        </button>
      </div>
    </section>
  );
}
