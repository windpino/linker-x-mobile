const LOCAL_DOC_PREFIX = 'lx_local_doc:';
const memoryFallback = new Map();

/**
 * Returns true ONLY when running locally (localhost / LAN IP) with
 * VITE_LOCAL_STORAGE_ONLY=true in .env.local.
 * Production deployments (Vercel) always return false and use Firebase normally.
 */
export function isLocalOnlyStorageMode() {
  try {
    if (typeof import.meta === 'undefined' || import.meta.env?.VITE_LOCAL_STORAGE_ONLY !== 'true') {
      return false;
    }
    if (typeof window === 'undefined') return false;
    const host = String(window.location?.hostname || '').toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.')
    );
  } catch {
    return false;
  }
}

function getStorageKey(path) {
  return `${LOCAL_DOC_PREFIX}${String(path || '').replace(/^\/+/, '')}`;
}

function safeClone(val) {
  if (val === undefined || val === null) return val;
  try {
    return JSON.parse(JSON.stringify(val));
  } catch {
    return val;
  }
}

function seedFromLegacyLocalCache(path) {
  const parts = String(path || '').split('/').filter(Boolean);
  if (parts[0] !== 'companies' || parts.length < 4) return null;
  const companyId = parts[1];
  const col = parts[2];
  const docId = parts[3];

  try {
    if (col === 'bundles' && !/_chunk_\d+$/.test(docId)) {
      const cached = localStorage.getItem(`bundle_${docId}_${companyId}`);
      if (cached) {
        const list = JSON.parse(cached);
        const ver = Number(localStorage.getItem(`bundle_ver_${docId}_${companyId}`) || 1);
        if (Array.isArray(list)) {
          return {
            list,
            isChunked: false,
            chunkCount: 0,
            isReset: list.length === 0,
            version: ver,
            updatedAt: new Date().toISOString()
          };
        }
      }
    }
    if (col === 'settings' && docId === 'inventory') {
      const cached =
        localStorage.getItem(`inventory_${companyId}`) ||
        localStorage.getItem(`setting_inventory_${companyId}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        return parsed && typeof parsed === 'object' && 'value' in parsed ? parsed : { value: parsed };
      }
    }
  } catch {
    // ignore malformed legacy cache
  }
  return null;
}

export function readLocalDoc(path) {
  const key = getStorageKey(path);
  const id = String(path || '').split('/').filter(Boolean).pop() || '';

  if (memoryFallback.has(key)) {
    const val = memoryFallback.get(key);
    return val === null ? { exists: false, id } : { exists: true, id, data: safeClone(val) };
  }

  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      return { exists: true, id, data: JSON.parse(raw) };
    }
  } catch {
    // ignore storage error
  }

  const seeded = seedFromLegacyLocalCache(path);
  if (seeded !== null) {
    return { exists: true, id, data: seeded };
  }
  return { exists: false, id };
}

export function readLocalCollection(collectionPath) {
  const prefix = `${getStorageKey(collectionPath)}/`;
  const docsMap = new Map();

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const remainder = k.slice(prefix.length);
      if (!remainder || remainder.includes('/')) continue;
      try {
        docsMap.set(remainder, JSON.parse(localStorage.getItem(k)));
      } catch {
        // skip invalid json
      }
    }
  } catch {
    // ignore
  }

  for (const [k, v] of memoryFallback.entries()) {
    if (!k.startsWith(prefix)) continue;
    const remainder = k.slice(prefix.length);
    if (!remainder || remainder.includes('/')) continue;
    if (v === null) {
      docsMap.delete(remainder);
    } else {
      docsMap.set(remainder, safeClone(v));
    }
  }

  return Array.from(docsMap.entries()).map(([id, data]) => ({ id, data }));
}

export function writeLocalDoc(path, data, merge = false) {
  const key = getStorageKey(path);
  let nextData = safeClone(data || {});
  if (merge) {
    const existing = readLocalDoc(path);
    if (existing.exists && existing.data && typeof existing.data === 'object') {
      nextData = { ...existing.data, ...nextData };
    }
  }
  memoryFallback.set(key, nextData);
  try {
    localStorage.setItem(key, JSON.stringify(nextData));
  } catch (err) {
    console.warn(`[LocalOnlyStore] localStorage quota hit for ${path}; kept in memory:`, err?.message || err);
  }
}

export function updateLocalDoc(path, data) {
  writeLocalDoc(path, data, true);
}

export function deleteLocalDoc(path) {
  const key = getStorageKey(path);
  memoryFallback.set(key, null);
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
