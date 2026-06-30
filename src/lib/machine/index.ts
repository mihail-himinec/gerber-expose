export type { MachineDriver, MachineDriverCapabilities } from "./driver";
export { checkJobBounds, type JobBoundsRect, type JobBoundsWarning } from "./bounds";
export { createMachineDriver, getMachineDriver } from "./driverFactory";
export type { MachineProfile, MachineProfilesData } from "./profile";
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
  loadMachineProfiles,
  removeProfile,
  saveMachineProfiles,
  setActiveProfile,
  upsertProfile,
} from "./profileStore";
export type { MachineConnectionSnapshot } from "./syncConnection";
export { syncMachineConnection } from "./syncConnection";
export {
  MachineDriverError,
  type MachineConnectOptions,
  type MachineFirmware,
  type MachineConnectionKind,
  type MachineJogDelta,
  type MachinePosition,
  type MachineStatus,
  type MachineStreamProgress,
} from "./types";
