// The user's own Hevy data, saved in IndexedDB in their browser so return visits don't
// re-read every workout. Nothing here leaves the device; our server never sees it.
//
// One record per Hevy user id: { userId, cursor, workouts, templates, templatesAt, noTemplate, units, savedAt }.
// noTemplate: exercise ids Hevy says no longer exist, so return visits stop asking (until the weekly refresh).
// It holds raw API JSON, so a change to the pipeline needs no cache change; bump VERSION only
// if the record's own shape changes. Cleared on sign-out, when the session ends (the user
// disconnected SetScape in Hevy) and for any other account than the one signed in (terms §5, §9).
// If IndexedDB is unavailable every call quietly does nothing and SetScape loads in full.

const DB = 'setscape';
const STORE = 'hevy';
const VERSION = 1;

function open() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('no IndexedDB'));
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (db.objectStoreNames.contains(STORE)) db.deleteObjectStore(STORE);
      db.createObjectStore(STORE, { keyPath: 'userId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const out = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(out?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export async function readCache(userId) {
  try { return (await run('readonly', s => s.get(String(userId)))) || null; } catch { return null; }
}

export async function writeCache(record) {
  try { await run('readwrite', s => s.put({ ...record, userId: String(record.userId), savedAt: new Date().toISOString() })); } catch { /* best effort */ }
}

// Remove every saved account except keepUserId (none: remove all).
// Resolves true when it removed a copy (another account's, when keepUserId is given), so the caller can
// clear that account's settings with it.
export async function clearCache(keepUserId = null) {
  try {
    const keys = await run('readwrite', s => {
      const keys = s.getAllKeys();
      keys.onsuccess = () => { for (const k of keys.result) if (k !== String(keepUserId)) s.delete(k); };
      return keys;
    });
    return (keys || []).some(k => k !== String(keepUserId));
  } catch { return false; /* nothing saved, or storage unavailable */ }
}
