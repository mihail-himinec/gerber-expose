import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import type {
  MachineConnectionKind,
  MachineFirmware,
  MachineProfile,
  MachineTool,
} from "../lib/machine";
import { formatCount } from "../lib/formatCount";
import { useI18n } from "../i18n";
import { Field, Input, Select } from "./ui/FormControls";

const BAUD_OPTIONS = [115200, 230400, 250000, 921600];

interface MachineProfileEditModalProps {
  profile: MachineProfile;
  canDelete: boolean;
  ports: string[];
  onRefreshPorts: () => void | Promise<void>;
  onSave: (profile: MachineProfile) => void;
  onDelete: () => void;
  onClose: () => void;
}

const FIRMWARE_OPTIONS: MachineFirmware[] = ["grbl", "moonraker"];
const CONNECTION_OPTIONS: MachineConnectionKind[] = ["serial", "network"];
const TOOL_OPTIONS: MachineTool[] = ["laser", "mill"];

export function MachineProfileEditModal({
  profile,
  canDelete,
  ports,
  onRefreshPorts,
  onSave,
  onDelete,
  onClose,
}: MachineProfileEditModalProps) {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState(profile);

  useEffect(() => {
    setDraft(profile);
  }, [profile]);

  useEffect(() => {
    if (draft.connection === "serial") {
      void onRefreshPorts();
    }
  }, [draft.connection, onRefreshPorts]);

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
    setDraft((prev) => ({
      ...prev,
      firmware,
      connection: firmware === "moonraker" && prev.connection === "serial" ? "network" : prev.connection,
    }));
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
      networkPort: Math.max(1, draft.networkPort),
    });
    onClose();
  }

  const isGrblNetwork = draft.firmware === "grbl" && draft.connection === "network";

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

          <Field label={t("machine.profileTool")}>
            <Select
              value={draft.tool}
              options={TOOL_OPTIONS.map((tool) => ({
                value: tool,
                label: t(`machine.tool.${tool}`),
              }))}
              onChange={(value) => setDraft((prev) => ({ ...prev, tool: value as MachineTool }))}
            />
          </Field>

          <Field label={t("machine.profileConnection")}>
            <Select
              value={draft.connection}
              options={CONNECTION_OPTIONS.map((connection) => ({
                value: connection,
                label: t(`machine.connection.${connection}`),
              }))}
              onChange={(value) =>
                setDraft((prev) => ({ ...prev, connection: value as MachineConnectionKind }))
              }
            />
          </Field>

          {draft.connection === "network" ? (
            <>
              <Field
                label={draft.firmware === "moonraker" ? t("machine.hostUrl") : t("machine.hostUrlGrbl")}
              >
                <Input
                  value={draft.hostUrl}
                  placeholder={
                    draft.firmware === "moonraker" ? "http://192.168.1.50" : "192.168.1.100"
                  }
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, hostUrl: event.target.value }))
                  }
                />
              </Field>
              {isGrblNetwork ? (
                <Field label={t("machine.networkPort")}>
                  <Input
                    type="number"
                    min={1}
                    max={65535}
                    value={draft.networkPort}
                    onChange={(event) =>
                      setDraft((prev) => ({
                        ...prev,
                        networkPort: Number(event.target.value) || prev.networkPort,
                      }))
                    }
                  />
                </Field>
              ) : null}
            </>
          ) : (
            <>
              <div className="machine-profile-edit__serial">
                <Select
                  className="machine-profile-edit__serial-port"
                  label={t("machine.comPort")}
                  value={draft.port}
                  options={
                    ports.length === 0
                      ? [
                          draft.port
                            ? { value: draft.port, label: draft.port }
                            : { value: "", label: t("machine.noPorts"), disabled: true },
                        ]
                      : ports.map((port) => ({ value: port, label: port }))
                  }
                  onChange={(value) => setDraft((prev) => ({ ...prev, port: value }))}
                />
                <button
                  type="button"
                  className="machine-profile-edit__refresh"
                  onClick={() => void onRefreshPorts()}
                >
                  {t("machine.refreshPorts")}
                </button>
              </div>
              <Field label={t("machine.baud")}>
                <Select
                  value={draft.baud}
                  options={BAUD_OPTIONS.map((rate) => ({
                    value: rate,
                    label: formatCount(rate, locale),
                  }))}
                  onChange={(value) =>
                    setDraft((prev) => ({ ...prev, baud: Number(value) || prev.baud }))
                  }
                />
              </Field>
            </>
          )}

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
