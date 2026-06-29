export interface SampleProject {
  id: string;
  /** Display name — matches the folder name under samples/. */
  title: string;
}

const SAMPLE_GLOB = import.meta.glob("/samples/*/*", {
  query: "?raw",
  import: "default",
  eager: true,
});

const SAMPLE_GERBER_EXT =
  /\.(gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gdl|drl|pho|gbr)$/i;

function discoverSampleProjects(): SampleProject[] {
  const byId = new Map<string, SampleProject>();

  for (const path of Object.keys(SAMPLE_GLOB)) {
    const parts = path.split("/");
    const id = parts[2];
    const name = parts[parts.length - 1];
    if (!id || !name || name.startsWith(".")) {
      continue;
    }
    if (!SAMPLE_GERBER_EXT.test(name)) {
      continue;
    }
    if (!byId.has(id)) {
      byId.set(id, { id, title: id });
    }
  }

  return [...byId.values()].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
  );
}

const DISCOVERED_SAMPLES = discoverSampleProjects();

export const DEFAULT_SAMPLE_ID = DISCOVERED_SAMPLES[0]?.id ?? "easyeda-demo";

const sampleIdsWithFiles = new Set(DISCOVERED_SAMPLES.map((sample) => sample.id));

export function listSampleProjects(): SampleProject[] {
  return DISCOVERED_SAMPLES;
}

export function resolveSampleId(source: { kind: "sample"; id?: string }): string {
  if (source.id && sampleIdsWithFiles.has(source.id)) {
    return source.id;
  }
  return DEFAULT_SAMPLE_ID;
}

export async function fetchSampleFiles(sampleId: string = DEFAULT_SAMPLE_ID): Promise<File[]> {
  const files: File[] = [];

  for (const [path, content] of Object.entries(SAMPLE_GLOB)) {
    const parts = path.split("/");
    if (parts[2] !== sampleId) {
      continue;
    }

    const name = parts[parts.length - 1];
    if (!name || name.startsWith(".") || !SAMPLE_GERBER_EXT.test(name)) {
      continue;
    }

    files.push(new File([content as string], name, { type: "text/plain" }));
  }

  if (files.length === 0) {
    throw new Error("Примеры Gerber не найдены в samples/");
  }

  return files;
}
