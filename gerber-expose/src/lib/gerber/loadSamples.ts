const SAMPLE_GLOB = import.meta.glob("../../../samples/*", {
  query: "?raw",
  import: "default",
});

export async function fetchSampleFiles(): Promise<File[]> {
  const entries = Object.entries(SAMPLE_GLOB);
  if (entries.length === 0) {
    throw new Error("Примеры Gerber не найдены в samples/");
  }

  const files: File[] = [];
  for (const [path, loader] of entries) {
    const name = path.split("/").pop();
    if (!name || name.startsWith(".")) {
      continue;
    }
    const content = (await loader()) as string;
    files.push(new File([content], name, { type: "text/plain" }));
  }

  return files;
}
