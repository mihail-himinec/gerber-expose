import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export interface DropdownOption {
  value: string | number;
  label: ReactNode;
  disabled?: boolean;
}

interface DropdownProps {
  value: string | number;
  options: DropdownOption[];
  onChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
  variant?: "field" | "picker";
  accent?: boolean;
  face?: ReactNode;
  ariaLabel?: string;
}

export function Dropdown({
  value,
  options,
  onChange,
  label,
  disabled = false,
  className = "",
  variant = "field",
  accent = false,
  face,
  ariaLabel,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((option) => String(option.value) === String(value));

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function selectOption(nextValue: string | number) {
    onChange(String(nextValue));
    setOpen(false);
  }

  const triggerContent =
    face ??
    (variant === "picker" ? (
      selected?.label
    ) : (
      <span className="ui-dropdown__value">{selected?.label ?? "—"}</span>
    ));

  const rootClass = [
    "ui-dropdown",
    `ui-dropdown--${variant}`,
    accent ? "ui-dropdown--accent" : "",
    open ? "ui-dropdown--open" : "",
    disabled ? "ui-dropdown--disabled" : "",
    variant === "field" && label ? "" : className,
  ]
    .filter(Boolean)
    .join(" ");

  const dropdown = (
    <div ref={rootRef} className={rootClass}>
      <button
        type="button"
        className="ui-dropdown__trigger"
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="ui-dropdown__trigger-content">{triggerContent}</span>
        <ChevronDownIcon />
      </button>

      {open ? (
        <ul id={listId} className="ui-dropdown__menu" role="listbox">
          {options.map((option) => {
            const isSelected = String(option.value) === String(value);
            return (
              <li key={String(option.value)} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={option.disabled}
                  className={`ui-dropdown__option ${isSelected ? "ui-dropdown__option--selected" : ""}`}
                  onClick={() => selectOption(option.value)}
                >
                  {option.label}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );

  if (variant === "field" && label) {
    return (
      <div className={["ui-field", className].filter(Boolean).join(" ")}>
        <span className="ui-field__label">{label}</span>
        {dropdown}
      </div>
    );
  }

  return dropdown;
}

function ChevronDownIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
