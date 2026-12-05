/// <reference lib="webworker" />

import { drawBoardOnSurface } from "./boardRenderer";
import type { BoardScene } from "./boardScene";
import type {
  ViewerBoardRequestMessage,
  ViewerBoardResponseMessage,
} from "./viewerBoardTypes";

let surface: OffscreenCanvas | null = null;
let scene: BoardScene | null = null;

self.onmessage = (event: MessageEvent<ViewerBoardRequestMessage>) => {
  const message = event.data;
  if (!message || typeof message !== "object") {
    return;
  }

  if (message.type === "init") {
    surface = message.canvas;
    return;
  }

  if (message.type === "scene") {
    scene = message.scene;
    return;
  }

  if (message.type !== "paint") {
    return;
  }

  const { requestId, opts, dpr } = message;
  try {
    if (!surface) {
      throw new Error("Board OffscreenCanvas not initialized");
    }
    if (scene) {
      drawBoardOnSurface(surface, scene, opts, dpr);
    } else {
      const ctx = surface.getContext("2d");
      const { w, h } = {
        w: Math.max(1, Math.round(opts.cssWidth * dpr)),
        h: Math.max(1, Math.round(opts.cssHeight * dpr)),
      };
      if (surface.width !== w || surface.height !== h) {
        surface.width = w;
        surface.height = h;
      }
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, surface.width, surface.height);
      }
    }
    const response: ViewerBoardResponseMessage = { type: "painted", requestId };
    self.postMessage(response);
  } catch (err: unknown) {
    const response: ViewerBoardResponseMessage = {
      type: "error",
      requestId,
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(response);
  }
};
