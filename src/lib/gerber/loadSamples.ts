import { DEFAULT_SAMPLE_ID, SAMPLE_PROJECTS, type SampleProject } from "./sampleCatalog";

const SAMPLE_GLOB = import.meta.glob("/samples/*/*", {
  query: "?raw",
  import: "default",
  eager: true,
});

function sampleIdsWithFiles(): Set<string> {
  const ids = new Set<string>();
  for (const path of Object.keys(SAMPLE_GLOB)) {
    const parts = path.split("/");
    const id = parts[2];
    if (id) {
      ids.add(id);
    }
  }
  return ids;
}

export function listSampleProjects(): SampleProject[] {
  const available = sampleIdsWithFiles();
  return SAMPLE_PROJECTS.filter((sample) => available.has(sample.id));
}

export function resolveSampleId(source: { kind: "sample"; id?: string }): string {
  if (source.id && sampleIdsWithFiles().has(source.id)) {
    return source.id;
  }
  return DEFAULT_SAMPLE_ID;
}

const SAMPLE_GERBER_EXT =
  /\.(gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gdl|drl|pho|gbr)$/i;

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

export { DEFAULT_SAMPLE_ID, SAMPLE_PROJECTS };
export type { SampleProject };
