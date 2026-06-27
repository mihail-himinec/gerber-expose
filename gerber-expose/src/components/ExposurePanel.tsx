import type { ExposurePlanSettings } from "../lib/cam/exposure";
import type { GcodeJob } from "../lib/cam/gcode";
import { exposureLayerLabel } from "../lib/gerber/exposureLayer";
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
  showHatchLegend?: boolean;
  generating?: boolean;
  statusMessage?: string | null;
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
  showHatchLegend = false,
  generating = false,
  statusMessage = null,
  disabled = false,
}: ExposurePanelProps) {
  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Экспонирование</h2>
      </header>

      <p className="exposure-notice exposure-notice--info">
        WYSIWYG CAM: обводка контура (kerf) → концентрические кольца с перекрытием пятна. Без
        штриховки.
      </p>

      <Field label="Слой для G-code">
        <Select
          value={exposureLayerId ?? ""}
          disabled={disabled || exposureLayers.length === 0}
          options={exposureLayers.map((layer) => ({
            value: layer.id,
            label: exposureLayerLabel(layer),
          }))}
          onChange={onExposureLayerChange}
        />
      </Field>

      <div className="form-grid">
        <Field label="Диаметр пятна, mm">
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
        <Checkbox
          className="ui-checkbox--field"
          label="Авто-шаг от пятна"
          checked={settings.autoPitch}
          onChange={(e) => onChange({ autoPitch: e.target.checked })}
        />
        <Field label="Шаг, mm">
          <Input
            type="number"
            min={0.01}
            step={0.005}
            value={settings.linePitch}
            disabled={settings.autoPitch}
            onChange={(e) => onChange({ linePitch: Number(e.target.value) })}
          />
        </Field>
        <Field label="Угол змейки, ° (fallback)">
          <Input
            type="number"
            min={0}
            max={180}
            step={5}
            value={settings.hatchAngleDeg}
            onChange={(e) => onChange({ hatchAngleDeg: Number(e.target.value) })}
          />
        </Field>
        <Field label="Проходов штриховки (fallback)">
          <Input
            type="number"
            min={1}
            max={4}
            step={1}
            value={settings.hatchPasses}
            onChange={(e) => onChange({ hatchPasses: Number(e.target.value) })}
          />
        </Field>
        <Field label="Raster DPI">
          <Input
            type="number"
            min={100}
            max={1200}
            step={50}
            value={settings.rasterDpi}
            onChange={(e) => onChange({ rasterDpi: Number(e.target.value) })}
          />
        </Field>
        <Field label="Feed, mm/min">
          <Input
            type="number"
            min={100}
            step={50}
            value={settings.feedRate}
            onChange={(e) => onChange({ feedRate: Number(e.target.value) })}
          />
        </Field>
        <Field label="Power (S)">
          <Input
            type="number"
            min={0}
            max={settings.sMax}
            step={10}
            value={settings.laserPower}
            onChange={(e) => onChange({ laserPower: Number(e.target.value) })}
          />
        </Field>
        <Field label="S-Max ($30)">
          <Input
            type="number"
            min={1}
            step={1}
            value={settings.sMax}
            onChange={(e) => onChange({ sMax: Number(e.target.value) })}
          />
        </Field>
        <Field label="Travel feed">
          <Input
            type="number"
            min={100}
            step={100}
            value={settings.travelFeed}
            onChange={(e) => onChange({ travelFeed: Number(e.target.value) })}
          />
        </Field>
        <Checkbox
          className="ui-checkbox--field"
          label="M4 dynamic (не для резиста)"
          checked={settings.useDynamicPower}
          onChange={(e) => onChange({ useDynamicPower: e.target.checked })}
        />
      </div>

      <div className="stats">
        {generating ? <span className="stats__busy">Генерация…</span> : null}
        {statusMessage && !generating ? <span className="stats__ok">{statusMessage}</span> : null}
        <span>Шаг: {effectivePitchMm.toFixed(3)} mm</span>
        <span>Линий G1: {engraveLineCount}</span>
        <span>Цепочек (вкл/выкл): {chainCount}</span>
        {job ? <span>G-code строк: {job.lineCount}</span> : null}
      </div>

      {exposureLayerMismatch ? (
        <p className="exposure-notice">
          Слой экспонирования не совпадает с видом платы — траектория может не совпасть с картинкой.
        </p>
      ) : null}

      {showHatchLegend ? (
        <p className="exposure-legend">
          <span className="exposure-legend__engrave">
            Красные линии — траектория гравировки (1 px на экране)
          </span>
          <span className="exposure-legend__travel">Серый пунктир — G0 между цепочками</span>
        </p>
      ) : null}

      <div className="button-row">
        <button
          type="button"
          onClick={onGenerate}
          disabled={disabled || !exposureLayerId || generating}
        >
          {generating ? "Генерация…" : "Сгенерировать G-code"}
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
