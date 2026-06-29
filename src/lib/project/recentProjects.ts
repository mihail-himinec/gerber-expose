import { openDb, RECENTS_STORE } from "./db";
import type { LaserProjectV1, ProjectSource } from "./types";

const MAX_RECENTS = 12;

export interface RecentProjectMeta {
  id: string;
  name: string;
  kind: ProjectSource["kind"];
  layerCount: number;
  updatedAt: number;
  thumbnail?: string;
}

interface RecentProjectRecord extends RecentProjectMeta {
  snapshot: LaserProjectV1;
}

/** Stable identity per project so re-opening the same source updates one entry. */
export function projectSourceKey(source: ProjectSource): string {
  if (source.kind === "sample") {
    return `sample:${source.id}`;
  }
  const names = source.files
    .map((file) => file.name)
    .sort((a, b) => a.localeCompare(b))
    .join("|");
  return `inline:${names}`;
}

/** Best-effort human name for dropped Gerber sets — longest shared filename prefix. */
export function inlineProjectName(fileNames: string[]): string {
  const bases = fileNames
    .map((name) => name.replace(/\.[^.]+$/, ""))
    .filter((name) => name.length > 0);
  if (bases.length === 0) {
    return "Gerber project";
  }
  if (bases.length === 1) {
    return bases[0];
  }

  let prefix = bases[0];
  for (const base of bases.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < base.length && prefix[i] === base[i]) {
      i += 1;
    }
    prefix = prefix.slice(0, i);
    if (prefix.length === 0) {
      break;
    }
  }

  const trimmed = prefix.replace(/[-_.\s]+$/, "").trim();
  return trimmed.length >= 3 ? trimmed : bases[0];
}

function stripSnapshot(record: RecentProjectRecord): RecentProjectMeta {
  const { snapshot: _snapshot, ...meta } = record;
  return meta;
}

async function readAll(): Promise<RecentProjectRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECENTS_STORE, "readonly");
    const request = tx.objectStore(RECENTS_STORE).getAll();
    request.onsuccess = () => resolve((request.result as RecentProjectRecord[]) ?? []);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB read failed"));
    tx.oncomplete = () => db.close();
  });
}

export async function listRecentProjects(): Promise<RecentProjectMeta[]> {
  const records = await readAll();
  return records
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(stripSnapshot);
}

export async function getRecentSnapshot(id: string): Promise<LaserProjectV1 | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECENTS_STORE, "readonly");
    const request = tx.objectStore(RECENTS_STORE).get(id);
    request.onsuccess = () =>
      resolve((request.result as RecentProjectRecord | undefined)?.snapshot ?? null);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB read failed"));
    tx.oncomplete = () => db.close();
  });
}

export async function upsertRecentProject(input: {
  id: string;
  name: string;
  snapshot: LaserProjectV1;
  layerCount: number;
  thumbnail?: string;
}): Promise<void> {
  const existing = await readAll();
  const prior = existing.find((record) => record.id === input.id);

  const record: RecentProjectRecord = {
    id: input.id,
    name: input.name,
    kind: input.snapshot.source.kind,
    layerCount: input.layerCount,
    updatedAt: Date.now(),
    // Keep a previously captured thumbnail when this update doesn't supply one.
    thumbnail: input.thumbnail ?? prior?.thumbnail,
    snapshot: input.snapshot,
  };

  const remaining = existing
    .filter((entry) => entry.id !== input.id)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  // Prune oldest beyond the cap (account for the entry we're about to add).
  const toDelete = remaining.slice(MAX_RECENTS - 1).map((entry) => entry.id);

  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECENTS_STORE, "readwrite");
    const store = tx.objectStore(RECENTS_STORE);
    store.put(record);
    for (const id of toDelete) {
      store.delete(id);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
  });
}

export async function removeRecentProject(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECENTS_STORE, "readwrite");
    tx.objectStore(RECENTS_STORE).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete failed"));
  });
}
