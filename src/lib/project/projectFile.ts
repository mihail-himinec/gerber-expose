import { isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";

import type { LaserProjectV1 } from "./types";
import { defaultProjectFilename, projectToJson } from "./serialize";

function downloadJsonInBrowser(filename: string, content: string): void {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function saveProjectFile(project: LaserProjectV1): Promise<void> {
  const filename = defaultProjectFilename(project.source);
  const content = projectToJson(project);

  if (isTauri()) {
    const path = await save({
      defaultPath: filename,
      filters: [{ name: "Gerber Expose Project", extensions: ["json"] }],
    });
    if (!path) {
      return;
    }
    await writeTextFile(path, content);
    return;
  }

  downloadJsonInBrowser(filename, content);
}

export async function readProjectFileFromDisk(): Promise<string | null> {
  if (!isTauri()) {
    return null;
  }

  const path = await open({
    filters: [{ name: "Gerber Expose Project", extensions: ["json"] }],
    multiple: false,
  });
  if (!path || Array.isArray(path)) {
    return null;
  }

  return readTextFile(path);
}
