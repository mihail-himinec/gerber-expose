/**
 * Machine package surface — profiles, drivers, streaming, live status.
 *
 * Consumes CAM `GcodeJob` / work bounds; does not import Gerber plot trees.
 */

export type { MachineDriver, MachineDriverCapabilities } from "./driver";
export { checkJobBounds, type JobBoundsRect, type JobBoundsWarning } from "./bounds";
export { createMachineDriver, getMachineDriver } from "./driverFactory";
export type { MachineProfile, MachineProfilesData, OperationKind } from "./profile";
export { OPERATION_KINDS } from "./profile";
export {
  createMachineProfile,
  DEFAULT_BAUD,
  DEFAULT_GRBL_NETWORK_PORT,
  formatWorkArea,
  profileConnectOptions,
} from "./profile";
export {
  addProfile,
  duplicateProfile,
  getActiveProfile,
  getAssignedProfile,
  loadMachineProfiles,
  removeProfile,
  saveMachineProfiles,
  setActiveProfile,
  setAssignment,
  upsertProfile,
} from "./profileStore";
export { getDriver, resetDriverRegistry } from "./driverRegistry";
export { useMachineConnection, type MachineConnection } from "./useMachineConnection";
export type { MachineConnectionSnapshot } from "./syncConnection";
export { syncMachineConnection } from "./syncConnection";
export {
  MachineDriverError,
  isNotImplementedError,
  type MachineConnectOptions,
  type MachineFirmware,
  type MachineTool,
  type MachineConnectionKind,
  type MachineJogDelta,
  type MachinePosition,
  type MachineStatus,
  type MachineStreamProgress,
  type MachineStreamState,
} from "./types";
