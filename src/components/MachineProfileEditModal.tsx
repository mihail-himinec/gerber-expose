import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import type { MachineConnectionKind, MachineFirmware, MachineProfile } from "../lib/machine";
import { useI18n } from "../i18n";
import { Field, Input, Select } from "./ui/FormControls";

interface MachineProfileEditModalProps {
  profile: MachineProfile;
  canDelete: boolean;
  onSave: (profile: MachineProfile) => void;
  onDelete: () => void;
  onClose: () => void;
}

const FIRMWARE_OPTIONS: MachineFirmware[] = ["grbl", "moonraker"];

export function MachineProfileEditModal({
  profile,
  canDelete,
  onSave,
  onDelete,
  onClose,
}: MachineProfileEditModalProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(profile);

  useEffect(() => {
    setDraft(profile);
  }, [profile]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function handleFirmwareChange(firmware: MachineFirmware) {
    const connection: MachineConnectionKind = firmware === "moonraker" ? "network" : "serial";
    setDraft((prev) => ({ ...prev, firmware, connection }));
  }

  function handleSave() {
    const name = draft.name.trim();
    if (!name) {
      return;
    }
    onSave({
      ...draft,
      name,
      workWidthMm: Math.max(1, draft.workWidthMm),
      workHeightMm: Math.max(1, draft.workHeightMm),
    });
    onClose();
  }

  return createPortal(
    <div
      className="gcode-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="machine-profile-edit-title"
    >
      <div className="gcode-modal__backdrop" onClick={onClose} />
      <div
        className="gcode-modal__panel gcode-modal__panel--form"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="gcode-modal__header">
          <div className="gcode-modal__title-wrap">
            <h2 id="machine-profile-edit-title">{t("machine.profileEditTitle")}</h2>
          </div>
          <div className="gcode-modal__actions">
            <button type="button" className="gcode-modal__close" onClick={onClose}>
              {t("gcodeViewer.close")}
            </button>
          </div>
        </header>

        <div className="machine-profile-edit">
          <Field label={t("machine.profileName")}>
            <Input
              value={draft.name}
              onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
            />
          </Field>

          <Field label={t("machine.profileFirmware")}>
            <Select
              value={draft.firmware}
              options={FIRMWARE_OPTIONS.map((firmware) => ({
                value: firmware,
                label: t(`machine.firmware.${firmware}`),
              }))}
              onChange={(value) => handleFirmwareChange(value as MachineFirmware)}
            />
          </Field>

          {draft.connection === "network" ? (
            <Field label={t("machine.hostUrl")}>
              <Input
                value={draft.hostUrl}
                placeholder="http://192.168.1.50"
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, hostUrl: event.target.value }))
                }
              />
            </Field>
          ) : null}

          <div className="machine-profile-edit__grid">
            <Field label={t("machine.workWidth")}>
              <Input
                type="number"
                min={1}
                step={1}
                value={draft.workWidthMm}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    workWidthMm: Number(event.target.value) || prev.workWidthMm,
                  }))
                }
              />
            </Field>
            <Field label={t("machine.workHeight")}>
              <Input
                type="number"
                min={1}
                step={1}
                value={draft.workHeightMm}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    workHeightMm: Number(event.target.value) || prev.workHeightMm,
                  }))
                }
              />
            </Field>
          </div>

          <div className="machine-profile-edit__actions">
            {canDelete ? (
              <button
                type="button"
                className="machine-profile-edit__danger"
                onClick={() => {
                  onDelete();
                  onClose();
                }}
              >
                {t("machine.profileDelete")}
              </button>
            ) : (
              <p className="machine-profile-edit__hint">{t("machine.profileDeleteLast")}</p>
            )}
            <button type="button" className="machine-profile-edit__primary" onClick={handleSave}>
              {t("machine.profileSave")}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
