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
  grblUploadLocalfs,
  listSerialPorts,
  onGrblLine,
  onGrblStreamProgress,
  type GrblStatus,
} from "../../grbl/tauriGrbl";
import type { MachineDriver, SdCardEntry, SdCardInfo } from "../driver";
import { MachineDriverError, type MachineStatus } from "../types";

const DEFAULT_GRBL_TCP_PORT = 23;

const RE_SD_FILE = /^\[FILE:\s*(.+?)\|SIZE:(\d+)]$/;
const RE_SD_DIR = /^\[DIR:(.+?)]$/;
const RE_SD_SUMMARY = /^\[.*Free:([\d.]+)\s*(\w+)\s+Used:([\d.]+)\s*(\w+)\s+Total:([\d.]+)\s*(\w+)]$/;

function parseSizeToBytes(value: number, unit: string): number {
  switch (unit.toUpperCase()) {
    case "KB": return value * 1024;
    case "MB": return value * 1024 * 1024;
    case "GB": return value * 1024 * 1024 * 1024;
    case "TB": return value * 1024 * 1024 * 1024 * 1024;
    default: return value;
  }
}

function parseSdList(lines: string[]): SdCardInfo {
  const files: SdCardEntry[] = [];
  let freeBytes = 0;
  let usedBytes = 0;
  let totalBytes = 0;

  for (const raw of lines) {
    const line = raw.trim();
    const fileMatch = RE_SD_FILE.exec(line);
    if (fileMatch) {
      files.push({ name: fileMatch[1].trim(), size: Number(fileMatch[2]), isDir: false });
      continue;
    }
    const dirMatch = RE_SD_DIR.exec(line);
    if (dirMatch) {
      files.push({ name: dirMatch[1].trim(), size: 0, isDir: true });
      continue;
    }
    const sumMatch = RE_SD_SUMMARY.exec(line);
    if (sumMatch) {
      freeBytes = parseSizeToBytes(Number(sumMatch[1]), sumMatch[2]);
      usedBytes = parseSizeToBytes(Number(sumMatch[3]), sumMatch[4]);
      totalBytes = parseSizeToBytes(Number(sumMatch[5]), sumMatch[6]);
    }
  }
  return { files, freeBytes, usedBytes, totalBytes };
}

function mapStatus(status: GrblStatus): MachineStatus {
  return {
    state: status.state,
    position: {
      mpos: status.mpos,
      wpos: status.wpos,
    },
    ...(status.sd != null ? { sd: { percent: status.sd } } : {}),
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
  // The serial port is a shared, single-owner resource. A user-initiated read
  // (SD/localfs listing) can transiently collide with something else holding
  // the port; the backend reports "Port busy". Retry a few times before
  // surfacing an error so these routine reads just work.
  const sendCollectRetry = async (cmd: string, attempts = 6): Promise<string[]> => {
    let lastErr: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        return await grblSendCollect(handle, cmd);
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (!/port busy/i.test(msg)) throw err;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    throw lastErr;
  };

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
      sdCard: true,
      localFs: true,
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

    async listSdFiles(path) {
      assertTauri();
      const cmd = path ? `$SD/List=${path}` : "$SD/List";
      const lines = await sendCollectRetry(cmd);
      return parseSdList(lines);
    },

    async runSdFile(filePath) {
      assertTauri();
      await sendCollectRetry(`$SD/Run=${filePath}`);
    },

    async deleteSdFile(filePath) {
      assertTauri();
      await sendCollectRetry(`$SD/Delete=${filePath}`);
    },

    async listLocalFiles() {
      assertTauri();
      const lines = await sendCollectRetry("$LocalFS/List");
      return parseSdList(lines);
    },

    async showLocalFile(name) {
      assertTauri();
      const lines = await sendCollectRetry(`$LocalFS/Show=${name}`);
      return lines.filter((l) => l !== "ok").join("\n");
    },

    async deleteLocalFile(name) {
      assertTauri();
      await sendCollectRetry(`$LocalFS/Delete=${name}`);
    },

    async renameLocalFile(oldName, newName) {
      assertTauri();
      await sendCollectRetry(`$LocalFS/Rename=${oldName}>${newName}`);
    },

    async getConfigFilename() {
      assertTauri();
      const lines = await sendCollectRetry("$Config/Filename");
      for (const line of lines) {
        if (line === "ok" || line.startsWith("[MSG:")) continue;
        const eq = line.indexOf("=");
        if (eq >= 0) return line.slice(eq + 1).trim();
        return line.trim();
      }
      return "config.yaml";
    },

    async setConfigFilename(name) {
      assertTauri();
      await sendCollectRetry(`$Config/Filename=${name}`);
    },

    async reboot() {
      assertTauri();
      try {
        await grblSend(handle, "$Bye", false);
      } catch {
        // Connection drops during reboot — expected.
      }
    },

    async uploadLocalFile(name, content, onProgress) {
      assertTauri();
      const encoder = new TextEncoder();
      const data = encoder.encode(content);
      await grblUploadLocalfs(handle, name, data, onProgress);
    },

    async uploadSdFile(name, content, onProgress) {
      assertTauri();
      const encoder = new TextEncoder();
      const data = encoder.encode(content);
      await grblUploadLocalfs(handle, `/sd/${name}`, data, onProgress);
    },
  };
}
