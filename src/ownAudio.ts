// A student's own audio files. They are kept in this browser only and never uploaded.
export type OwnTrack = { id: string; name: string };
export const OWN_LIST_KEY = "studyroom.ownAudio.v1";
export const OWN_LIMIT = 8;
export const OWN_MAX_BYTES = 12 * 1024 * 1024;
export const ownTrackId = (id: string) => `own:${id}`;

export function readOwnTracks(storage: Pick<Storage, "getItem">): OwnTrack[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(OWN_LIST_KEY) ?? "[]");
    return Array.isArray(value)
      ? value
          .filter(
            (t): t is OwnTrack =>
              !!t && typeof t.id === "string" && typeof t.name === "string" && t.name.length <= 80,
          )
          .slice(0, OWN_LIMIT)
      : [];
  } catch {
    return [];
  }
}

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("studyroom-audio", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
async function files<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction("files", mode);
      const request = run(transaction.objectStore("files"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}
export const saveOwnFile = (id: string, file: Blob) =>
  files("readwrite", (store) => store.put(file, id));
export const deleteOwnFile = (id: string) => files("readwrite", (store) => store.delete(id));
export async function loadOwnFile(id: string): Promise<ArrayBuffer> {
  const file = await files<Blob | undefined>("readonly", (store) => store.get(id));
  if (!file) throw Error("Your audio file is no longer on this device");
  return file.arrayBuffer();
}
