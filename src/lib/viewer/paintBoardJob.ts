import type { BoardScene } from "./boardScene";
import {
  drawBoard,
  resolveBoardPaintDpr,
  type BoardDrawOptions,
} from "./boardRenderer";
import type {
  ViewerBoardPaintMessage,
  ViewerBoardRequestMessage,
  ViewerBoardResponseMessage,
} from "./viewerBoardTypes";

type Pending = {
  resolve: () => void;
  reject: (error: Error) => void;
};

let worker: Worker | null = null;
let surfaceReady = false;
let nextRequestId = 1;
const pending = new Map<number, Pending>();
const cancelled = new Set<number>();
/** Canvases that already transferred control — never call getContext on them. */
const transferred = new WeakSet<HTMLCanvasElement>();

function ensureWorker(): Worker {
  if (worker) {
    return worker;
  }
  worker = new Worker(new URL("./viewerBoard.worker.ts", import.meta.url), {
    type: "module",
  });
  worker.onmessage = (event: MessageEvent<ViewerBoardResponseMessage>) => {
    const message = event.data;
    if (!message || (message.type !== "painted" && message.type !== "error")) {
      return;
    }
    const { requestId } = message;
    if (cancelled.has(requestId)) {
      cancelled.delete(requestId);
      pending.delete(requestId);
      return;
    }
    const entry = pending.get(requestId);
    if (!entry) {
      return;
    }
    pending.delete(requestId);
    if (message.type === "painted") {
      entry.resolve();
    } else {
      entry.reject(new Error(message.message));
    }
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || "Board viewer worker failed");
    for (const [, entry] of pending) {
      entry.reject(error);
    }
    pending.clear();
  };
  return worker;
}

function post(message: ViewerBoardRequestMessage, transfer?: Transferable[]): void {
  const target = ensureWorker();
  if (transfer && transfer.length > 0) {
    target.postMessage(message, transfer);
  } else {
    target.postMessage(message);
  }
}

function canUseOffscreen(canvas: HTMLCanvasElement): boolean {
  return (
    typeof OffscreenCanvas !== "undefined" &&
    typeof canvas.transferControlToOffscreen === "function" &&
    typeof Worker !== "undefined"
  );
}

function clearMainCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

/**
 * Paint the board layer off the UI thread when OffscreenCanvas is available.
 * Falls back to main-thread {@link drawBoard} otherwise.
 */
export function paintBoardLayer(
  canvas: HTMLCanvasElement,
  scene: BoardScene | null,
  opts: BoardDrawOptions,
): Promise<void> {
  const useWorker = transferred.has(canvas) || canUseOffscreen(canvas);

  if (!useWorker) {
    if (scene) {
      drawBoard(canvas, scene, opts);
    } else {
      clearMainCanvas(canvas);
    }
    return Promise.resolve();
  }

  try {
    if (!transferred.has(canvas)) {
      const offscreen = canvas.transferControlToOffscreen();
      transferred.add(canvas);
      post({ type: "init", canvas: offscreen }, [offscreen]);
      surfaceReady = true;
    }
  } catch {
    if (!surfaceReady) {
      if (scene) {
        drawBoard(canvas, scene, opts);
      } else {
        clearMainCanvas(canvas);
      }
      return Promise.resolve();
    }
  }

  canvas.style.width = `${opts.cssWidth}px`;
  canvas.style.height = `${opts.cssHeight}px`;
  post({ type: "scene", scene });

  const requestId = nextRequestId;
  nextRequestId += 1;
  const dpr = resolveBoardPaintDpr(opts, window.devicePixelRatio || 1);
  const message: ViewerBoardPaintMessage = { type: "paint", requestId, opts, dpr };

  return new Promise<void>((resolve, reject) => {
    if (cancelled.has(requestId)) {
      cancelled.delete(requestId);
      resolve();
      return;
    }
    pending.set(requestId, { resolve, reject });
    post(message);
  });
}

/** Drop a stale paint response (rapid resize / scene churn). */
export function cancelPaintBoardJob(requestId: number): void {
  cancelled.add(requestId);
  pending.delete(requestId);
}
