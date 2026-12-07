type ClipperModule = typeof import("../../../clipper-wasm/pkg/clipper_wasm.js");

let ready: Promise<void> | null = null;
let kernel: ClipperModule | null = null;

const DEFAULT_WASM_URL = new URL(
  "../../../clipper-wasm/pkg/clipper_wasm_bg.wasm",
  import.meta.url,
);

export type ClipperInitSource = BufferSource | RequestInfo | URL;

/** Load the Rust Clipper2 kernel. Call once before any board/CAM geometry. */
export function initClipper(source?: ClipperInitSource): Promise<void> {
  if (!ready) {
    ready = import("../../../clipper-wasm/pkg/clipper_wasm.js").then(async (mod) => {
      const moduleOrPath = source ?? DEFAULT_WASM_URL;
      await mod.default({ module_or_path: moduleOrPath });
      kernel = mod;
    });
  }
  return ready;
}

/** The loaded kernel, or null before `initClipper` resolves. */
export function clipperKernel(): ClipperModule | null {
  return kernel;
}
