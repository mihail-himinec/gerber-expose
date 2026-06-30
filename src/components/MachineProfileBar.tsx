import { useEffect, useId, useRef, useState } from "react";

import { formatWorkArea, type MachineProfile } from "../lib/machine";
import { formatCount } from "../lib/formatCount";
import { useI18n } from "../i18n";
import { MachineProfileIcon } from "./MachineProfileIcon";
import { Select } from "./ui/FormControls";

const BAUD_OPTIONS = [115200, 230400, 250000, 921600];

interface MachineProfileBarProps {
  profiles: MachineProfile[];
  activeProfile: MachineProfile;
  connected: boolean;
  disabled?: boolean;
  onSelectProfile: (id: string) => void;
  onAddProfile: () => void;
  onDuplicateProfile: () => void;
  onDeleteProfile: () => void;
  onEditProfile: () => void;
  onBaudChange: (baud: number) => void;
  onConnectClick: () => void;
}

export function MachineProfileBar({
  profiles,
  activeProfile,
  connected,
  disabled = false,
  onSelectProfile,
  onAddProfile,
  onDuplicateProfile,
  onDeleteProfile,
  onEditProfile,
  onBaudChange,
  onConnectClick,
}: MachineProfileBarProps) {
  const { t, locale } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    function handlePointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <div className="machine-profile-bar">
      <div className="machine-profile-bar__header">
        <div className="machine-profile-bar__title">
          <MachineProfileIcon size={22} />
          <span>{t("machine.deviceLabel")}</span>
        </div>
        <div className="machine-profile-bar__header-actions">
          <button
            type="button"
            className={`machine-profile-bar__icon-btn${connected ? " machine-profile-bar__icon-btn--online" : ""}`}
            onClick={onConnectClick}
            title={connected ? t("machine.online") : t("machine.openConnection")}
            aria-label={connected ? t("machine.online") : t("machine.openConnection")}
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
              <path
                d="M3 10.5a7 7 0 0 1 12.2-4.7M17 9.5a7 7 0 0 1-12.2 4.7"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="10" cy="10" r="1.8" fill="currentColor" />
            </svg>
          </button>
          <button
            type="button"
            className="machine-profile-bar__icon-btn"
            onClick={onEditProfile}
            title={t("machine.profileEdit")}
            aria-label={t("machine.profileEdit")}
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
              <path
                d="M3 14.5v2.5h2.5l7.4-7.4-2.5-2.5L3 14.5zm11.3-8.8a.7.7 0 0 0 0-1l-1.5-1.5a.7.7 0 0 0-1 0l-1.2 1.2 2.5 2.5 1.2-1.2z"
                fill="currentColor"
              />
            </svg>
          </button>
        </div>
      </div>

      <div className="machine-profile-bar__cards">
        <div className="machine-profile-card machine-profile-card--main" ref={rootRef}>
          <button
            type="button"
            className="machine-profile-card__trigger"
            disabled={disabled}
            aria-expanded={menuOpen}
            aria-controls={listId}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <MachineProfileIcon />
            <span className="machine-profile-card__name">
              <span className="machine-profile-card__name-text">{activeProfile.name}</span>
              <span className="machine-profile-card__firmware">
                {t(`machine.firmware.${activeProfile.firmware}`)}
              </span>
            </span>
            <span className="machine-profile-card__chevron" aria-hidden>
              ▾
            </span>
          </button>

          {menuOpen ? (
            <div className="machine-profile-card__menu" id={listId} role="listbox">
              {profiles.map((profile) => (
                <button
                  key={profile.id}
                  type="button"
                  role="option"
                  aria-selected={profile.id === activeProfile.id}
                  className={`machine-profile-card__option${
                    profile.id === activeProfile.id ? " machine-profile-card__option--active" : ""
                  }`}
                  onClick={() => {
                    onSelectProfile(profile.id);
                    setMenuOpen(false);
                  }}
                >
                  <MachineProfileIcon />
                  <span className="machine-profile-card__option-text">
                    <strong>{profile.name}</strong>
                    <small>
                      {t(`machine.firmware.${profile.firmware}`)} · {formatWorkArea(profile)} mm ·{" "}
                      {formatCount(profile.baud, locale)}
                    </small>
                  </span>
                </button>
              ))}
              <div className="machine-profile-card__menu-divider" />
              <button
                type="button"
                className="machine-profile-card__menu-action"
                onClick={() => {
                  onAddProfile();
                  setMenuOpen(false);
                }}
              >
                {t("machine.profileAdd")}
              </button>
              <button
                type="button"
                className="machine-profile-card__menu-action"
                onClick={() => {
                  onDuplicateProfile();
                  setMenuOpen(false);
                }}
              >
                {t("machine.profileDuplicate")}
              </button>
              {profiles.length > 1 ? (
                <button
                  type="button"
                  className="machine-profile-card__menu-action machine-profile-card__menu-action--danger"
                  onClick={() => {
                    onDeleteProfile();
                    setMenuOpen(false);
                  }}
                >
                  {t("machine.profileDelete")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="machine-profile-card machine-profile-card--chip">
          <span className="machine-profile-card__chip-label">{t("machine.baud")}</span>
          <Select
            className="machine-profile-card__chip-select"
            value={activeProfile.baud}
            disabled={disabled || connected || activeProfile.connection === "network"}
            options={BAUD_OPTIONS.map((rate) => ({
              value: rate,
              label: formatCount(rate, locale),
            }))}
            onChange={(value) => onBaudChange(Number(value))}
            ariaLabel={t("machine.baud")}
          />
        </div>

        <button
          type="button"
          className="machine-profile-card machine-profile-card--chip machine-profile-card--area"
          onClick={onEditProfile}
          disabled={disabled}
          title={t("machine.profileEdit")}
        >
          <span className="machine-profile-card__chip-label">{t("machine.workArea")}</span>
          <span className="machine-profile-card__chip-value">
            {formatWorkArea(activeProfile)} mm
          </span>
        </button>
      </div>
    </div>
  );
}
