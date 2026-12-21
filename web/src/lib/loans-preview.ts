import type { Item } from './model';
import { loanPrepareUpdate } from './loans';

/** Browser-only preview database, intentionally inaccessible from normal, authenticated requests. */
function openPreview() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('daymark-preview-loans', 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore('loans', { keyPath: 'id' });
    request.onblocked = request.onerror = () => {
      blocked = true;
      reject(new Error('Preview loan storage is unavailable.'));
    };
    request.onsuccess = () => (blocked ? request.result.close() : resolve(request.result));
  });
}
export async function previewLoans() {
  const db = await openPreview();
  try {
    return await new Promise<Item[]>((resolve, reject) => {
      const request = db.transaction('loans').objectStore('loans').getAll();
      request.onsuccess = () =>
        resolve(
          request.result.filter((i: Item) => i.kind === 'loan').map((i: Item) => ({ ...i, files: [] }))
        );
      request.onerror = () => reject(new Error('Could not load preview loans on this device.'));
    });
  } finally {
    db.close();
  }
}

/** Read the version and write in the same transaction so two preview tabs cannot overwrite one another. */
async function write(id: string, version: string | undefined, item?: Item) {
  const db = await openPreview();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('loans', 'readwrite');
      const store = tx.objectStore('loans');
      const req = store.get(id);
      let message = 'Could not save preview loans on this device.';
      req.onsuccess = () => {
        const current: Item | undefined = req.result;
        try {
          if (version === undefined ? !!current : !current || current.updated_at !== version)
            throw new Error('This preview loan changed elsewhere. Reload and try again.');
          if (item) store.put(loanPrepareUpdate(current, item));
          else store.delete(id);
        } catch (error) {
          message = (error as Error).message;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(new Error(message));
    });
  } finally {
    db.close();
  }
}
export const savePreviewLoan = (item: Item, version?: string) => write(item.id, version, item);
export const deletePreviewLoan = (id: string, version: string) => write(id, version);
