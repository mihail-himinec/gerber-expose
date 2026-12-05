import wasmUrl from "../../../clipper-wasm/pkg/clipper_wasm_bg.wasm?url";

type ClipperModule = typeof import("../../../clipper-wasm/pkg/clipper_wasm.js");

let ready: Promise<void> | null = null;
let kernel: ClipperModule | null = null;

/** Load the Rust Clipper2 kernel. Call once before any board/CAM geometry. */
export function initClipper(): Promise<void> {
  if (!ready) {
    ready = import("../../../clipper-wasm/pkg/clipper_wasm.js").then(async (mod) => {
      await mod.default(wasmUrl);
      kernel = mod;
    });
  }
  return ready;
}

/** The loaded kernel, or null before `initClipper` resolves. */
export function clipperKernel(): ClipperModule | null {
  return kernel;
}
