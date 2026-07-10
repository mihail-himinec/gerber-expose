import { isTauri } from "@tauri-apps/api/core";

import { buildJogCommand } from "../../grbl/grblJog";
import {
  grblAbortStream,
  grblConnect,
  grblConnectTcp,
  grblDisconnect,
  grblGetStreamState,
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
  onGrblStreamProgress,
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

/**
 * Resolve the connection handle string from a host URL and optional network port.
 * Exported so driverRegistry can compute the handle independently.
 */
export function resolveGrblHandle(hostUrl: string, networkPort?: number): string {
  const { host, tcpPort } = parseGrblHost(hostUrl, networkPort);
  return `${host}:${tcpPort}`;
}

/**
 * Creates a GRBL MachineDriver bound to a specific connection handle.
 * The handle identifies the physical port/address in the Rust backend registry.
 */
export function createGrblDriver(handle: string): MachineDriver {
  return {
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
        await grblConnectTcp(handle, host, tcpPort);
        return;
      }
      if (!port) {
        throw new MachineDriverError("Serial port is required", "not_connected");
      }
      await grblConnect(handle, port, baud ?? 115200);
    },

    async disconnect() {
      assertTauri();
      await grblDisconnect(handle);
    },

    async isConnected() {
      if (!isTauri()) {
        return false;
      }
      return grblIsConnected(handle);
    },

    async verifyConnection() {
      if (!(await this.isConnected())) {
        return null;
      }
      try {
        const status = await grblQueryStatus(handle);
        if (!status.state || status.state === "Unknown") {
          throw new Error("Invalid GRBL status");
        }
        return mapStatus(status);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/skipped during stream/i.test(msg)) {
          return { state: "Run", position: {} };
        }
        try {
          await grblDisconnect(handle);
        } catch {
          // ignore
        }
        return null;
      }
    },

    async queryStatus() {
      assertTauri();
      return mapStatus(await grblQueryStatus(handle));
    },

    async sendLine(line, waitForAck = true) {
      assertTauri();
      return grblSend(handle, line, waitForAck);
    },

    async sendCommandCollect(command) {
      assertTauri();
      return grblSendCollect(handle, command);
    },

    async streamGcode(gcode, onProgress) {
      assertTauri();
      await grblStreamGcode(handle, gcode, onProgress);
    },

    async abortStream() {
      assertTauri();
      await grblAbortStream(handle);
    },

    async pauseStream() {
      assertTauri();
      await grblPauseStream(handle);
    },

    async resumeStream() {
      assertTauri();
      await grblResumeStream(handle);
    },

    async getStreamState() {
      assertTauri();
      return grblGetStreamState(handle);
    },

    async subscribeStreamProgress(callback) {
      assertTauri();
      return onGrblStreamProgress(handle, callback);
    },

    async jog(delta, feedMmMin) {
      assertTauri();
      const command = buildJogCommand(delta.x, delta.y, delta.z, feedMmMin);
      await grblSend(handle, command);
    },

    async jogCancel() {
      assertTauri();
      await grblJogCancel(handle);
    },

    async softReset() {
      assertTauri();
      await grblSoftReset(handle);
    },

    async unlock() {
      assertTauri();
      await grblUnlock(handle);
    },

    async home() {
      assertTauri();
      await grblSend(handle, "$H", false);
    },

    async setWorkZero() {
      assertTauri();
      await grblSend(handle, "G10 L20 P1 X0 Y0 Z0");
    },

    async goToZero() {
      assertTauri();
      await grblSend(handle, "G90 G0 X0 Y0");
    },

    async emergencyStop() {
      assertTauri();
      await grblSoftReset(handle);
    },

    async subscribeLines(callback) {
      assertTauri();
      return onGrblLine(handle, callback);
    },
  };
}
