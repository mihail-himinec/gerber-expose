import type { BoardScene } from "./boardScene";
import type { BoardDrawOptions } from "./boardRenderer";

export type ViewerBoardInitMessage = {
  type: "init";
  canvas: OffscreenCanvas;
};

export type ViewerBoardSceneMessage = {
  type: "scene";
  scene: BoardScene | null;
};

export type ViewerBoardPaintMessage = {
  type: "paint";
  requestId: number;
  opts: BoardDrawOptions;
  dpr: number;
};

export type ViewerBoardRequestMessage =
  | ViewerBoardInitMessage
  | ViewerBoardSceneMessage
  | ViewerBoardPaintMessage;

export type ViewerBoardResponseMessage =
  | { type: "painted"; requestId: number }
  | { type: "error"; requestId: number; message: string };
