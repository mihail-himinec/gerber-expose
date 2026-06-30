import { isTauri } from "@tauri-apps/api/core";

import { buildJogCommand } from "../../grbl/grblJog";
import {
  grblAbortStream,
  grblConnect,
  grblDisconnect,
  grblIsConnected,
  grblJogCancel,
  grblQueryStatus,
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

export const grblDriver: MachineDriver = {
  firmware: "grbl",
  capabilities: {
    listSerialPorts: true,
    jog: true,
    jogCancel: true,
    streamGcode: true,
    abortStream: true,
    softReset: true,
    unlock: true,
    firmwareSettings: true,
    lineEvents: true,
  },

  async listSerialPorts() {
    assertTauri();
    return listSerialPorts();
  },

  async connect({ port, baud }) {
    assertTauri();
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

  async subscribeLines(callback) {
    assertTauri();
    return onGrblLine(callback);
  },
};
