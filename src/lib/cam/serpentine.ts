export interface EngraveChain {
  points: [number, number][];
  /**
   * Source element type — used to style CAM preview.
   * - `trace`/`pad`/`pour`: exposure geometry.
   * - `bore`: a drilled hole (rendered as a filled disc).
   * - `path`: a milling toolpath — the tool-center trajectory (stroked with the
   *   tool diameter so the swept circle is visible).
   */
  kind?: "trace" | "pad" | "pour" | "bore" | "path";
}

export function countEngraveLines(chains: EngraveChain[]): number {
  return chains.reduce((sum, chain) => sum + Math.max(0, chain.points.length - 1), 0);
}
