import type { MachineDriver } from "./driver";
import type { MachineStatus } from "./types";

export interface MachineConnectionSnapshot {
  connected: boolean;
  status: MachineStatus | null;
}

export async function syncMachineConnection(
  driver: MachineDriver,
): Promise<MachineConnectionSnapshot> {
  try {
    const status = await driver.verifyConnection();
    if (!status) {
      return { connected: false, status: null };
    }
    return { connected: true, status };
  } catch {
    try {
      await driver.disconnect();
    } catch {
      // ignore
    }
    return { connected: false, status: null };
  }
}
