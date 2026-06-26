import type { ExposurePlanSettings } from "../lib/cam/exposure";
import type { GcodeJob } from "../lib/cam/gcode";
import { Checkbox, Field, Input } from "./ui/FormControls";

interface ExposurePanelProps {
  settings: ExposurePlanSettings;
  job: GcodeJob | null;
  hatchCount: number;
  polygonCount: number;
  onChange: (settings: Partial<ExposurePlanSettings>) => void;
  onGenerate: () => void;
  onDownload: () => void;
  onShowHatch: () => void;
  showHatch: boolean;
  disabled?: boolean;
}

export function ExposurePanel({
  settings,
  job,
  hatchCount,
  polygonCount,
  onChange,
  onGenerate,
  onDownload,
  onShowHatch,
  showHatch,
  disabled = false,
}: ExposurePanelProps) {
  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Экспонирование</h2>
      </header>

      <div className="form-grid">
        <Field label="Шаг hatch, mm">
          <Input
            type="number"
            min={0.01}
            step={0.01}
            value={settings.linePitch}
            onChange={(e) => onChange({ linePitch: Number(e.target.value) })}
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
          label="M4 dynamic power"
          checked={settings.useDynamicPower}
          onChange={(e) => onChange({ useDynamicPower: e.target.checked })}
        />
      </div>

      <div className="stats">
        <span>Полигонов: {polygonCount}</span>
        <span>Линий hatch: {hatchCount}</span>
        {job ? <span>G-code строк: {job.lineCount}</span> : null}
      </div>

      <div className="button-row">
        <button type="button" onClick={onGenerate} disabled={disabled}>
          Сгенерировать G-code
        </button>
        <button type="button" onClick={onShowHatch} disabled={disabled || hatchCount === 0}>
          {showHatch ? "Скрыть hatch (медь)" : "Показать hatch (лазер)"}
        </button>
        <button type="button" onClick={onDownload} disabled={!job}>
          Скачать .nc
        </button>
      </div>
    </section>
  );
}
