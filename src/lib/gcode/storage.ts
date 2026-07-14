import { isTauri } from "@tauri-apps/api/core";
import { appLocalDataDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, readDir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";

import type { GcodeJob } from "../cam/gcode";
import type { OperationKind } from "../machine/profile";
import { openDb, GCODE_FILES_STORE } from "../project/db";
import { getAppSettings } from "../app/settings";

export interface StoredGcodeFile {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  operation: OperationKind;
  layerId: string | null;
  layerLabel: string | null;
  projectName: string | null;
  lineCount: number;
  job: GcodeJob;
  geometryFingerprint: string | null;
}

export type StoredGcodeFileMeta = Omit<StoredGcodeFile, "job">;

export interface SaveGcodeFileInput {
  name: string;
  operation: OperationKind;
  layerId: string | null;
  layerLabel: string | null;
  projectName: string | null;
  job: GcodeJob;
  geometryFingerprint?: string | null;
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `gcode-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function toMeta(file: StoredGcodeFile): StoredGcodeFileMeta {
  const { job: _job, ...meta } = file;
  return meta;
}

function isStoredGcodeFile(value: unknown): value is StoredGcodeFile {
  if (!value || typeof value !== "object") {
    return false;
  }
  const file = value as Partial<StoredGcodeFile>;
  return (
    typeof file.id === "string" &&
    typeof file.name === "string" &&
    typeof file.createdAt === "number" &&
    typeof file.updatedAt === "number" &&
    typeof file.lineCount === "number" &&
    file.job != null &&
    typeof file.job === "object"
  );
}

/** Default Tauri folder (ignores custom setting). `null` in browser. */
export async function getDefaultGcodeStorageDir(): Promise<string | null> {
  if (!isTauri()) {
    return null;
  }
  const root = await appLocalDataDir();
  return join(root, "gcode-files");
}

/** Resolved folder for G-code files, or `null` when using IndexedDB (browser default). */
export async function resolveGcodeStorageDir(): Promise<string | null> {
  if (!isTauri()) {
    return null;
  }
  const custom = getAppSettings().gcodeStoragePath;
  if (custom) {
    return custom;
  }
  return getDefaultGcodeStorageDir();
}

export async function ensureGcodeStorageDir(dir: string): Promise<void> {
  if (!(await exists(dir))) {
    await mkdir(dir, { recursive: true });
  }
}

async function listFromFs(dir: string): Promise<StoredGcodeFileMeta[]> {
  await ensureGcodeStorageDir(dir);
  const entries = await readDir(dir);
  const metas: StoredGcodeFileMeta[] = [];
  for (const entry of entries) {
    if (!entry.name?.endsWith(".json") || entry.isDirectory) {
      continue;
    }
    try {
      const raw = await readTextFile(await join(dir, entry.name));
      const parsed: unknown = JSON.parse(raw);
      if (isStoredGcodeFile(parsed)) {
        metas.push(toMeta(parsed));
      }
    } catch {
      // Skip corrupt files.
    }
  }
  metas.sort((a, b) => b.updatedAt - a.updatedAt);
  return metas;
}

async function getFromFs(dir: string, id: string): Promise<StoredGcodeFile | null> {
  const path = await join(dir, `${id}.json`);
  if (!(await exists(path))) {
    return null;
  }
  const parsed: unknown = JSON.parse(await readTextFile(path));
  return isStoredGcodeFile(parsed) ? parsed : null;
}

async function saveToFs(dir: string, file: StoredGcodeFile): Promise<void> {
  await ensureGcodeStorageDir(dir);
  await writeTextFile(await join(dir, `${file.id}.json`), JSON.stringify(file));
  // Human-readable sibling for browsing outside the app.
  const safeName = file.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
  await writeTextFile(await join(dir, `${file.id}__${safeName}`), file.job.gcode);
}

async function deleteFromFs(dir: string, id: string): Promise<void> {
  const jsonPath = await join(dir, `${id}.json`);
  if (await exists(jsonPath)) {
    await remove(jsonPath);
  }
  const entries = await readDir(dir);
  for (const entry of entries) {
    if (entry.name?.startsWith(`${id}__`)) {
      await remove(await join(dir, entry.name));
    }
  }
}

async function listFromIdb(): Promise<StoredGcodeFileMeta[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(GCODE_FILES_STORE, "readonly");
    const store = tx.objectStore(GCODE_FILES_STORE);
    const request = store.getAll();
    request.onsuccess = () => {
      const files = (request.result as StoredGcodeFile[]).map(toMeta);
      files.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(files);
    };
    request.onerror = () => reject(request.error ?? new Error("Failed to list G-code files"));
  });
}

async function getFromIdb(id: string): Promise<StoredGcodeFile | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(GCODE_FILES_STORE, "readonly");
    const request = tx.objectStore(GCODE_FILES_STORE).get(id);
    request.onsuccess = () => resolve((request.result as StoredGcodeFile | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Failed to load G-code file"));
  });
}

async function saveToIdb(file: StoredGcodeFile): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(GCODE_FILES_STORE, "readwrite");
    tx.objectStore(GCODE_FILES_STORE).put(file);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Failed to save G-code file"));
  });
}

async function deleteFromIdb(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(GCODE_FILES_STORE, "readwrite");
    tx.objectStore(GCODE_FILES_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Failed to delete G-code file"));
  });
}

export async function listGcodeFiles(): Promise<StoredGcodeFileMeta[]> {
  const dir = await resolveGcodeStorageDir();
  return dir ? listFromFs(dir) : listFromIdb();
}

export async function getGcodeFile(id: string): Promise<StoredGcodeFile | null> {
  const dir = await resolveGcodeStorageDir();
  return dir ? getFromFs(dir, id) : getFromIdb(id);
}

export async function saveGcodeFile(input: SaveGcodeFileInput): Promise<StoredGcodeFile> {
  const now = Date.now();
  const file: StoredGcodeFile = {
    id: newId(),
    name: input.name,
    createdAt: now,
    updatedAt: now,
    operation: input.operation,
    layerId: input.layerId,
    layerLabel: input.layerLabel,
    projectName: input.projectName,
    lineCount: input.job.lineCount,
    job: input.job,
    geometryFingerprint: input.geometryFingerprint ?? null,
  };

  const dir = await resolveGcodeStorageDir();
  if (dir) {
    await saveToFs(dir, file);
  } else {
    await saveToIdb(file);
  }
  return file;
}

export async function deleteGcodeFile(id: string): Promise<void> {
  const dir = await resolveGcodeStorageDir();
  if (dir) {
    await deleteFromFs(dir, id);
  } else {
    await deleteFromIdb(id);
  }
}
