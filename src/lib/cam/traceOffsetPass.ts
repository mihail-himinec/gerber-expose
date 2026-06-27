import type { Point } from "./extractGeometry";
import type { EngraveChain } from "./serpentine";
import { buildCenterlineOffsetPass } from "./traceCenterlineOffset";
import { buildAnalyticLegOffsetChains } from "./traceOffsetLegs";
import { buildClipperSeamOffsetChains } from "./traceOffsetClipper";
import {
  DEFAULT_TRACE_OFFSET_STRATEGY,
  type TraceOffsetStrategy,
} from "./traceOffsetStrategy";

export interface TraceOffsetPassContext {
  centerline: Point[];
  width: number;
  offset: number;
  arcStep: number;
  spotRadius: number;
  closed: boolean;
  skipVertex?: (vertex: Point) => boolean;
}

export function buildTraceOffsetPassChains(
  strategy: TraceOffsetStrategy | undefined,
  ctx: TraceOffsetPassContext,
): EngraveChain[] {
  const mode = strategy ?? DEFAULT_TRACE_OFFSET_STRATEGY;

  switch (mode) {
    case "clipper-seam":
      return buildClipperSeamOffsetChains(ctx);
    case "analytic-legs":
      if (ctx.closed) {
        const pass = buildCenterlineOffsetPass(ctx.centerline, ctx.offset, ctx.arcStep, true);
        return pass.length >= 2
          ? [{ points: pass.map(([x, y]) => [x, y] as [number, number]) }]
          : [];
      }
      return buildAnalyticLegOffsetChains(ctx);
    case "analytic-walk":
    default: {
      const pass = buildCenterlineOffsetPass(
        ctx.centerline,
        ctx.offset,
        ctx.arcStep,
        ctx.closed,
      );
      return pass.length >= 2
        ? [{ points: pass.map(([x, y]) => [x, y] as [number, number]) }]
        : [];
    }
  }
}
