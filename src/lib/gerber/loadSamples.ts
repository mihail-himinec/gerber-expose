const SAMPLE_GLOB = import.meta.glob("/samples/*", {
  query: "?raw",
  import: "default",
  eager: true,
});

export async function fetchSampleFiles(): Promise<File[]> {
  const entries = Object.entries(SAMPLE_GLOB);
  if (entries.length === 0) {
    throw new Error("Примеры Gerber не найдены в samples/");
  }

  const files: File[] = [];
  for (const [path, content] of entries) {
    const name = path.split("/").pop();
    if (!name || name.startsWith(".")) {
      continue;
    }
    files.push(new File([content as string], name, { type: "text/plain" }));
  }

  return files;
}
