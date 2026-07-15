import { isTauri } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";

/**
 * Show a confirmation dialog and resolve to the user's choice.
 *
 * In the Tauri webview the synchronous `window.confirm()` is a no-op (WKWebView
 * does not surface it), so we use the native dialog plugin there and fall back
 * to `window.confirm` for browser builds.
 */
export async function confirmDialog(
  message: string,
  options?: { title?: string; kind?: "info" | "warning" | "error" },
): Promise<boolean> {
  if (isTauri()) {
    return ask(message, {
      title: options?.title,
      kind: options?.kind ?? "warning",
    });
  }
  return window.confirm(message);
}
