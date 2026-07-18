import type { MachineDriver } from "../driver";
import { MachineDriverError } from "../types";

/**
 * Klipper / Moonraker driver stub.
 *
 * Planned implementation:
 * - connect: HTTP/WebSocket to `{hostUrl}/server/info`
 * Not exposed in the profile UI yet — kept as a stub for a future release.
 *
 * - status: `printer.objects.query` (toolhead, print_stats, extruder temps)
 * - jog: `printer.gcode.script` with G91/G0
 * - home: `G28`; setWorkZero: `G92 X0 Y0`; emergencyStop: `M112`
 * - stream: upload to `server/files/gcodes` + `printer.print.start`
 * - line events: WebSocket `notify_gcode_response`
 *
 * Network-only — `networkPort` is unused (port comes from the Moonraker URL).
 */
/** Stub — flip capabilities to true as Moonraker methods are implemented. */
export const moonrakerDriver: MachineDriver = {
  firmware: "moonraker",
  capabilities: {
    listSerialPorts: false,
    jog: false,
    jogCancel: false,
    streamGcode: false,
    abortStream: false,
    pauseResume: false,
    softReset: false,
    unlock: false,
    homing: false,
    workZero: false,
    emergencyStop: false,
    firmwareSettings: false,
    lineEvents: false,
    sdCard: false,
    localFs: false,
  },

  async connect() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async disconnect() {
    // no-op until session management exists
  },

  async isConnected() {
    return false;
  },

  async verifyConnection() {
    return null;
  },

  async queryStatus() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async sendLine() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async streamGcode() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async jog() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async jogCancel() {
    // no-op until jog streaming exists
  },

  async abortStream() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async home() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async setWorkZero() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async goToZero() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async emergencyStop() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async subscribeLines() {
    return () => {};
  },
};
