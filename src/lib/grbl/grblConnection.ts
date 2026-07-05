import { createMachineDriver } from "../machine/driverFactory";
import { syncMachineConnection } from "../machine/syncConnection";

/** @deprecated Use `syncMachineConnection(createMachineDriver(profile))` */
export async function syncGrblConnection() {
  const snapshot = await syncMachineConnection(
    createMachineDriver({ firmware: "grbl", port: "", hostUrl: "", networkPort: 23 }),
  );
  return {
    connected: snapshot.connected,
    status: snapshot.status
      ? {
          state: snapshot.status.state,
          mpos: snapshot.status.position.mpos,
          wpos: snapshot.status.position.wpos,
        }
      : null,
  };
}

export type { MachineConnectionSnapshot } from "../machine/syncConnection";
