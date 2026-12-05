import type { ExposurePlan } from "./exposure";
import type {
  PlanCamPayload,
  PlanCamRequestMessage,
  PlanCamResponseMessage,
} from "./planCamTypes";

type Pending = {
  resolve: (plan: ExposurePlan) => void;
  reject: (error: Error) => void;
};

let worker: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, Pending>();
/** Stale request ids — responses are dropped (wasm work may still finish). */
const cancelled = new Set<number>();

function ensureWorker(): Worker {
  if (worker) {
    return worker;
  }
  worker = new Worker(new URL("./cam.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<PlanCamResponseMessage>) => {
    const message = event.data;
    if (!message || (message.type !== "result" && message.type !== "error")) {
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
    if (message.type === "result") {
      entry.resolve(message.plan);
    } else {
      entry.reject(new Error(message.message));
    }
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || "CAM worker failed");
    for (const [id, entry] of pending) {
      entry.reject(error);
      pending.delete(id);
    }
  };
  return worker;
}

/** Allocate a request id for pairing with {@link cancelPlanCamJob}. */
export function nextPlanCamRequestId(): number {
  const id = nextRequestId;
  nextRequestId += 1;
  return id;
}

/** Ignore a late worker response (e.g. layer/settings changed mid-plan). */
export function cancelPlanCamJob(requestId: number): void {
  cancelled.add(requestId);
  const entry = pending.get(requestId);
  if (entry) {
    pending.delete(requestId);
    entry.reject(new Error("CAM plan cancelled"));
  }
}

/**
 * Run exposure / drill / outline planning off the UI thread.
 * Cancel with {@link cancelPlanCamJob} using the same `requestId`.
 */
export function planCamJob(payload: PlanCamPayload, requestId: number): Promise<ExposurePlan> {
  return new Promise<ExposurePlan>((resolve, reject) => {
    if (cancelled.has(requestId)) {
      cancelled.delete(requestId);
      reject(new Error("CAM plan cancelled"));
      return;
    }
    pending.set(requestId, { resolve, reject });
    const message: PlanCamRequestMessage = { type: "plan", requestId, payload };
    ensureWorker().postMessage(message);
  });
}
