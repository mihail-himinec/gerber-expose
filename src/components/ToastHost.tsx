import { useAppStore } from "../app/store";
import type { ToastTone } from "../app/store/uiSlice";

const TONE_CLASS: Record<ToastTone, string> = {
  info: "",
  success: "app-toast--success",
  warning: "app-toast--warning",
  error: "app-toast--error",
};

/** Fixed stack for store-driven toasts (errors, saves, machine notices). */
export function ToastHost() {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div className="app-toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`app-toast ${TONE_CLASS[toast.tone]}`.trim()}
          role={toast.tone === "error" || toast.tone === "warning" ? "alert" : "status"}
        >
          <span className="app-toast__message">{toast.message}</span>
          <button
            type="button"
            className="app-toast__dismiss"
            aria-label="Dismiss"
            onClick={() => dismissToast(toast.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
