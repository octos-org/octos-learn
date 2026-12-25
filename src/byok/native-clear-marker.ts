// Device-wide logout intent only. Never store a profile, key or service metadata here.
export const nativeClearKey = "octos:byok-pending-native-clear";
const STORE = "markers";

export async function indexedNativeClear(operation: "read" | "set" | "remove"): Promise<boolean> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("octos-byok", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      request.onsuccess = () => request.result.close();
      reject(new Error("Native clear marker storage blocked"));
    };
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE, operation === "read" ? "readonly" : "readwrite");
      const store = tx.objectStore(STORE);
      const request = operation === "read" ? store.get(nativeClearKey)
        : operation === "set" ? store.put(true, nativeClearKey) : store.delete(nativeClearKey);
      tx.oncomplete = () => resolve(request.result === true);
      tx.onabort = () => reject(tx.error ?? new Error("Native clear marker transaction aborted"));
    });
  } finally { db.close(); }
}
