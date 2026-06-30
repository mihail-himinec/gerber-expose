import { isTauri } from "@tauri-apps/api/core";

import { buildJogCommand } from "../../grbl/grblJog";
import {
  grblAbortStream,
  grblConnect,
  grblConnectTcp,
  grblDisconnect,
  grblIsConnected,
  grblJogCancel,
  grblPauseStream,
  grblQueryStatus,
  grblResumeStream,
  grblSend,
  grblSendCollect,
  grblSoftReset,
  grblStreamGcode,
  grblUnlock,
  listSerialPorts,
  onGrblLine,
  type GrblStatus,
} from "../../grbl/tauriGrbl";
import type { MachineDriver } from "../driver";
import { MachineDriverError, type MachineStatus } from "../types";

const DEFAULT_GRBL_TCP_PORT = 23;

function mapStatus(status: GrblStatus): MachineStatus {
  return {
    state: status.state,
    position: {
      mpos: status.mpos,
      wpos: status.wpos,
    },
  };
}

function assertTauri(): void {
  if (!isTauri()) {
    throw new MachineDriverError("GRBL requires the desktop app", "unsupported");
  }
}

/**
 * Normalize a user-entered Wi-Fi address into host + TCP port.
 * Accepts `192.168.1.50`, `192.168.1.50:23`, or `telnet://host:port`.
 * The profile's `networkPort` is the fallback when no port is embedded.
 */
function parseGrblHost(
  raw: string,
  fallbackPort = DEFAULT_GRBL_TCP_PORT,
): { host: string; tcpPort: number } {
  let value = raw.trim().replace(/^[a-z]+:\/\//i, "");
  value = value.replace(/\/+$/, "");

  const portMatch = value.match(/^(.*):(\d+)$/);
  if (portMatch) {
    return { host: portMatch[1], tcpPort: Number(portMatch[2]) || fallbackPort };
  }
  return { host: value, tcpPort: fallbackPort || DEFAULT_GRBL_TCP_PORT };
}

export const grblDriver: MachineDriver = {
  firmware: "grbl",
  capabilities: {
    listSerialPorts: true,
    jog: true,
    jogCancel: true,
    streamGcode: true,
    abortStream: true,
    pauseResume: true,
    softReset: true,
    unlock: true,
    homing: true,
    workZero: true,
    emergencyStop: true,
    firmwareSettings: true,
    lineEvents: true,
  },

  async listSerialPorts() {
    assertTauri();
    return listSerialPorts();
  },

  async connect({ port, baud, hostUrl, networkPort }) {
    assertTauri();
    if (hostUrl?.trim()) {
      const { host, tcpPort } = parseGrblHost(hostUrl, networkPort);
      if (!host) {
        throw new MachineDriverError("Wi-Fi host address is required", "not_connected");
      }
      await grblConnectTcp(host, tcpPort);
      return;
    }
    if (!port) {
      throw new MachineDriverError("Serial port is required", "not_connected");
    }
    await grblConnect(port, baud ?? 115200);
  },

  async disconnect() {
    assertTauri();
    await grblDisconnect();
  },

  async isConnected() {
    if (!isTauri()) {
      return false;
    }
    return grblIsConnected();
  },

  async verifyConnection() {
    if (!(await grblDriver.isConnected())) {
      return null;
    }
    try {
      const status = await grblQueryStatus();
      if (!status.state || status.state === "Unknown") {
        throw new Error("Invalid GRBL status");
      }
      return mapStatus(status);
    } catch {
      try {
        await grblDisconnect();
      } catch {
        // ignore
      }
      return null;
    }
  },

  async queryStatus() {
    assertTauri();
    return mapStatus(await grblQueryStatus());
  },

  async sendLine(line, waitForAck = true) {
    assertTauri();
    return grblSend(line, waitForAck);
  },

  async sendCommandCollect(command) {
    assertTauri();
    return grblSendCollect(command);
  },

  async streamGcode(gcode, onProgress) {
    assertTauri();
    await grblStreamGcode(gcode, onProgress);
  },

  async abortStream() {
    assertTauri();
    await grblAbortStream();
  },

  async pauseStream() {
    assertTauri();
    await grblPauseStream();
  },

  async resumeStream() {
    assertTauri();
    await grblResumeStream();
  },

  async jog(delta, feedMmMin) {
    assertTauri();
    const command = buildJogCommand(delta.x, delta.y, delta.z, feedMmMin);
    await grblSend(command);
  },

  async jogCancel() {
    assertTauri();
    await grblJogCancel();
  },

  async softReset() {
    assertTauri();
    await grblSoftReset();
  },

  async unlock() {
    assertTauri();
    await grblUnlock();
  },

  async home() {
    assertTauri();
    // Homing can take many seconds; don't block on `ok` or the read loop times out.
    await grblSend("$H", false);
  },

  async setWorkZero() {
    assertTauri();
    // Zero the active work coordinate system (G54) at the current machine position.
    await grblSend("G10 L20 P1 X0 Y0 Z0");
  },

  async goToZero() {
    assertTauri();
    await grblSend("G90 G0 X0 Y0");
  },

  async emergencyStop() {
    assertTauri();
    // Soft-reset halts motion immediately and turns the laser/spindle off.
    await grblSoftReset();
  },

  async subscribeLines(callback) {
    assertTauri();
    return onGrblLine(callback);
  },
};
