import { OPERATION_KINDS, type OperationKind } from "../lib/machine";
import { useI18n } from "../i18n";
import { Select } from "./ui/FormControls";

function modeLabel(t: ReturnType<typeof useI18n>["t"], mode: OperationKind): string {
  switch (mode) {
    case "mill":
      return t("mill.title");
    default:
      return t("exposure.title");
  }
}

function isOperationKind(value: string): value is OperationKind {
  return (OPERATION_KINDS as readonly string[]).includes(value);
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
      <Select
        className="operation-mode-picker__select"
        label={t("panels.operation")}
        value={value}
        disabled={disabled}
        ariaLabel={t("panels.mode")}
        options={OPERATION_KINDS.map((mode) => ({
          value: mode,
          label: modeLabel(t, mode),
        }))}
        onChange={(next) => {
          if (isOperationKind(next)) {
            onChange(next);
          }
        }}
      />
    </div>
  );
}
