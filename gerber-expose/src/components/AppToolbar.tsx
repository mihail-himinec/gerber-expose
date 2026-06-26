import {
  GRID_STEP_OPTIONS,
  type DisplayUnit,
  unitDisplayName,
  unitLabel,
} from "../lib/viewer/units";
import { Picker } from "./ui/FormControls";
import { Menu } from "./ui/Menu";

interface AppToolbarProps {
  loading: boolean;
  gridStep: number;
  displayUnit: DisplayUnit;
  onOpen: () => void;
  onLoadSamples: () => void;
  onGridStepChange: (step: number) => void;
  onUnitChange: (unit: DisplayUnit) => void;
}

export function AppToolbar({
  loading,
  gridStep,
  displayUnit,
  onOpen,
  onLoadSamples,
  onGridStepChange,
  onUnitChange,
}: AppToolbarProps) {
  const unitSuffix = unitLabel(displayUnit);

  return (
    <header className="app-toolbar">
      <div className="toolbar-left">
        <div className="toolbar-brand">
          <span className="brand-mark" aria-hidden>G</span>
          <span className="toolbar-brand__title">Gerber Expose</span>
        </div>

        <div className="toolbar-left__actions">
          <button type="button" className="toolbar-text-btn" onClick={onOpen} disabled={loading}>
            <IconFolderOpen />
            <span>{loading ? "Загрузка..." : "Открыть"}</span>
          </button>

          <Menu
            triggerClassName="toolbar-text-btn"
            ariaLabel="Меню проекта"
            trigger={
              <>
                <IconSave />
                <span>Проект</span>
                <IconChevronDown />
              </>
            }
            items={[
              {
                label: "Загрузить пример",
                onClick: onLoadSamples,
                disabled: loading,
              },
            ]}
          />
        </div>
      </div>

      <div className="toolbar-right">
        <Picker
          className="ui-dropdown--toolbar"
          face={
            <>
              Grid: {gridStep}
              {unitSuffix}
            </>
          }
          value={gridStep}
          options={GRID_STEP_OPTIONS[displayUnit].map((step) => ({
            value: step,
            label: `${step} ${unitSuffix}`,
          }))}
          onChange={(value) => onGridStepChange(Number(value))}
          ariaLabel="Шаг сетки"
        />

        <Picker
          className="ui-dropdown--toolbar ui-dropdown--accent"
          face={
            <>
              <span className="ui-dropdown__muted">Unit:</span>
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
          accent
          ariaLabel="Единицы измерения"
        />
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

function IconChevronDown() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
