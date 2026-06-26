import type { InputHTMLAttributes, ReactNode } from "react";

import { Dropdown, type DropdownOption } from "./Dropdown";

type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function Input({ className = "", ...props }: InputProps) {
  return <input className={`ui-input ${className}`.trim()} {...props} />;
}

interface FieldProps {
  label: string;
  children: ReactNode;
  className?: string;
}

export function Field({ label, children, className = "" }: FieldProps) {
  return (
    <label className={`ui-field ${className}`.trim()}>
      <span className="ui-field__label">{label}</span>
      {children}
    </label>
  );
}

interface SelectProps {
  label?: string;
  value: string | number;
  options: DropdownOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function Select({
  label,
  value,
  options,
  onChange,
  disabled,
  className,
  ariaLabel,
}: SelectProps) {
  return (
    <Dropdown
      variant="field"
      label={label}
      value={value}
      options={options}
      onChange={onChange}
      disabled={disabled}
      className={className}
      ariaLabel={ariaLabel}
    />
  );
}

interface PickerProps {
  value: string | number;
  options: DropdownOption[];
  onChange: (value: string) => void;
  face: ReactNode;
  accent?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function Picker({
  value,
  options,
  onChange,
  face,
  accent = false,
  disabled,
  className,
  ariaLabel,
}: PickerProps) {
  return (
    <Dropdown
      variant="picker"
      value={value}
      options={options}
      onChange={onChange}
      face={face}
      accent={accent}
      disabled={disabled}
      className={className}
      ariaLabel={ariaLabel}
    />
  );
}

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
}

export function Checkbox({ label, className = "", id, ...props }: CheckboxProps) {
  const inputId = id ?? `ui-checkbox-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <label className={`ui-checkbox ${className}`.trim()} htmlFor={inputId}>
      <input id={inputId} type="checkbox" className="ui-checkbox__input" {...props} />
      <span className="ui-checkbox__box" aria-hidden />
      <span className="ui-checkbox__label">{label}</span>
    </label>
  );
}

export function RangeInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="range" className="ui-range" {...props} />;
}

export type { DropdownOption };
