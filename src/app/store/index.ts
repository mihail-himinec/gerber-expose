import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { createLayerSlice } from "./layerSlice";
import { createMachineSlice } from "./machineSlice";
import { createOperationSlice } from "./operationSlice";
import { createProjectSlice } from "./projectSlice";
import type { AppState } from "./types";
import { createUiSlice } from "./uiSlice";

export function createAppStore() {
  return createStore<AppState>()((set, get) => ({
    ...createProjectSlice(set, get),
    ...createLayerSlice(set, get),
    ...createOperationSlice(set, get),
    ...createMachineSlice(set, get),
    ...createUiSlice(set, get),
  }));
}

export type AppStore = ReturnType<typeof createAppStore>;

export const appStore: AppStore = createAppStore();

export function useAppStore<T>(selector: (state: AppState) => T): T {
  return useStore(appStore, selector);
}

export * from "./types";
export {
  gcodeMinimapRef,
  gcodeSimMapRef,
  liveExecutionProgressRef,
  liveExecutionSentRef,
  liveExecutionStreamingRef,
  liveExecutionTickRef,
  machineConsoleRef,
  selectLiveRunActive,
  selectMachineBusy,
  selectMachineStatus,
  type PendingSdUpload,
} from "./machineSlice";
export { selectActivePreview } from "./operationSlice";
