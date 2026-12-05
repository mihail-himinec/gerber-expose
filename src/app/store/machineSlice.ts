import { createRef, type MutableRefObject } from "react";

import type { GcodeSimMinimapHandle } from "../../components/GcodeSimMinimap";
import type { MachineConsoleHandle } from "../../components/MachineConsole";
import type { MachineJobBinding, MachineSdBinding } from "../../components/MachineFilesPanel";
import type { MachineTerminalBinding } from "../../components/MachineTerminalDock";
import type { GcodeSimMap } from "../../lib/cam/gcodeSimMap";
import type { StoredGcodeFileMeta } from "../../lib/gcode/storage";
import type { MachineStatusSnapshot } from "../../lib/grbl/machineStatus";
import type { MachineProfilesData, OperationKind } from "../../lib/machine";
import { OPERATION_KINDS } from "../../lib/machine/profile";
import {
  getAssignedProfile,
  loadMachineProfiles,
  saveMachineProfiles,
  setAssignment,
} from "../../lib/machine/profileStore";
import { EMPTY_CHAINS, machineStatusForProfile } from "../appHelpers";
import type { AppSliceCreator, AppState } from "./types";

// Imperative handles shared by the machine bridge, CAM sim controls and BoardViewer.
// They are written at stream/animation rate, so they live outside React state.
export const machineConsoleRef = createRef<MachineConsoleHandle>();
export const gcodeMinimapRef = createRef<GcodeSimMinimapHandle>();
export const gcodeSimMapRef: MutableRefObject<GcodeSimMap | null> = { current: null };
export const liveExecutionProgressRef: MutableRefObject<number> = { current: 0 };
export const liveExecutionStreamingRef: MutableRefObject<boolean> = { current: false };
export const liveExecutionSentRef: MutableRefObject<number> = { current: 0 };
export const liveExecutionTickRef: MutableRefObject<(() => void) | null> = { current: null };

export type PendingSdUpload = { name: string; gcode: string; andRun: boolean };

export type MachineSlice = {
  profilesData: MachineProfilesData;
  machineStatuses: Record<OperationKind, MachineStatusSnapshot>;
  terminalBinding: MachineTerminalBinding | null;
  jobBinding: MachineJobBinding | null;
  sdBinding: MachineSdBinding | null;
  pendingSdUpload: PendingSdUpload | null;
  sdUploadStatus: string | null;
  sdUploadProgress: number | null;
  gcodeFiles: StoredGcodeFileMeta[];
  selectedGcodeId: string | null;
  liveStreamUi: boolean;

  /** Update profiles in the store and persist them. */
  persistProfiles: (next: MachineProfilesData) => void;
  assignProfile: (op: OperationKind, profileId: string) => void;
  /** Store a status snapshot, skipping no-op updates so subscribers don't re-render. */
  updateMachineStatus: (op: OperationKind, snapshot: MachineStatusSnapshot) => void;
  setMachineStreamProgress: (op: OperationKind, sent: number, total: number) => void;
  setTerminalBinding: (binding: MachineTerminalBinding | null) => void;
  setJobBinding: (binding: MachineJobBinding | null) => void;
  setSdBinding: (binding: MachineSdBinding | null) => void;
  setPendingSdUpload: (upload: PendingSdUpload | null) => void;
  setSdUploadStatus: (status: string | null) => void;
  setSdUploadProgress: (progress: number | null) => void;
  setGcodeFiles: (files: StoredGcodeFileMeta[]) => void;
  setSelectedGcodeId: (id: string | null) => void;
  setLiveStreamUi: (streaming: boolean) => void;
};

export const createMachineSlice: AppSliceCreator<MachineSlice> = (set, get) => {
  const profilesData = loadMachineProfiles();

  return {
    profilesData,
    machineStatuses: {
      exposure: machineStatusForProfile(getAssignedProfile(profilesData, "exposure")),
      mill: machineStatusForProfile(getAssignedProfile(profilesData, "mill")),
    },
    terminalBinding: null,
    jobBinding: null,
    sdBinding: null,
    pendingSdUpload: null,
    sdUploadStatus: null,
    sdUploadProgress: null,
    gcodeFiles: [],
    selectedGcodeId: null,
    liveStreamUi: false,

    persistProfiles: (next) => {
      set({ profilesData: next });
      saveMachineProfiles(next);
    },

    assignProfile: (op, profileId) => {
      get().persistProfiles(setAssignment(get().profilesData, op, profileId));
    },

    updateMachineStatus: (op, snapshot) => {
      const cur = get().machineStatuses[op];
      const sameWpos =
        cur?.wpos === snapshot.wpos ||
        (cur?.wpos != null &&
          snapshot.wpos != null &&
          cur.wpos[0] === snapshot.wpos[0] &&
          cur.wpos[1] === snapshot.wpos[1] &&
          cur.wpos[2] === snapshot.wpos[2]);
      if (
        cur &&
        cur.connected === snapshot.connected &&
        cur.port === snapshot.port &&
        cur.streaming === snapshot.streaming &&
        cur.paused === snapshot.paused &&
        cur.progressSent === snapshot.progressSent &&
        cur.progressTotal === snapshot.progressTotal &&
        cur.grblState === snapshot.grblState &&
        sameWpos
      ) {
        return;
      }
      set((state) => ({ machineStatuses: { ...state.machineStatuses, [op]: snapshot } }));
    },

    setMachineStreamProgress: (op, sent, total) => {
      const cur = get().machineStatuses[op];
      if (cur.streaming === true && cur.progressSent === sent && cur.progressTotal === total) {
        return;
      }
      set((state) => ({
        machineStatuses: {
          ...state.machineStatuses,
          [op]: { ...cur, streaming: true, progressSent: sent, progressTotal: total },
        },
      }));
    },

    setTerminalBinding: (terminalBinding) => set({ terminalBinding }),
    setJobBinding: (jobBinding) => set({ jobBinding }),
    setSdBinding: (sdBinding) => set({ sdBinding }),
    setPendingSdUpload: (pendingSdUpload) => set({ pendingSdUpload }),
    setSdUploadStatus: (sdUploadStatus) => set({ sdUploadStatus }),
    setSdUploadProgress: (sdUploadProgress) => set({ sdUploadProgress }),
    setGcodeFiles: (gcodeFiles) => set({ gcodeFiles }),
    setSelectedGcodeId: (selectedGcodeId) => set({ selectedGcodeId }),
    setLiveStreamUi: (liveStreamUi) => {
      if (get().liveStreamUi !== liveStreamUi) {
        set({ liveStreamUi });
      }
    },
  };
};

export const selectMachineStatus = (state: AppState): MachineStatusSnapshot =>
  state.machineStatuses[state.activeOp];

export const selectMachineBusy = (state: AppState): boolean =>
  OPERATION_KINDS.some((op) => state.machineStatuses[op].streaming);

/** A machine job is streaming (or still has unsent lines) for the active op's toolpath. */
export const selectLiveRunActive = (state: AppState): boolean => {
  const displayChains = state.previews[state.activeOp]?.displayChains ?? EMPTY_CHAINS;
  const status = state.machineStatuses[state.activeOp];
  return (
    displayChains.length > 0 &&
    (state.liveStreamUi ||
      status.streaming ||
      (status.progressTotal > 0 && status.progressSent < status.progressTotal))
  );
};
