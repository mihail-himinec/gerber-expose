/// <reference lib="webworker" />

import { initClipper } from "./clipperKernel";
import { planExposureFromLayer } from "./exposure";
import { planDrillFromLayer } from "./drillPlan";
import { planOutlineFromLayer } from "./outlinePlan";
import type { PlanCamPayload, PlanCamRequestMessage, PlanCamResponseMessage } from "./planCamTypes";

const ready = initClipper();

function runPlan(payload: PlanCamPayload) {
  const { kind, layerId, plotResult, layers, sourceUnits, settings, viewBox, readResult, mirrorX } =
    payload;

  if (kind === "outline") {
    return planOutlineFromLayer(plotResult, layerId, layers, sourceUnits, settings);
  }
  if (kind === "drill") {
    return planDrillFromLayer(plotResult, layerId, layers, sourceUnits, settings);
  }
  return planExposureFromLayer(
    plotResult,
    layerId,
    viewBox,
    sourceUnits,
    settings,
    layers,
    readResult,
    mirrorX ?? false,
  );
}

self.onmessage = (event: MessageEvent<PlanCamRequestMessage>) => {
  const message = event.data;
  if (!message || message.type !== "plan") {
    return;
  }

  const { requestId, payload } = message;
  void ready
    .then(() => runPlan(payload))
    .then((plan) => {
      const response: PlanCamResponseMessage = { type: "result", requestId, plan };
      self.postMessage(response);
    })
    .catch((err: unknown) => {
      const response: PlanCamResponseMessage = {
        type: "error",
        requestId,
        message: err instanceof Error ? err.message : String(err),
      };
      self.postMessage(response);
    });
};
