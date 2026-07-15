import { useEffect, useId, useRef, useState } from "react";

import { formatWorkArea, type MachineProfile } from "../lib/machine";
import { formatCount } from "../lib/formatCount";
import { useI18n } from "../i18n";
import { MachineProfileIcon } from "./MachineProfileIcon";

interface MachineProfileBarProps {
  profiles: MachineProfile[];
  activeProfile: MachineProfile;
  connected: boolean;
  disabled?: boolean;
  settingsAvailable?: boolean;
  settingsDisabled?: boolean;
  configAvailable?: boolean;
  configDisabled?: boolean;
  onSelectProfile: (id: string) => void;
  onAddProfile: () => void;
  onDuplicateProfile: () => void;
  onDeleteProfile: () => void;
  onEditProfile: () => void;
  onConnectClick: () => void;
  onOpenSettings?: () => void;
  onOpenConfig?: () => void;
}

export function MachineProfileBar({
  profiles,
  activeProfile,
  connected,
  disabled = false,
  settingsAvailable = false,
  settingsDisabled = false,
  configAvailable = false,
  configDisabled = false,
  onSelectProfile,
  onAddProfile,
  onDuplicateProfile,
  onDeleteProfile,
  onEditProfile,
  onConnectClick,
  onOpenSettings,
  onOpenConfig,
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
          {configAvailable && onOpenConfig ? (
            <button
              type="button"
              className="machine-profile-bar__icon-btn"
              onClick={onOpenConfig}
              disabled={configDisabled}
              title={t("machine.configTitle")}
              aria-label={t("machine.configTitle")}
            >
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
                <rect x="4" y="3" width="12" height="14" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <line x1="7" y1="7" x2="13" y2="7" stroke="currentColor" strokeWidth="1.2" />
                <line x1="7" y1="10" x2="13" y2="10" stroke="currentColor" strokeWidth="1.2" />
                <line x1="7" y1="13" x2="10" y2="13" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </button>
          ) : null}
          {settingsAvailable && onOpenSettings ? (
            <button
              type="button"
              className="machine-profile-bar__icon-btn"
              onClick={onOpenSettings}
              disabled={settingsDisabled}
              title={t("machine.sectionSettings")}
              aria-label={t("machine.sectionSettings")}
            >
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
                <path
                  d="M8.2 2.5h3.6l.4 1.6a5.6 5.6 0 0 1 1.4.8l1.6-.5 1.8 3.1-1.2 1.2c.1.4.2.8.2 1.3s-.1.9-.2 1.3l1.2 1.2-1.8 3.1-1.6-.5a5.6 5.6 0 0 1-1.4.8l-.4 1.6H8.2l-.4-1.6a5.6 5.6 0 0 1-1.4-.8l-1.6.5-1.8-3.1 1.2-1.2a5.8 5.8 0 0 1-.2-1.3c0-.5.1-.9.2-1.3L3 7.5l1.8-3.1 1.6.5a5.6 5.6 0 0 1 1.4-.8l.4-1.6z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
                <circle cx="10" cy="10" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            className={`machine-profile-bar__icon-btn${connected ? " machine-profile-bar__icon-btn--online" : ""}`}
            onClick={onConnectClick}
            title={connected ? t("machine.disconnect") : t("machine.openConnection")}
            aria-label={connected ? t("machine.disconnect") : t("machine.openConnection")}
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
                      {t(`machine.firmware.${profile.firmware}`)} ·{" "}
                      {profile.connection === "network"
                        ? t("machine.connection.network")
                        : formatCount(profile.baud, locale)}{" "}
                      · {formatWorkArea(profile)} mm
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
      </div>
    </div>
  );
}
