import { fetchSampleFiles } from "./loadSamples";
import { loadGerberFiles } from "./loadGerber";
import { inferInitialViewMode } from "./exposureLayer";
import { renderProjectThumbnail } from "../viewer/thumbnail";

const cache = new Map<string, string | null>();
const inflight = new Map<string, Promise<string | null>>();

/** Sync read of an already-resolved thumbnail (`undefined` = not loaded yet). */
export function getCachedSampleThumbnail(sampleId: string): string | null | undefined {
  if (!cache.has(sampleId)) {
    return undefined;
  }
  return cache.get(sampleId) ?? null;
}

/** Prefill from recent-projects gallery when the sample was opened before. */
export function seedSampleThumbnail(sampleId: string, dataUrl: string): void {
  if (!dataUrl || cache.has(sampleId)) {
    return;
  }
  cache.set(sampleId, dataUrl);
}

/**
 * Load + plot a sample offscreen and render a small board PNG.
 * Results are memoized for the session.
 */
export async function loadSampleThumbnail(sampleId: string): Promise<string | null> {
  const cached = getCachedSampleThumbnail(sampleId);
  if (cached !== undefined) {
    return cached;
  }

  const pending = inflight.get(sampleId);
  if (pending) {
    return pending;
  }

  const task = (async () => {
    try {
      const files = await fetchSampleFiles(sampleId);
      const project = await loadGerberFiles(files);
      const layers = project.readResult.layers;
      const visible = new Set(layers.map((layer) => layer.id));
      const viewMode = inferInitialViewMode(layers);
      const thumb = renderProjectThumbnail(project, viewMode, visible, 96);
      cache.set(sampleId, thumb);
      return thumb;
    } catch {
      cache.set(sampleId, null);
      return null;
    } finally {
      inflight.delete(sampleId);
    }
  })();

  inflight.set(sampleId, task);
  return task;
}
