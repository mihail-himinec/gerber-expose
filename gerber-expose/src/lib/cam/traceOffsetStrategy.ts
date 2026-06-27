/** How wide-trace parallel passes are generated from the centerline. */
export type TraceOffsetStrategy = "clipper-seam" | "analytic-walk" | "analytic-legs";

export const DEFAULT_TRACE_OFFSET_STRATEGY: TraceOffsetStrategy = "analytic-walk";

export interface TraceOffsetStrategyOption {
  value: TraceOffsetStrategy;
  label: string;
}

export const TRACE_OFFSET_STRATEGY_OPTIONS: TraceOffsetStrategyOption[] = [
  { value: "clipper-seam", label: "Clipper + шов на фаске" },
  { value: "analytic-walk", label: "Аналитический обход" },
  { value: "analytic-legs", label: "Аналитические участки" },
];

export function isTraceOffsetStrategy(value: string): value is TraceOffsetStrategy {
  return TRACE_OFFSET_STRATEGY_OPTIONS.some((option) => option.value === value);
}
