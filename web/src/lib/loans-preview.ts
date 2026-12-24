import type { Item } from './model';
import { loanPaymentEntry, loanPrepareUpdate } from './loans';

// Keep identities already shown in this tab, including entries deleted elsewhere.
const knownTransactions = new Set<string>();

/** Browser-only preview database, intentionally inaccessible from normal, authenticated requests. */
function openPreview() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('daymark-preview-loans', 2);
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('loans')) db.createObjectStore('loans', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('payments')) db.createObjectStore('payments');
      if (!db.objectStoreNames.contains('transactions')) db.createObjectStore('transactions', { keyPath: 'id' });
    };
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
      const tx = db.transaction(['loans', 'transactions']);
      const loans = tx.objectStore('loans').getAll();
      const transactions = tx.objectStore('transactions').getAll();
      tx.oncomplete = () => {
        for (const item of transactions.result as Item[]) knownTransactions.add(item.id);
        resolve([...loans.result, ...transactions.result].map((i: Item) => ({ ...i, files: [] })));
      };
      tx.onabort = tx.onerror = () => reject(new Error('Could not load preview loans on this device.'));
    });
  } finally {
    db.close();
  }
}

/** Read the version and write in the same transaction so two preview tabs cannot overwrite one another. */
async function write(id: string, version: string | undefined, item?: Item, installment?: number, paymentDate?: string) {
  const db = await openPreview();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['loans', 'payments', 'transactions'], 'readwrite');
      const store = tx.objectStore('loans');
      const req = store.get(id);
      let message = 'Could not save preview loans on this device.';
      req.onsuccess = () => {
        const current: Item | undefined = req.result;
        try {
          if (version === undefined ? !!current : !current || current.updated_at !== version)
            throw new Error('This preview loan changed elsewhere. Reload and try again.');
          if (item) {
            store.put(loanPrepareUpdate(current, item, installment));
            if (installment !== undefined) {
              if (!current || !paymentDate) throw new Error('Invalid installment payment.');
              const entry = loanPaymentEntry(current, installment, paymentDate);
              const key = `${id}:${installment}`;
              const payments = tx.objectStore('payments');
              const lookup = payments.get(key);
              lookup.onsuccess = () => {
                if (lookup.result === undefined) {
                  payments.put(true, key);
                  const now = new Date().toISOString();
                  tx.objectStore('transactions').put({
                    ...entry, id: crypto.randomUUID(), files: [], created_at: now, updated_at: now
                  });
                }
              };
            }
          }
          else {
            store.delete(id);
            const keys = tx.objectStore('payments').openKeyCursor(
              IDBKeyRange.bound(`${id}:`, `${id}:\uffff`)
            );
            keys.onsuccess = () => {
              const cursor = keys.result;
              if (cursor) {
                tx.objectStore('payments').delete(cursor.primaryKey);
                cursor.continue();
              }
            };
          }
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
export const savePreviewLoan = (item: Item, version?: string, installment?: number, paymentDate?: string) =>
  write(item.id, version, item, installment, paymentDate);
export const deletePreviewLoan = (id: string, version: string) => write(id, version);

/** Persist edits and deletions only for transactions originating in the preview loan ledger. */
export async function updatePreviewTransaction(id: string, version: string | undefined, item?: Item) {
  const db = await openPreview();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction('transactions', 'readwrite');
      const store = tx.objectStore('transactions');
      const request = store.get(id);
      let found = false;
      let message = 'Could not save preview transaction on this device.';
      request.onsuccess = () => {
        const current: Item | undefined = request.result;
        if (!current) {
          if (knownTransactions.has(id)) {
            message = 'This preview transaction changed elsewhere. Reload and try again.';
            tx.abort();
          }
          return;
        }
        knownTransactions.add(id);
        found = true;
        if (current.updated_at !== version) {
          message = 'This preview transaction changed elsewhere. Reload and try again.';
          tx.abort();
        } else if (item) store.put({ ...item, files: [] });
        else store.delete(id);
      };
      tx.oncomplete = () => resolve(found);
      tx.onabort = () => reject(new Error(message));
    });
  } finally {
    db.close();
  }
}
