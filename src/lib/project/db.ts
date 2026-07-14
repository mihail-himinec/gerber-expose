const DB_NAME = "gerber-expose";
const DB_VERSION = 3;

export const SESSIONS_STORE = "sessions";
export const RECENTS_STORE = "recents";
export const GCODE_FILES_STORE = "gcode-files";

/** Shared IndexedDB handle. v1 sessions; v2 recents; v3 gcode-files. */
export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE);
      }
      if (!db.objectStoreNames.contains(RECENTS_STORE)) {
        db.createObjectStore(RECENTS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(GCODE_FILES_STORE)) {
        db.createObjectStore(GCODE_FILES_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
  });
}
