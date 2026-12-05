import type { OperationKind } from "../../lib/machine";
import {
  resolveUpdater,
  type AppSliceCreator,
  type AppState,
  type OperationInitialStates,
  type OperationPreviewSnapshot,
  type OperationPreviews,
  type Updater,
} from "./types";

export const emptyPreviews = (): OperationPreviews => ({ exposure: null, mill: null });
export const emptyInitialOps = (): OperationInitialStates => ({
  exposure: undefined,
  mill: undefined,
});

export type OperationSlice = {
  activeOp: OperationKind;
  previews: OperationPreviews;
  /** Restored per-op state handed to freshly mounted `OperationWorkspace`s. */
  initialOps: OperationInitialStates;
  /** Bumped to remount operation workspaces after a project load / reset. */
  workspaceEpoch: number;
  setActiveOp: (op: OperationKind) => void;
  setPreview: (snapshot: OperationPreviewSnapshot) => void;
  setPreviews: (previews: Updater<OperationPreviews>) => void;
  setInitialOps: (initialOps: OperationInitialStates) => void;
};

export const createOperationSlice: AppSliceCreator<OperationSlice> = (set) => ({
  activeOp: "exposure",
  previews: emptyPreviews(),
  initialOps: emptyInitialOps(),
  workspaceEpoch: 0,
  setActiveOp: (activeOp) => set({ activeOp }),
  setPreview: (snapshot) =>
    set((state) => ({ previews: { ...state.previews, [snapshot.op]: snapshot } })),
  setPreviews: (next) => set((state) => ({ previews: resolveUpdater(next, state.previews) })),
  setInitialOps: (initialOps) => set({ initialOps }),
});

export const selectActivePreview = (state: AppState): OperationPreviewSnapshot | null =>
  state.previews[state.activeOp];
