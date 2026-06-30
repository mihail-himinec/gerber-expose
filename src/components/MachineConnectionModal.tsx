import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { hasLikelyGrblPort } from "../lib/grbl/serialPorts";
import type { MachineProfile } from "../lib/machine";
import { formatCount } from "../lib/formatCount";
import { useI18n } from "../i18n";
import { Field, Input, Select } from "./ui/FormControls";

const BAUD_OPTIONS = [115200, 230400, 250000, 921600];

interface MachineConnectionModalProps {
  profile: MachineProfile;
  ports: string[];
  selectedPort: string;
  baud: number;
  connected: boolean;
  onPortChange: (port: string) => void;
  onBaudChange: (baud: number) => void;
  onHostUrlChange: (hostUrl: string) => void;
  onNetworkPortChange: (networkPort: number) => void;
  onRefresh: () => void | Promise<void>;
  onConnect: () => void | Promise<void>;
  onDisconnect: () => void | Promise<void>;
  onClose: () => void;
}

export function MachineConnectionModal({
  profile,
  ports,
  selectedPort,
  baud,
  connected,
  onPortChange,
  onBaudChange,
  onHostUrlChange,
  onNetworkPortChange,
  onRefresh,
  onConnect,
  onDisconnect,
  onClose,
}: MachineConnectionModalProps) {
  const { t, locale } = useI18n();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isNetwork = profile.connection === "network";
  const isGrblNetwork = isNetwork && profile.firmware === "grbl";

  useEffect(() => {
    if (!isNetwork) {
      void onRefresh();
    }
  }, [isNetwork, onRefresh]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function handleConnect() {
    setConnecting(true);
    setError(null);
    try {
      await onConnect();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("machine.connectError"));
    } finally {
      setConnecting(false);
    }
  }

  const canConnect = isNetwork ? Boolean(profile.hostUrl.trim()) : Boolean(selectedPort);

  const networkHint =
    profile.firmware === "moonraker"
      ? t("machine.connectionNetworkHintMoonraker")
      : t("machine.connectionNetworkHintGrbl");

  const connectedNetworkLabel = isGrblNetwork
    ? `${profile.hostUrl}:${profile.networkPort}`
    : profile.hostUrl;

  return createPortal(
    <div
      className="gcode-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="machine-connection-title"
    >
      <div className="gcode-modal__backdrop" onClick={onClose} />
      <div
        className="gcode-modal__panel gcode-modal__panel--form"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="gcode-modal__header">
          <div className="gcode-modal__title-wrap">
            <h2 id="machine-connection-title">{t("machine.connectionModalTitle")}</h2>
            <span className="gcode-modal__meta">
              {t(`machine.firmware.${profile.firmware}`)}
              {" · "}
              {t(`machine.connection.${profile.connection}`)}
              {connected
                ? isNetwork
                  ? ` · ${connectedNetworkLabel}`
                  : t("machine.connectionInfo", {
                      port: selectedPort,
                      baud: formatCount(baud, locale),
                    })
                : null}
            </span>
          </div>
          <div className="gcode-modal__actions">
            <button type="button" className="gcode-modal__close" onClick={onClose}>
              {t("gcodeViewer.close")}
            </button>
          </div>
        </header>

        <div className="machine-connection-modal">
          {isNetwork ? (
            <>
              <p className="machine-connection-modal__hint">{networkHint}</p>
              <Field
                label={profile.firmware === "moonraker" ? t("machine.hostUrl") : t("machine.hostUrlGrbl")}
              >
                <Input
                  value={profile.hostUrl}
                  disabled={connected || connecting}
                  placeholder={
                    profile.firmware === "moonraker" ? "http://192.168.1.50" : "192.168.1.100"
                  }
                  onChange={(event) => onHostUrlChange(event.target.value)}
                />
              </Field>
              {isGrblNetwork ? (
                <Field label={t("machine.networkPort")}>
                  <Input
                    type="number"
                    min={1}
                    max={65535}
                    value={profile.networkPort}
                    disabled={connected || connecting}
                    onChange={(event) =>
                      onNetworkPortChange(Number(event.target.value) || profile.networkPort)
                    }
                  />
                </Field>
              ) : null}
            </>
          ) : (
            <>
              {ports.length === 0 ? (
                <p className="machine-connection-modal__hint">{t("machine.connectNoDevice")}</p>
              ) : !hasLikelyGrblPort(ports) ? (
                <p className="machine-connection-modal__hint">{t("machine.connectionNoUsbHint")}</p>
              ) : (
                <p className="machine-connection-modal__hint">{t("machine.connectionHint")}</p>
              )}

              <Select
                className="form-grid__span"
                label={t("machine.comPort")}
                value={selectedPort}
                disabled={connected || connecting}
                options={
                  ports.length === 0
                    ? [{ value: "", label: t("machine.noPorts"), disabled: true }]
                    : ports.map((port) => ({ value: port, label: port }))
                }
                onChange={onPortChange}
              />
              <Field label={t("machine.baud")}>
                <Select
                  value={baud}
                  disabled={connected || connecting}
                  options={BAUD_OPTIONS.map((rate) => ({
                    value: rate,
                    label: formatCount(rate, locale),
                  }))}
                  onChange={(value) => onBaudChange(Number(value))}
                />
              </Field>
            </>
          )}

          {error ? <p className="machine-connection-modal__error">{error}</p> : null}

          <div className="machine-connection-modal__actions">
            {!isNetwork ? (
              <button
                type="button"
                className="machine-connection-modal__ghost"
                onClick={() => void onRefresh()}
                disabled={connected || connecting}
              >
                {t("machine.refreshPorts")}
              </button>
            ) : (
              <span />
            )}

            {!connected ? (
              <button
                type="button"
                className="machine-connection-modal__primary"
                onClick={() => void handleConnect()}
                disabled={!canConnect || connecting}
              >
                {connecting ? t("machine.connecting") : t("machine.connect")}
              </button>
            ) : (
              <button
                type="button"
                className="machine-connection-modal__danger"
                onClick={() => {
                  void onDisconnect();
                  onClose();
                }}
              >
                {t("machine.disconnect")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
