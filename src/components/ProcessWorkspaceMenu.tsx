import { useEffect, useId, useRef, useState } from "react";

import { OPERATION_KINDS, type OperationKind } from "../lib/machine";
import { useI18n } from "../i18n";

interface ProcessWorkspaceMenuProps {
  value: OperationKind;
  onChange: (mode: OperationKind) => void;
  disabled?: boolean;
}

function modeTitle(t: ReturnType<typeof useI18n>["t"], mode: OperationKind): string {
  return mode === "mill" ? t("processMenu.millTitle") : t("processMenu.exposureTitle");
}

function modeSubtitle(t: ReturnType<typeof useI18n>["t"], mode: OperationKind): string {
  return mode === "mill" ? t("processMenu.millSubtitle") : t("processMenu.exposureSubtitle");
}

function modeRailLabel(t: ReturnType<typeof useI18n>["t"], mode: OperationKind): string {
  return mode === "mill" ? t("processMenu.millTool") : t("processMenu.exposureTool");
}

/** SolidCraft-style left ribbon rail: Exposure (Laser) vs Milling. */
export function ProcessWorkspaceMenu({ value, onChange, disabled }: ProcessWorkspaceMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="process-workspace-menu">
      <button
        type="button"
        className={`process-workspace-menu__trigger${open ? " process-workspace-menu__trigger--open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t("processMenu.switcher")}
        title={modeTitle(t, value)}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="process-workspace-menu__glyph" aria-hidden>
          {value === "mill" ? <IconMillRail /> : <IconLaserRail />}
        </span>
        <span className="process-workspace-menu__label">{modeRailLabel(t, value)}</span>
        <svg
          className="process-workspace-menu__chevron"
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open ? (
        <div id={menuId} className="process-workspace-menu__panel" role="menu">
          <p className="process-workspace-menu__heading">{t("processMenu.changeWorkspace")}</p>
          {OPERATION_KINDS.map((mode) => {
            const active = mode === value;
            return (
              <button
                key={mode}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`process-workspace-menu__item${active ? " process-workspace-menu__item--active" : ""}`}
                disabled={disabled}
                onClick={() => {
                  onChange(mode);
                  setOpen(false);
                }}
              >
                <span className="process-workspace-menu__item-icon" aria-hidden>
                  {mode === "mill" ? <IconMillRail /> : <IconLaserRail />}
                </span>
                <span className="process-workspace-menu__item-copy">
                  <span className="process-workspace-menu__item-title">{modeTitle(t, mode)}</span>
                  <span className="process-workspace-menu__item-sub">{modeSubtitle(t, mode)}</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function IconLaserRail() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {/* laser head */}
      <rect x="8" y="2.5" width="8" height="5.5" rx="1.1" />
      <path d="M10 8h4v2.2H10z" />
      {/* beam */}
      <path d="M12 10.2v5.3" />
      <path d="M12 12.2 9.6 14M12 12.2 14.4 14" opacity="0.55" />
      {/* board + hit point */}
      <path d="M4.5 18.5h15" />
      <path d="M6.5 21h11" opacity="0.45" />
      <circle cx="12" cy="16.6" r="1.35" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconMillRail() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {/* collet / shank */}
      <path d="M9.5 2.5h5v3.2h-5z" />
      <path d="M10.25 5.7h3.5v2.1h-3.5z" />
      {/* flutes */}
      <path d="M10.5 7.8 9 16.2h6L13.5 7.8" />
      <path d="M12 7.8v8.4" opacity="0.55" />
      {/* tip */}
      <path d="M9 16.2 12 21.2 15 16.2" />
    </svg>
  );
}
