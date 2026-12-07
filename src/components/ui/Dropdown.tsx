import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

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

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  openUp: boolean;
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
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const selected = options.find((option) => String(option.value) === String(value));

  const updateMenuPosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) {
      return;
    }

    const rect = trigger.getBoundingClientRect();
    const gap = 4;
    const viewportPad = 8;
    const preferredMax = 240;
    const spaceBelow = window.innerHeight - rect.bottom - gap - viewportPad;
    const spaceAbove = rect.top - gap - viewportPad;
    const openUp = spaceBelow < 140 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(preferredMax, openUp ? spaceAbove : spaceBelow));
    // Picker triggers can be icon-sized; menu must still fit option labels.
    const minWidth = variant === "picker" ? 120 : rect.width;
    const width = Math.min(
      Math.max(rect.width, minWidth),
      window.innerWidth - viewportPad * 2,
    );
    const left = Math.min(
      Math.max(viewportPad, rect.left),
      Math.max(viewportPad, window.innerWidth - width - viewportPad),
    );

    setMenuPos({
      top: openUp ? rect.top - gap : rect.bottom + gap,
      left,
      width,
      maxHeight,
      openUp,
    });
  };

  useLayoutEffect(() => {
    if (!open) {
      setMenuPos(null);
      return;
    }

    updateMenuPosition();

    function handleReposition() {
      updateMenuPosition();
    }

    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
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

  const menu =
    open && menuPos
      ? createPortal(
          <ul
            ref={menuRef}
            id={listId}
            className={`ui-dropdown__menu${menuPos.openUp ? " ui-dropdown__menu--up" : ""}`}
            role="listbox"
            style={{
              top: menuPos.openUp ? undefined : menuPos.top,
              bottom: menuPos.openUp ? window.innerHeight - menuPos.top : undefined,
              left: menuPos.left,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight,
            }}
          >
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
                    title={typeof option.label === "string" ? option.label : undefined}
                    onClick={() => selectOption(option.value)}
                  >
                    {option.label}
                  </button>
                </li>
              );
            })}
          </ul>,
          document.body,
        )
      : null;

  const dropdown = (
    <div ref={rootRef} className={rootClass}>
      <button
        ref={triggerRef}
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
      {menu}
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
