/** How wide-trace parallel passes are generated from the centerline. */
export type TraceOffsetStrategy = "clipper-seam" | "analytic-walk" | "analytic-legs";

export const DEFAULT_TRACE_OFFSET_STRATEGY: TraceOffsetStrategy = "analytic-walk";

export const TRACE_OFFSET_STRATEGIES: TraceOffsetStrategy[] = [
  "clipper-seam",
  "analytic-walk",
  "analytic-legs",
];

export const TRACE_OFFSET_STRATEGY_I18N_KEY: Record<TraceOffsetStrategy, string> = {
  "clipper-seam": "traceOffset.chamferBridge",
  "analytic-walk": "traceOffset.analyticWalk",
  "analytic-legs": "traceOffset.analyticLegs",
};

export function isTraceOffsetStrategy(value: string): value is TraceOffsetStrategy {
  return TRACE_OFFSET_STRATEGIES.includes(value as TraceOffsetStrategy);
}
