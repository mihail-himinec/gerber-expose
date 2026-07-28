export type FillEngine = "legacy" | "v2";

export const FILL_ENGINES: FillEngine[] = ["legacy", "v2"];

export const DEFAULT_FILL_ENGINE: FillEngine = "v2";

export const FILL_ENGINE_I18N_KEY: Record<FillEngine, string> = {
  legacy: "fillEngine.legacy",
  v2: "fillEngine.v2",
};

export function isFillEngine(value: string): value is FillEngine {
  return FILL_ENGINES.includes(value as FillEngine);
}
