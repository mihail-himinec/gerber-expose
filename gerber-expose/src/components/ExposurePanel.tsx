import type { ExposurePlanSettings } from "../lib/cam/exposure";
import type { GcodeJob } from "../lib/cam/gcode";
import { exposureLayerLabel } from "../lib/gerber/exposureLayer";
import { TRACE_OFFSET_STRATEGY_OPTIONS, isTraceOffsetStrategy } from "../lib/cam/traceOffsetStrategy";
import type { Layer } from "../lib/gerber/types";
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
  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Экспонирование</h2>
      </header>

      {previewStale && !generating ? (
        <p className="exposure-notice">Обновление траектории…</p>
      ) : null}

      <div className="form-grid">
        <Select
          className="form-grid__span"
          label="Слой для G-кода"
          value={exposureLayerId ?? ""}
          disabled={disabled || exposureLayers.length === 0}
          options={exposureLayers.map((layer) => ({
            value: layer.id,
            label: exposureLayerLabel(layer),
          }))}
          onChange={onExposureLayerChange}
        />

        <Select
          className="form-grid__span"
          label="Смещение дорожек"
          value={settings.traceOffsetStrategy}
          options={TRACE_OFFSET_STRATEGY_OPTIONS.map((option) => ({
            value: option.value,
            label: option.label,
          }))}
          onChange={(value) => {
            if (isTraceOffsetStrategy(value)) {
              onChange({ traceOffsetStrategy: value });
            }
          }}
        />

        <Field label="Диаметр пятна, мм">
          <Input
            type="number"
            min={0.01}
            step={0.01}
            value={settings.spotDiameterMm}
            onChange={(e) => onChange({ spotDiameterMm: Number(e.target.value) })}
          />
        </Field>
        <Field label="Перекрытие, %">
          <Input
            type="number"
            min={0}
            max={90}
            step={5}
            value={Math.round(settings.overlapRatio * 100)}
            onChange={(e) => onChange({ overlapRatio: Number(e.target.value) / 100 })}
          />
        </Field>
        <Field label="Шаг, мм">
          <Input
            type="number"
            min={0.01}
            step={0.005}
            value={settings.linePitch}
            disabled={settings.autoPitch}
            onChange={(e) => onChange({ linePitch: Number(e.target.value) })}
          />
        </Field>
        <Field label="Подача, мм/мин">
          <Input
            type="number"
            min={100}
            step={50}
            value={settings.feedRate}
            onChange={(e) => onChange({ feedRate: Number(e.target.value) })}
          />
        </Field>
        <Field label="Мощность (S)">
          <Input
            type="number"
            min={0}
            max={settings.sMax}
            step={10}
            value={settings.laserPower}
            onChange={(e) => onChange({ laserPower: Number(e.target.value) })}
          />
        </Field>
        <Field label="Макс. S ($30)">
          <Input
            type="number"
            min={1}
            step={1}
            value={settings.sMax}
            onChange={(e) => onChange({ sMax: Number(e.target.value) })}
          />
        </Field>
        <Field label="Быстрая подача, мм/мин">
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
            label="Авто-шаг от пятна"
            checked={settings.autoPitch}
            onChange={(e) => onChange({ autoPitch: e.target.checked })}
          />
          <Checkbox
            label="M4 динамика (не для резиста)"
            checked={settings.useDynamicPower}
            onChange={(e) => onChange({ useDynamicPower: e.target.checked })}
          />
        </div>
      </div>

      <div className="stats">
        {generating ? <span className="stats__busy">Генерация…</span> : null}
        {statusMessage && !generating ? <span className="stats__ok">{statusMessage}</span> : null}
        <span>Шаг: {effectivePitchMm.toFixed(3)} мм</span>
        <span>Линий G1: {engraveLineCount}</span>
        <span>Цепочек (вкл/выкл): {chainCount}</span>
        {job ? <span>Строк G-кода: {job.lineCount}</span> : null}
      </div>

      {exposureLayerMismatch ? (
        <p className="exposure-notice">
          Слой экспонирования не совпадает с видом платы — траектория может не совпасть с картинкой.
        </p>
      ) : null}

      <div className="button-row">
        <button
          type="button"
          onClick={onGenerate}
          disabled={disabled || !exposureLayerId || generating}
        >
          {generating ? "Генерация…" : "Сгенерировать G-код"}
        </button>
        <button
          type="button"
          onClick={onShowHatch}
          disabled={disabled || generating || engraveLineCount === 0}
        >
          {showHatch ? "Скрыть траекторию" : "Показать траекторию"}
        </button>
        <button type="button" onClick={onDownload} disabled={!job}>
          Скачать .nc
        </button>
      </div>
    </section>
  );
}
