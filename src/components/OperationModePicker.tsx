import { OPERATION_KINDS, type OperationKind } from "../lib/machine";
import { useI18n } from "../i18n";

function modeLabel(t: ReturnType<typeof useI18n>["t"], mode: OperationKind): string {
  switch (mode) {
    case "mill":
      return t("mill.title");
    default:
      return t("exposure.title");
  }
}

interface OperationModePickerProps {
  value: OperationKind;
  onChange: (mode: OperationKind) => void;
  disabled?: boolean;
}

export function OperationModePicker({ value, onChange, disabled }: OperationModePickerProps) {
  const { t } = useI18n();

  return (
    <div className="operation-mode-picker">
      <div className="toggle-group operation-mode-picker__tiles" role="group" aria-label={t("panels.mode")}>
        {OPERATION_KINDS.map((mode) => (
          <button
            key={mode}
            type="button"
            className={`toggle-group__btn${value === mode ? " toggle-group__btn--active" : ""}`}
            aria-pressed={value === mode}
            disabled={disabled}
            onClick={() => onChange(mode)}
          >
            {modeLabel(t, mode)}
          </button>
        ))}
      </div>
    </div>
  );
}
