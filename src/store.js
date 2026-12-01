let database;

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('margin-research', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('readings', { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  return database;
}

async function run(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('readings', mode);
    const request = operation(transaction.objectStore('readings'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error || request.error);
  });
}

export const allReadings = () => run('readonly', store => store.getAll());
export const saveReading = reading => run('readwrite', store => store.put(reading));
export const removeReading = id => run('readwrite', store => store.delete(id));

const draftKey = 'margin-draft-v1';

export function loadDraft() {
  try {
    return JSON.parse(localStorage.getItem(draftKey)) || {};
  } catch {
    return {};
  }
}

export function saveDraft(draft) {
  try {
    localStorage.setItem(draftKey, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
