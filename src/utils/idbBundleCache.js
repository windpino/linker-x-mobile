// Lightweight, dependency-free IndexedDB wrapper for large bundle caching (> 4MB)

const DB_NAME = 'linker_x_bundle_cache';
const STORE_NAME = 'bundles';

const withIdbTimeout = (promise, ms = 8000, fallback = null) => {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms))
  ]);
};

const openDB = () => {
  return withIdbTimeout(
    new Promise((resolve) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        return resolve(null);
      }
      try {
        const req = window.indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    }),
    2000,
    null
  );
};

export const getIdbBundle = async (companyId, colName) => {
  return withIdbTimeout(
    (async () => {
      try {
        const db = await openDB();
        if (!db) return null;
        return await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const req = store.get(`${colName}_${companyId}`);
          tx.oncomplete = () => { try { db.close(); } catch (e) {} };
          tx.onerror = () => { try { db.close(); } catch (e) {} resolve(null); };
          tx.onabort = () => { try { db.close(); } catch (e) {} resolve(null); };
          req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
          req.onerror = () => resolve(null);
        });
      } catch (e) {
        return null;
      }
    })(),
    8000,
    null
  );
};

export const setIdbBundle = async (companyId, colName, val) => {
  return withIdbTimeout(
    (async () => {
      try {
        const db = await openDB();
        if (!db) return false;
        return await new Promise((resolve) => {
          let settled = false;
          const finish = (ok) => {
            if (!settled) {
              settled = true;
              resolve(ok);
            }
          };
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          const req = store.put(val, `${colName}_${companyId}`);
          tx.oncomplete = () => { try { db.close(); } catch (e) {} finish(true); };
          tx.onerror = () => { try { db.close(); } catch (e) {} finish(false); };
          tx.onabort = () => { try { db.close(); } catch (e) {} finish(false); };
          req.onerror = () => finish(false);
        });
      } catch (e) {
        return false;
      }
    })(),
    8000,
    false
  );
};

export const getIdbChunkedBundle = async (companyId, colName) => {
  return withIdbTimeout(
    (async () => {
      try {
        const db = await openDB();
        if (!db) return null;
        return await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const req = store.get(`${colName}_chunkcache_${companyId}`);
          tx.oncomplete = () => { try { db.close(); } catch (e) {} };
          tx.onerror = () => { try { db.close(); } catch (e) {} resolve(null); };
          tx.onabort = () => { try { db.close(); } catch (e) {} resolve(null); };
          req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
          req.onerror = () => resolve(null);
        });
      } catch (e) {
        return null;
      }
    })(),
    8000,
    null
  );
};

export const setIdbChunkedBundle = async (companyId, colName, payload) => {
  return withIdbTimeout(
    (async () => {
      try {
        const db = await openDB();
        if (!db) return false;
        return await new Promise((resolve) => {
          let settled = false;
          const finish = (ok) => {
            if (!settled) {
              settled = true;
              resolve(ok);
            }
          };
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          const req = store.put(payload, `${colName}_chunkcache_${companyId}`);
          tx.oncomplete = () => { try { db.close(); } catch (e) {} finish(true); };
          tx.onerror = () => { try { db.close(); } catch (e) {} finish(false); };
          tx.onabort = () => { try { db.close(); } catch (e) {} finish(false); };
          req.onerror = () => finish(false);
        });
      } catch (e) {
        return false;
      }
    })(),
    8000,
    false
  );
};

export const removeIdbChunkedBundle = async (companyId, colName) => {
  return withIdbTimeout(
    (async () => {
      try {
        const db = await openDB();
        if (!db) return false;
        return await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          const req = store.delete(`${colName}_chunkcache_${companyId}`);
          tx.oncomplete = () => { try { db.close(); } catch (e) {} resolve(true); };
          tx.onerror = () => { try { db.close(); } catch (e) {} resolve(false); };
          tx.onabort = () => { try { db.close(); } catch (e) {} resolve(false); };
          req.onerror = () => resolve(false);
        });
      } catch (e) {
        return false;
      }
    })(),
    4000,
    false
  );
};

export const removeIdbBundle = async (companyId, colName) => {
  return withIdbTimeout(
    (async () => {
      try {
        const db = await openDB();
        if (!db) return false;
        return await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          const req = store.delete(`${colName}_${companyId}`);
          store.delete(`${colName}_chunkcache_${companyId}`);
          tx.oncomplete = () => { try { db.close(); } catch (e) {} resolve(true); };
          tx.onerror = () => { try { db.close(); } catch (e) {} resolve(false); };
          tx.onabort = () => { try { db.close(); } catch (e) {} resolve(false); };
          req.onerror = () => resolve(false);
        });
      } catch (e) {
        return false;
      }
    })(),
    4000,
    false
  );
};

export const clearAllIdbBundles = async () => {
  return withIdbTimeout(
    (async () => {
      try {
        const db = await openDB();
        if (!db) return false;
        return await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          const req = store.clear();
          tx.oncomplete = () => { try { db.close(); } catch (e) {} resolve(true); };
          tx.onerror = () => { try { db.close(); } catch (e) {} resolve(false); };
          tx.onabort = () => { try { db.close(); } catch (e) {} resolve(false); };
          req.onerror = () => resolve(false);
        });
      } catch (e) {
        return false;
      }
    })(),
    4000,
    false
  );
};
