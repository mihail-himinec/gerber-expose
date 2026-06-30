import type { MachineDriver } from "../driver";
import { MachineDriverError } from "../types";

/**
 * Klipper / Moonraker driver stub.
 *
 * Planned implementation:
 * - connect: HTTP/WebSocket to `{hostUrl}/server/info`
 * - status: `printer.objects.query` (toolhead, print_stats, extruder temps)
 * - jog: `printer.gcode.script` with G91/G0
 * - stream: upload to `server/files/gcodes` + `printer.print.start`
 * - line events: WebSocket `notify_gcode_response`
 */
export const moonrakerDriver: MachineDriver = {
  firmware: "moonraker",
  capabilities: {
    listSerialPorts: false,
    jog: true,
    jogCancel: true,
    streamGcode: true,
    abortStream: true,
    softReset: false,
    unlock: false,
    firmwareSettings: false,
    lineEvents: true,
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
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async abortStream() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },

  async subscribeLines() {
    throw new MachineDriverError("Moonraker driver is not implemented yet", "not_implemented");
  },
};
