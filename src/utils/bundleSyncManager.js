import { canReadBundle, canWriteBundle } from '../auth/sessionScope.js';
import { getDoc, getDocsByRefs, setDoc, writeDocsBatch, getDocs, deleteDoc } from '../auth/tenantFirestore.js';
import { withoutSecrets } from '../auth/sanitize.js';
import { db } from '../firebase.js';
import { doc, collection, writeBatch } from 'firebase/firestore';
import { getIdbBundle, setIdbBundle, removeIdbBundle, clearAllIdbBundles, getIdbChunkedBundle, setIdbChunkedBundle, removeIdbChunkedBundle } from './idbBundleCache.js';
import {
  clearCachedDailyFinancials,
  CALENDAR_SUMMARY_BUNDLE_BASE,
  CALENDAR_SUMMARY_SCHEMA,
  normalizeMonthKey,
  getMonthlySummaryDocId,
  buildMonthlySummaryDocs,
  diffAffectedMonths,
  getCachedMonthlySummaryHash,
  loadCachedMonthlySummary,
  saveCachedMonthlySummary,
  listCachedMonthlySummaryMonths
} from './calendarFinancialsUtils.js';

const FINANCIAL_SUMMARY_COLLECTIONS = new Set(['salesOrders', 'purchaseOrders', 'purchaseInvoices', 'salesInvoices']);
const latestFinancialListsByCompany = new Map();
const fetchedMonthlySummarySessionCache = new Map();

const getOrCreateFinancialState = (companyId) => {
  const key = String(companyId || '');
  let state = latestFinancialListsByCompany.get(key);
  if (!state) {
    state = {
      salesOrders: [],
      purchaseOrders: [],
      purchaseInvoices: [],
      salesInvoices: [],
      hydrated: new Set()
    };
    latestFinancialListsByCompany.set(key, state);
  }
  return state;
};

const clearMonthlySummarySessionCacheForCompany = (companyId) => {
  const prefix = `${String(companyId)}:`;
  for (const k of Array.from(fetchedMonthlySummarySessionCache.keys())) {
    if (k.startsWith(prefix)) fetchedMonthlySummarySessionCache.delete(k);
  }
};

export const clearMonthlySummarySessionCache = (companyId) => {
  if (!companyId) return;
  clearMonthlySummarySessionCacheForCompany(companyId);
  latestFinancialListsByCompany.delete(String(companyId));
  clearCachedDailyFinancials(companyId);
};

const recordFinancialCollectionSnapshot = (companyId, colName, list, options = {}) => {
  if (!companyId || companyId === 'default' || companyId === 'default_company') return;
  if (!FINANCIAL_SUMMARY_COLLECTIONS.has(colName)) return;
  const state = getOrCreateFinancialState(companyId);
  const hadPrev = state.hydrated.has(colName);
  const prevList = hadPrev ? state[colName] : [];
  const nextList = Array.isArray(list) ? list : [];
  state[colName] = nextList;
  state.hydrated.add(colName);

  if (options?.triggerIncrementalUpdate && hadPrev) {
    const affectedMonths = diffAffectedMonths(prevList, nextList, colName);
    if (affectedMonths.length > 0) {
      void syncMonthlyCalendarSummariesForMonths(companyId, affectedMonths, state).catch((err) => {
        console.warn('[BundleSync] Incremental monthly summary update warning:', err?.message || err);
      });
    }
  }
};

const resolveFinancialCollectionsForSummary = async (companyId, overrideCollections = null) => {
  const state = getOrCreateFinancialState(companyId);
  const pickList = (colName) => {
    if (overrideCollections && Array.isArray(overrideCollections[colName])) {
      return { list: overrideCollections[colName], known: true };
    }
    if (state.hydrated.has(colName)) {
      return { list: state[colName], known: true };
    }
    return { list: null, known: false };
  };

  let salesInvoices = pickList('salesInvoices');
  if (!salesInvoices.known) {
    try {
      const idbSales = await getIdbBundle(companyId, 'salesInvoices');
      if (Array.isArray(idbSales)) {
        state.salesInvoices = idbSales;
        state.hydrated.add('salesInvoices');
        salesInvoices = { list: idbSales, known: true };
      }
    } catch (e) {}
  }
  if (!salesInvoices.known) {
    return null;
  }

  const resolved = { salesInvoices: salesInvoices.list };
  for (const colName of ['salesOrders', 'purchaseOrders', 'purchaseInvoices']) {
    const picked = pickList(colName);
    if (picked.known) {
      resolved[colName] = picked.list;
    } else {
      const localList = getLocalBundle(companyId, colName);
      resolved[colName] = Array.isArray(localList) ? localList : [];
    }
  }
  return resolved;
};

/**
 * Fetch ONE compact monthly unified calendar summary document (수주/발주/매입/매출).
 * Uses tenant-allowlisted `bundles/returnRequests_chunk_YYYYMM` (1 Read, 0 Reads when cached in session).
 */
export const fetchMonthlyCalendarSummary = async (companyId, monthKey, options = {}) => {
  const normMonth = normalizeMonthKey(monthKey);
  if (!companyId || companyId === 'default' || companyId === 'default_company' || !normMonth || !db) return null;
  if (!canReadBundle(companyId, CALENDAR_SUMMARY_BUNDLE_BASE)) return null;
  const sessionKey = `${String(companyId)}:${normMonth}`;
  if (!options?.forceRefresh && fetchedMonthlySummarySessionCache.has(sessionKey)) {
    return fetchedMonthlySummarySessionCache.get(sessionKey);
  }
  const docId = getMonthlySummaryDocId(normMonth);
  if (!docId) return null;
  try {
    const ref = doc(db, 'companies', companyId, 'bundles', docId);
    const snap = await getDoc(ref);
    if (snap && snap.exists()) {
      const data = snap.data();
      if (data && data.schema === CALENDAR_SUMMARY_SCHEMA && data.days && typeof data.days === 'object') {
        const normalizedDoc = { ...data, month: normMonth, companyId: String(companyId) };
        fetchedMonthlySummarySessionCache.set(sessionKey, normalizedDoc);
        saveCachedMonthlySummary(companyId, normMonth, normalizedDoc);
        return normalizedDoc;
      }
    }
    fetchedMonthlySummarySessionCache.set(sessionKey, null);
    return loadCachedMonthlySummary(companyId, normMonth);
  } catch (err) {
    console.warn(`[BundleSync] fetchMonthlyCalendarSummary(${normMonth}) warning:`, err?.message || err);
    return loadCachedMonthlySummary(companyId, normMonth);
  }
};

const writeChangedMonthlySummaryDocs = async (companyId, docsByMonth) => {
  const changedEntries = [];
  const skippedMonths = [];
  for (const [monthKey, summaryDoc] of Object.entries(docsByMonth || {})) {
    const prevHash = getCachedMonthlySummaryHash(companyId, monthKey);
    if (prevHash && prevHash === summaryDoc.hash) {
      skippedMonths.push(monthKey);
      continue;
    }
    const docId = getMonthlySummaryDocId(monthKey);
    if (!docId) continue;
    changedEntries.push({
      monthKey,
      summaryDoc,
      ref: doc(db, 'companies', companyId, 'bundles', docId)
    });
  }

  if (changedEntries.length === 0) {
    return { writtenMonths: [], skippedMonths };
  }

  const writtenMonths = [];
  for (let i = 0; i < changedEntries.length; i += 10) {
    const slice = changedEntries.slice(i, i + 10);
    await writeWithRetry(() => writeDocsBatch(slice.map(({ ref, summaryDoc }) => ({ ref, data: summaryDoc }))));
    for (const entry of slice) {
      fetchedMonthlySummarySessionCache.set(`${String(companyId)}:${entry.monthKey}`, entry.summaryDoc);
      saveCachedMonthlySummary(companyId, entry.monthKey, entry.summaryDoc);
      writtenMonths.push(entry.monthKey);
    }
  }

  return { writtenMonths, skippedMonths };
};

/**
 * Recompute and write ONLY the specified affected month summary documents (1 Write per changed month).
 */
export const syncMonthlyCalendarSummariesForMonths = async (companyId, monthKeys = [], collections = null) => {
  if (!companyId || companyId === 'default' || companyId === 'default_company' || !db) {
    return { writtenMonths: [], skippedMonths: [] };
  }
  if (!canWriteBundle(companyId, CALENDAR_SUMMARY_BUNDLE_BASE)) {
    return { writtenMonths: [], skippedMonths: [] };
  }
  const uniqueMonths = Array.from(new Set((Array.isArray(monthKeys) ? monthKeys : []).map(normalizeMonthKey).filter(Boolean))).sort();
  if (uniqueMonths.length === 0) {
    return { writtenMonths: [], skippedMonths: [] };
  }
  const resolved = await resolveFinancialCollectionsForSummary(companyId, collections);
  if (!resolved) {
    return { writtenMonths: [], skippedMonths: uniqueMonths, deferred: true };
  }
  const docsByMonth = buildMonthlySummaryDocs({
    companyId,
    ...resolved,
    targetMonths: uniqueMonths
  });
  return writeChangedMonthlySummaryDocs(companyId, docsByMonth);
};

/**
 * Backfill all historical monthly calendar summaries once after full sync.
 * Skips any month whose deterministic hash already matches local cache (0 Writes when up to date).
 */
export const backfillMonthlyCalendarSummariesOnce = async (companyId, collections = null) => {
  if (!companyId || companyId === 'default' || companyId === 'default_company' || !db) {
    return { writtenMonths: [], skippedMonths: [] };
  }
  if (!canWriteBundle(companyId, CALENDAR_SUMMARY_BUNDLE_BASE)) {
    return { writtenMonths: [], skippedMonths: [] };
  }
  const resolved = await resolveFinancialCollectionsForSummary(companyId, collections);
  if (!resolved) {
    return { writtenMonths: [], skippedMonths: [], deferred: true };
  }
  const docsByMonth = buildMonthlySummaryDocs({
    companyId,
    ...resolved
  });
  const monthsToCheck = new Set(listCachedMonthlySummaryMonths(companyId));
  const currentMonth = normalizeMonthKey(new Date());
  if (currentMonth) monthsToCheck.add(currentMonth);
  const missingMonths = Array.from(monthsToCheck).filter((m) => m && !docsByMonth[m]);
  if (missingMonths.length > 0) {
    const emptyDocsByMonth = buildMonthlySummaryDocs({
      companyId,
      ...resolved,
      targetMonths: missingMonths
    });
    Object.assign(docsByMonth, emptyDocsByMonth);
  }
  return writeChangedMonthlySummaryDocs(companyId, docsByMonth);
};

// Supported bundle collections
export const BUNDLE_COLLECTIONS = [
  'products',
  'partners',
  'warehouses',
  'categories',
  'staffList',
  'schedules',
  'accounts',
  'vehicles',
  'vehicleLogs',
  'specialPrices',
  'purchaseInvoices',
  'purchaseOrders',
  'salesInvoices',
  'salesOrders',
  'quotations',
  'expenses',
  'inventoryAdjustments',
  'inventoryTransferHistory',
  'stockTransferRequests',
  'returnRequests',
  'actionLogs'
];

/**
 * Deduplicate partners:
 * Merges partners with duplicate names or IDs into a single unified record.
 * Preserves numeric ID and combines fields from both records without data loss.
 */
export const deduplicatePartners = (list) => {
  if (!Array.isArray(list)) return [];
  const nameMap = new Map(); // normalizedName -> partner
  const idMap = new Map();   // string(id) -> normalizedName
  const clientIdMap = new Map(); // string(clientId) -> normalizedName

  list.forEach(p => {
    if (!p || typeof p !== 'object') return;
    if (p.isDeleted === true || p.status === 'deleted') return;

    const rawName = String(p.name || '').trim();
    if (!rawName) return;

    const normName = rawName.toLowerCase();
    const strId = (p.id !== undefined && p.id !== null && p.id !== '') ? String(p.id) : null;
    const strClientId = (p.clientId || p._docId) ? String(p.clientId || p._docId) : null;

    // Check if duplicate by name, by clientId, or by ID
    let existingKey = null;
    if (nameMap.has(normName)) {
      existingKey = normName;
    } else if (strClientId && clientIdMap.has(strClientId)) {
      existingKey = clientIdMap.get(strClientId);
    } else if (strId && idMap.has(strId)) {
      existingKey = idMap.get(strId);
    }

    if (existingKey && nameMap.has(existingKey)) {
      const existing = nameMap.get(existingKey);

      // Determine primary vs secondary: prefer newer record by updatedAt
      const timeExisting = existing.updatedAt ? Date.parse(existing.updatedAt) : 0;
      const timeP = p.updatedAt ? Date.parse(p.updatedAt) : 0;

      const existingIsNumeric = typeof existing.id === 'number' || (typeof existing.id === 'string' && /^\d+$/.test(existing.id));
      const pIsNumeric = strId && (typeof p.id === 'number' || (typeof p.id === 'string' && /^\d+$/.test(p.id)));

      // If timestamps differ, the newer record is primary; otherwise prefer valid numeric id or the latest in list
      const primary = (timeP !== timeExisting)
        ? (timeP > timeExisting ? p : existing)
        : ((!existingIsNumeric && pIsNumeric) ? p : (existingIsNumeric && !pIsNumeric ? existing : p));
      const secondary = primary === p ? existing : p;

      // Merge non-empty properties so no details are lost
      const merged = { ...secondary, ...primary };
      Object.keys(secondary).forEach(k => {
        if ((merged[k] === undefined || merged[k] === null || merged[k] === '' || merged[k] === '-') &&
            secondary[k] !== undefined && secondary[k] !== null && secondary[k] !== '' && secondary[k] !== '-') {
          merged[k] = secondary[k];
        }
      });

      // Preserve previous partner names as aliases for historical invoice mapping
      const aliases = new Set([
        ...(Array.isArray(primary.aliases) ? primary.aliases : []),
        ...(Array.isArray(secondary.aliases) ? secondary.aliases : [])
      ]);
      const priName = String(primary.name || '').trim();
      const secName = String(secondary.name || '').trim();
      if (secName && secName.toLowerCase() !== priName.toLowerCase()) {
        aliases.add(secName);
      }
      if (aliases.size > 0) {
        merged.aliases = Array.from(aliases);
      }

      // Normalize numeric ID if applicable
      const chosenId = primary.id || secondary.id;
      if (chosenId !== undefined && chosenId !== null && /^\d+$/.test(String(chosenId))) {
        merged.id = Number(chosenId);
      } else {
        merged.id = chosenId;
      }
      merged.clientId = String(primary.clientId || secondary.clientId || primary._docId || secondary._docId || merged.id);
      delete merged._docId;

      const primaryNormName = priName.toLowerCase();
      if (existingKey !== primaryNormName) {
        nameMap.delete(existingKey);
      }
      nameMap.set(primaryNormName, merged);

      if (strId) idMap.set(strId, primaryNormName);
      if (merged.id) idMap.set(String(merged.id), primaryNormName);
      if (strClientId) clientIdMap.set(strClientId, primaryNormName);
      if (merged.clientId) clientIdMap.set(String(merged.clientId), primaryNormName);
    } else {
      const pCopy = { ...p };
      pCopy.clientId = String(pCopy.clientId || p._docId || pCopy.id);
      delete pCopy._docId;
      if (pCopy.id !== undefined && pCopy.id !== null && /^\d+$/.test(String(pCopy.id))) {
        pCopy.id = Number(pCopy.id);
      }
      nameMap.set(normName, pCopy);
      if (strId) idMap.set(strId, normName);
      if (pCopy.id) idMap.set(String(pCopy.id), normName);
      if (strClientId) clientIdMap.set(strClientId, normName);
      if (pCopy.clientId) clientIdMap.set(String(pCopy.clientId), normName);
    }
  });

  return Array.from(nameMap.values());
};

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
export const getUtf8ByteLength = (str) => {
  if (!str) return 0;
  if (utf8Encoder) return utf8Encoder.encode(str).length;
  return unescape(encodeURIComponent(str)).length;
};

/**
 * Deterministic fast dual-32bit hash (FNV-1a + djb2 + length) for chunk diffing.
 */
export const computeBundleChunkHash = (str) => {
  const s = typeof str === 'string' ? str : JSON.stringify(str ?? '');
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2, 33) ^ code;
  }
  return `${s.length}:${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
};

const syncedChunkHashesMap = new Map();
const getChunkHashesKey = (companyId, colName) => `bundle_chunk_hashes_${colName}_${companyId}`;

export const getSyncedChunkHashes = (companyId, colName) => {
  if (!companyId || !colName) return null;
  const key = getChunkHashesKey(companyId, colName);
  const mem = syncedChunkHashesMap.get(key);
  if (mem && Array.isArray(mem.hashes)) return mem;
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.hashes)) {
      syncedChunkHashesMap.set(key, parsed);
      return parsed;
    }
  } catch (e) {}
  return null;
};

export const setSyncedChunkHashes = (companyId, colName, state) => {
  if (!companyId || !colName || !state || !Array.isArray(state.hashes)) return;
  const key = getChunkHashesKey(companyId, colName);
  const normalized = {
    version: Number(state.version || 0),
    chunkCount: Number(state.chunkCount ?? state.hashes.length),
    hashes: state.hashes.map(String)
  };
  syncedChunkHashesMap.set(key, normalized);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(key, JSON.stringify(normalized));
    } catch (e) {}
  }
};

export const clearSyncedChunkHashes = (companyId, colName) => {
  if (!companyId || !colName) return;
  const key = getChunkHashesKey(companyId, colName);
  syncedChunkHashesMap.delete(key);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(key);
    } catch (e) {}
  }
};

export const sanitizeFirestoreValue = (value, options = {}) => {
  const stripLargeDataUri = Boolean(options?.stripLargeDataUri);
  const sanitizeInner = (val) => {
    if (val === undefined || typeof val === 'function' || typeof val === 'symbol') return undefined;
    if (val === null) return null;
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    if (typeof val === 'bigint') return val.toString();
    if (typeof val === 'string') {
      if (stripLargeDataUri && val.startsWith('data:') && getUtf8ByteLength(val) > 200000) {
        return '';
      }
      return val;
    }
    if (val instanceof Date) return val.toISOString();
    if (typeof val?.toDate === 'function') {
      try { return val.toDate().toISOString(); } catch { return ''; }
    }
    if (Array.isArray(val)) {
      return val.map(sanitizeInner).filter((v) => v !== undefined);
    }
    if (typeof val === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (!k || k === 'productObj' || /^__.*__$/.test(k)) continue;
        const cleaned = sanitizeInner(v);
        if (cleaned !== undefined) out[k] = cleaned;
      }
      return out;
    }
    return val;
  };
  return sanitizeInner(value);
};

const isTransientWriteError = (err) => {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  if (
    code.includes('permission-denied') ||
    code.includes('invalid-argument') ||
    code.includes('resource-exhausted') ||
    code.includes('failed-precondition') ||
    code.includes('unauthenticated')
  ) {
    return false;
  }
  return (
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    code.includes('aborted') ||
    code.includes('internal') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('networkerror') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('503') ||
    msg.includes('429')
  );
};

export const writeWithRetry = async (fn, maxAttempts = 3) => {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts || !isTransientWriteError(err)) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * (2 ** (attempt - 1))));
    }
  }
  throw lastErr;
};

export const isSettingsPathRejectedError = (err) => {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code.includes('permission-denied') ||
    code.includes('resource-exhausted') ||
    code.includes('internal') ||
    msg.includes('서버 연결 경로') ||
    msg.includes('허용되지 않습니다') ||
    msg.includes('설정 변경 권한') ||
    msg.includes('재고 설정 권한') ||
    msg.includes('너무 큽니다') ||
    msg.includes('resource-exhausted')
  );
};

/**
 * Filter bundle list strictly for the target companyId and deduplicate
 */
export const filterBundleListForCompany = (companyId, colName, rawList) => {
  if (!Array.isArray(rawList) || !companyId || companyId === 'default' || companyId === 'default_company') return [];
  const targetId = String(companyId);
  const requiresName = ['products', 'categories', 'partners', 'warehouses'].includes(colName);

  const filtered = rawList.filter(item => {
    if (!item || typeof item !== 'object') return false;

    // Discard any residual prototype dummy mock data (e.g., 남해낚시마트, ORD-2026-001, INV-2026-001)
    const mockIds = ['ORD-2026-001', 'ORD-2026-002', 'INV-2026-001', 'PROD-001', 'PROD-002', 'PROD-003', 'PART-001', 'PART-002'];
    if (mockIds.includes(String(item.id)) || mockIds.includes(String(item.orderNo)) || mockIds.includes(String(item.invoiceNo))) return false;
    if (item.partnerName === '남해낚시마트' || item.partnerName === '여수레저마켓' || item.name === '남해낚시마트' || item.name === '여수레저마켓') return false;
    if (item.productName === '동명 고급 크릴 1kg' || item.productName === '제주 각크릴 블록' || item.name === '동명 고급 크릴 1kg' || item.name === '제주 각크릴 블록') return false;

    if (requiresName && (!item.name || !String(item.name).trim())) return false;

    const docIdStr = String(item._docId || '');
    const itemIdStr = String(item.id || '');
    if (targetId !== 'no1dmkr') {
      if (docIdStr.startsWith('no1dmkr_') || docIdStr.startsWith('rep_no1dmkr_') || itemIdStr.startsWith('rep_no1dmkr_')) {
        return false;
      }
      if (colName === 'staffList') {
        const uidLow = String(item.userId || '').toLowerCase().trim();
        const emailLow = String(item.email || item.linkedEmail || '').toLowerCase().trim();
        if (uidLow === 'windpino' && emailLow === 'windpino@naver.com') {
          return false;
        }
      }
    }
    if (targetId !== 'default' && docIdStr.startsWith('default_')) {
      return false;
    }

    // Strict isolation: An item without companyId is legacy and ONLY belongs to 'no1dmkr'
    if (!item.companyId) {
      return targetId === 'no1dmkr';
    }
    return String(item.companyId) === targetId;
  });

  if (colName === 'partners') {
    return deduplicatePartners(filtered);
  }

  if (colName === 'products') {
    const prodMap = new Map();
    filtered.forEach(p => {
      if (!p || !p.id) return;
      prodMap.set(String(p.id), p);
    });
    return Array.from(prodMap.values());
  }

  return filtered;
};

/**
 * Get cached bundle from localStorage
 */
export const getLocalBundle = (companyId, colName) => {
  if (!companyId) return null;
  // Large collections (>3MB like salesInvoices) are stored in IndexedDB, not localStorage
  if (colName === 'salesInvoices') return null;
  try {
    const raw = localStorage.getItem(`bundle_${colName}_${companyId}`) || localStorage.getItem(`${colName}_${companyId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : (parsed.list || parsed.items || []);
    return filterBundleListForCompany(companyId, colName, list);
  } catch (e) {
    console.warn(`[BundleSync] Error reading local bundle for ${colName}:`, e);
    return null;
  }
};

export const runWithConcurrency = async (items, limit, worker) => {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const results = new Array(list.length);
  let nextIdx = 0;
  const workerCount = Math.max(1, Math.min(limit, list.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIdx < list.length) {
        const currentIdx = nextIdx++;
        results[currentIdx] = await worker(list[currentIdx], currentIdx);
      }
    })
  );
  return results;
};

/**
 * Save bundle data and version to localStorage (and IndexedDB for large datasets)
 */
export const setLocalBundle = (companyId, colName, list, version = null, options = {}) => {
  if (!companyId || companyId === 'default' || companyId === 'default_company') return;
  try {
    const safeList = options?.skipFilter
      ? (Array.isArray(list) ? list : [])
      : filterBundleListForCompany(companyId, colName, Array.isArray(list) ? list : []);
    const serialized = typeof options?.preSerialized === 'string' ? options.preSerialized : JSON.stringify(safeList);
    if (safeList.length === 0) {
      removeIdbBundle(companyId, colName);
      localStorage.setItem(`bundle_${colName}_${companyId}`, '[]');
      localStorage.setItem(`${colName}_${companyId}`, '[]');
    } else if (colName === 'salesInvoices' || serialized.length >= 2000000) {
      // Store large bundles or salesInvoices safely in IndexedDB
      if (!options?.skipIdbWrite) {
        setIdbBundle(companyId, colName, safeList);
      }
      try {
        localStorage.removeItem(`bundle_${colName}_${companyId}`);
        localStorage.removeItem(`${colName}_${companyId}`);
      } catch (e) {}
    } else {
      localStorage.setItem(`bundle_${colName}_${companyId}`, serialized);
      // Avoid blocking mobile main thread with duplicate multi-hundred-KB localStorage writes
      if (serialized.length < 250000) {
        localStorage.setItem(`${colName}_${companyId}`, serialized);
      } else {
        try { localStorage.removeItem(`${colName}_${companyId}`); } catch (e) {}
      }
    }
    if (version !== null) {
      localStorage.setItem(`bundle_ver_${colName}_${companyId}`, String(version));
    }
  } catch (e) {
    console.warn(`[BundleSync] Error caching bundle for ${colName}:`, e);
    if (!options?.skipIdbWrite) {
      setIdbBundle(companyId, colName, list || []);
    }
    try {
      if (version !== null) {
        localStorage.setItem(`bundle_ver_${colName}_${companyId}`, String(version));
      }
    } catch (verErr) {}
  }
};

/**
 * Get local bundle version
 */
export const getLocalVersion = (companyId, colName) => {
  return Number(localStorage.getItem(`bundle_ver_${colName}_${companyId}`) || 0);
};

/**
 * Fetch a single bundle document from Firestore (supports chunked bundles transparently)
 */
export const fetchBundle = async (companyId, colName, prefetchedSnap = null) => {
  if (!canReadBundle(companyId,colName)) return [];
  if (!companyId || !db) return [];
  try {
    const bundleDocRef = doc(db, 'companies', companyId, 'bundles', colName);
    const snap = prefetchedSnap || await getDoc(bundleDocRef);

    if (snap.exists()) {
      const data = snap.data();
      let rawList = [];
      let fetchedChunkHashes = null;

      // Support transparent multi-document chunking for large datasets (> 1MB)
      // Delta chunk read: reuse unchanged chunks from local IDB chunk cache when master doc exposes chunkHashes.
      if (data.isChunked && data.chunkCount > 0) {
        const chunkCount = Number(data.chunkCount);
        const serverChunkHashes = Array.isArray(data.chunkHashes) && data.chunkHashes.length === chunkCount
          ? data.chunkHashes.map(String)
          : null;
        const cachedChunkBundle = serverChunkHashes ? await getIdbChunkedBundle(companyId, colName) : null;
        const chunksByIndex = new Array(chunkCount);
        const changedIndices = [];

        if (
          serverChunkHashes &&
          cachedChunkBundle &&
          Array.isArray(cachedChunkBundle.chunks) &&
          Array.isArray(cachedChunkBundle.chunkHashes)
        ) {
          for (let i = 0; i < chunkCount; i++) {
            if (
              cachedChunkBundle.chunkHashes[i] === serverChunkHashes[i] &&
              Array.isArray(cachedChunkBundle.chunks[i])
            ) {
              chunksByIndex[i] = cachedChunkBundle.chunks[i];
            } else {
              changedIndices.push(i);
            }
          }
        } else {
          for (let i = 0; i < chunkCount; i++) changedIndices.push(i);
        }

        if (changedIndices.length > 0) {
          const chunkSlices = [];
          for (let i = 0; i < changedIndices.length; i += 6) {
            const sliceIndices = changedIndices.slice(i, i + 6);
            chunkSlices.push({
              indices: sliceIndices,
              refs: sliceIndices.map(idx => doc(db, 'companies', companyId, 'bundles', `${colName}_chunk_${idx}`))
            });
          }
          const batchResults = await runWithConcurrency(chunkSlices, 3, async (slice) => ({
            indices: slice.indices,
            snaps: await getDocsByRefs(slice.refs)
          }));
          for (const res of batchResults) {
            res.indices.forEach((chunkIdx, pos) => {
              const s = res.snaps[pos];
              chunksByIndex[chunkIdx] = (s && s.exists() && Array.isArray(s.data()?.list)) ? s.data().list : [];
            });
          }
        }

        fetchedChunkHashes = new Array(chunkCount);
        rawList = [];
        for (let i = 0; i < chunkCount; i++) {
          const chunkItems = Array.isArray(chunksByIndex[i]) ? chunksByIndex[i] : [];
          chunksByIndex[i] = chunkItems;
          fetchedChunkHashes[i] = serverChunkHashes && changedIndices.indexOf(i) === -1
            ? serverChunkHashes[i]
            : computeBundleChunkHash(JSON.stringify(chunkItems));
          for (let k = 0; k < chunkItems.length; k++) {
            rawList.push(chunkItems[k]);
          }
        }
        console.log(`[BundleSync] ⚡ Delta chunk sync [${colName}]: fetched ${changedIndices.length}/${chunkCount} chunks`);
        void setIdbChunkedBundle(companyId, colName, {
          version: Number(data.version || 1),
          chunkCount,
          chunkHashes: fetchedChunkHashes,
          chunks: chunksByIndex
        }).catch(console.warn);
      } else {
        rawList = data.list || data.items || [];
      }

      let list = filterBundleListForCompany(companyId, colName, rawList);

      // Auto-heal bundle document if duplicates were detected and pruned (non-chunked only)
      if (!data.isChunked && rawList.length > list.length) {
        console.log(`[BundleSync] 🧹 Auto-healing bundle for [${colName}] (pruned ${rawList.length - list.length} duplicates)`);
        const healVer = (Number(data.version) || 1) + 1;
        (canWriteBundle(companyId,colName) ? setDoc(bundleDocRef, {
          list: list,
          version: healVer,
          updatedAt: new Date().toISOString()
        }, { merge: true }) : Promise.resolve()).catch(console.warn);
      }

      // 🛡️ RECONCILIATION SAFETY NET:
      // If the bundle is empty (e.g. deleted previously), but the actual collection in Firestore
      // has documents (e.g. imported via Excel or batch-inserted without updating bundle),
      // automatically reconcile and recover from the collection (only once per empty state)!
      const reconciledFlagKey = `bundle_reconciled_${colName}_${companyId}`;
      if (data.isReset) {
        clearSyncedChunkHashes(companyId, colName);
        try {
          localStorage.setItem(reconciledFlagKey, 'true');
        } catch (e) {}
      }
      if (
        !data.isReset &&
        list.length === 0 &&
        localStorage.getItem(reconciledFlagKey) !== 'true' &&
        (colName === 'partners' || colName === 'products' || colName === 'warehouses' || colName === 'staffList')
      ) {
        try {
          localStorage.setItem(reconciledFlagKey, 'true');
          const colRef = collection(db, 'companies', companyId, colName);
          const colSnap = await getDocs(colRef);
          if (!colSnap.empty) {
            const rawColList = colSnap.docs.map(d => {
              const docData = d.data();
              return {
                ...docData,
                _docId: d.id,
                id: docData.id !== undefined && docData.id !== null ? docData.id : (isNaN(Number(d.id)) ? d.id : Number(d.id))
              };
            });
            const filteredColList = filterBundleListForCompany(companyId, colName, rawColList);
            if (filteredColList.length > 0) {
              console.log(`[BundleSync] 🔄 Reconciled empty bundle for [${colName}] with ${filteredColList.length} documents from Firestore!`);
              const nextVer = (Number(data.version) || 1) + 1;
              await (canWriteBundle(companyId,colName) ? setDoc(bundleDocRef, {
                list: filteredColList,
                version: nextVer,
                updatedAt: new Date().toISOString()
              }, { merge: true }) : Promise.resolve());

              const syncStateRef = doc(db, 'companies', companyId, 'metadata', 'syncState');
              await (canWriteBundle(companyId,colName) ? setDoc(syncStateRef, {
                [colName]: { version: nextVer, updatedAt: new Date().toISOString() }
              }, { merge: true }) : Promise.resolve());

              setLocalBundle(companyId, colName, filteredColList, nextVer);
              return filteredColList;
            }
          }
        } catch (reconcileErr) {
          console.warn(`[BundleSync] Reconcile error for ${colName}:`, reconcileErr);
        }
      } else if (list.length > 0) {
        localStorage.removeItem(reconciledFlagKey);
      }

      const version = Number(data.version || 1);
      if (data.isChunked && Array.isArray(fetchedChunkHashes)) {
        setSyncedChunkHashes(companyId, colName, {
          version,
          chunkCount: Number(data.chunkCount || 0),
          hashes: fetchedChunkHashes
        });
      } else {
        clearSyncedChunkHashes(companyId, colName);
      }
      try {
        localStorage.setItem(`bundle_chunks_${colName}_${companyId}`, String(data.isChunked ? Number(data.chunkCount || 0) : 0));
      } catch (e) {}
      setLocalBundle(companyId, colName, list, version, { skipFilter: true });
      recordFinancialCollectionSnapshot(companyId, colName, list, { triggerIncrementalUpdate: false });
      return list;
    }

    // Fallback: Check legacy collection if bundle does not exist yet
    const legacyColRef = collection(db, 'companies', companyId, colName);
    const legacySnap = await getDocs(legacyColRef);

    if (!legacySnap.empty) {
      const rawList = legacySnap.docs.map(d => {
        const docData = d.data();
        return {
          ...docData,
          _docId: d.id,
          id: docData.id !== undefined && docData.id !== null ? docData.id : (isNaN(Number(d.id)) ? d.id : Number(d.id))
        };
      });
      const list = filterBundleListForCompany(companyId, colName, rawList);
      // Save as bundle on Firestore for future 1-read lookups
      await (canWriteBundle(companyId,colName) ? setDoc(bundleDocRef, {
        list: list,
        version: 1,
        updatedAt: new Date().toISOString()
      }, { merge: true }) : Promise.resolve());

      // Initialize syncState
      const syncStateRef = doc(db, 'companies', companyId, 'metadata', 'syncState');
      await (canWriteBundle(companyId,colName) ? setDoc(syncStateRef, {
        [colName]: { version: 1, updatedAt: new Date().toISOString() }
      }, { merge: true }) : Promise.resolve());

      setLocalBundle(companyId, colName, list, 1);
      recordFinancialCollectionSnapshot(companyId, colName, list, { triggerIncrementalUpdate: false });
      try { localStorage.setItem(`bundle_chunks_${colName}_${companyId}`, '0'); } catch (e) {}
      return list;
    }

    setLocalBundle(companyId, colName, [], 0);
    try { localStorage.setItem(`bundle_chunks_${colName}_${companyId}`, '0'); } catch (e) {}
    return [];
  } catch (err) {
    console.error(`[BundleSync] Fetch error for ${colName}:`, err);
    return getLocalBundle(companyId, colName) || [];
  }
};

const preparedBundleItemCache = new WeakMap();

const normalizeDirtyIdSet = (dirtyIds) => {
  if (!dirtyIds) return null;
  if (dirtyIds instanceof Set) {
    if (dirtyIds.size === 0) return null;
    const set = new Set();
    dirtyIds.forEach(v => { if (v !== undefined && v !== null) set.add(String(v)); });
    return set.size > 0 ? set : null;
  }
  if (Array.isArray(dirtyIds)) {
    if (dirtyIds.length === 0) return null;
    const set = new Set();
    dirtyIds.forEach(v => { if (v !== undefined && v !== null) set.add(String(v)); });
    return set.size > 0 ? set : null;
  }
  return null;
};

export const prepareBundleWithMetrics = (companyId, colName, list, options = {}) => {
  const targetId = String(companyId);
  const dirtyIdSet = normalizeDirtyIdSet(options?.dirtyIds);
  const rawArr = Array.isArray(list) ? list : [];
  const cleanList = [];
  const itemSerialized = [];
  const itemBytes = [];
  let totalJsonBytes = 2; // '[' + ']'

  const requiresPreFilter = colName === 'partners' || colName === 'products' || colName === 'staffList';
  const candidateItems = requiresPreFilter
    ? filterBundleListForCompany(
        targetId,
        colName,
        rawArr
          .filter(item => {
            if (!item || typeof item !== 'object') return false;
            if (item.companyId && String(item.companyId) !== targetId) return false;
            const docIdStr = String(item._docId || '');
            const itemIdStr = String(item.id || '');
            if (targetId !== 'no1dmkr') {
              if (docIdStr.startsWith('no1dmkr_') || docIdStr.startsWith('rep_no1dmkr_') || itemIdStr.startsWith('rep_no1dmkr_')) {
                return false;
              }
              if (colName === 'staffList') {
                const uidLow = String(item.userId || '').toLowerCase().trim();
                const emailLow = String(item.email || item.linkedEmail || '').toLowerCase().trim();
                if (uidLow === 'windpino' && emailLow === 'windpino@naver.com') return false;
              }
            }
            return true;
          })
          .map(item => ({ ...item, companyId: targetId }))
      )
    : rawArr;

  const requiresName = colName === 'products' || colName === 'partners' || colName === 'warehouses' || colName === 'categories';

  for (let i = 0; i < candidateItems.length; i++) {
    const item = candidateItems[i];
    if (!item || typeof item !== 'object') continue;
    const rawIdStr = item.id !== undefined && item.id !== null ? String(item.id) : '';
    const isDirty = dirtyIdSet ? (dirtyIdSet.has(rawIdStr) || (item._docId && dirtyIdSet.has(String(item._docId)))) : false;

    if (!isDirty) {
      const cached = preparedBundleItemCache.get(item);
      if (cached && cached.targetId === targetId && cached.colName === colName) {
        if (cleanList.length > 0) totalJsonBytes += 1;
        cleanList.push(cached.safeItem);
        itemSerialized.push(cached.serialized);
        itemBytes.push(cached.bytes);
        totalJsonBytes += cached.bytes;
        continue;
      }
    }

    if (item.companyId && String(item.companyId) !== targetId) continue;
    const docIdStr = String(item._docId || '');
    if (targetId !== 'no1dmkr') {
      if (docIdStr.startsWith('no1dmkr_') || docIdStr.startsWith('rep_no1dmkr_') || rawIdStr.startsWith('rep_no1dmkr_')) {
        continue;
      }
      if (colName === 'staffList') {
        const uidLow = String(item.userId || '').toLowerCase().trim();
        const emailLow = String(item.email || item.linkedEmail || '').toLowerCase().trim();
        if (uidLow === 'windpino' && emailLow === 'windpino@naver.com') continue;
      }
    }
    if (targetId !== 'default' && docIdStr.startsWith('default_')) continue;
    if (item.partnerName === '남해낚시마트' || item.partnerName === '여수레저마켓' || item.name === '남해낚시마트' || item.name === '여수레저마켓') continue;
    if (item.productName === '동명 고급 크릴 1kg' || item.productName === '제주 각크릴 블록' || item.name === '동명 고급 크릴 1kg' || item.name === '제주 각크릴 블록') continue;
    if (requiresName && (!item.name || !String(item.name).trim())) continue;

    const clean = { ...item, companyId: targetId };
    if (colName !== 'staffList') {
      delete clean._docId;
    }
    const noSecrets = withoutSecrets(clean);
    let safeItem = sanitizeFirestoreValue(noSecrets);
    if (!safeItem) continue;
    let serialized = JSON.stringify(safeItem);
    let bytes = getUtf8ByteLength(serialized);
    if (bytes > 550000) {
      safeItem = sanitizeFirestoreValue(noSecrets, { stripLargeDataUri: true });
      if (!safeItem) continue;
      serialized = JSON.stringify(safeItem);
      bytes = getUtf8ByteLength(serialized);
    }

    const cacheEntry = { targetId, colName, safeItem, serialized, bytes };
    preparedBundleItemCache.set(item, cacheEntry);
    preparedBundleItemCache.set(safeItem, cacheEntry);

    if (cleanList.length > 0) totalJsonBytes += 1;
    cleanList.push(safeItem);
    itemSerialized.push(serialized);
    itemBytes.push(bytes);
    totalJsonBytes += bytes;
  }

  return { cleanList, itemSerialized, itemBytes, totalJsonBytes };
};

const prepareBundleCleanList = (companyId, colName, list, options = {}) => {
  return prepareBundleWithMetrics(companyId, colName, list, options).cleanList;
};

const writeChunksBatched = async (companyId, colName, chunks, nowIso, totalItems, onProgress, diffOptions = {}) => {
  const MAX_BATCH_WRITES = 6;
  const MAX_BATCH_BYTES = 1800000;
  const CONCURRENCY = 4;
  const { prevHashes = null, nextHashes = null, preSerializedChunks = null } = diffOptions || {};
  const batches = [];
  let currentEntries = [];
  let currentBytes = 0;
  let skippedChunks = 0;
  let skippedItems = 0;

  for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
    const chunkList = chunks[chunkIdx];
    if (
      Array.isArray(prevHashes) &&
      Array.isArray(nextHashes) &&
      prevHashes[chunkIdx] &&
      prevHashes[chunkIdx] === nextHashes[chunkIdx]
    ) {
      skippedChunks += 1;
      skippedItems += chunkList.length;
      continue;
    }
    const payload = { list: chunkList, updatedAt: nowIso };
    const entryBytes = preSerializedChunks?.[chunkIdx]
      ? (getUtf8ByteLength(preSerializedChunks[chunkIdx]) + 45)
      : getUtf8ByteLength(JSON.stringify(payload));
    if (
      currentEntries.length > 0 &&
      (currentEntries.length >= MAX_BATCH_WRITES || currentBytes + entryBytes > MAX_BATCH_BYTES)
    ) {
      batches.push(currentEntries);
      currentEntries = [];
      currentBytes = 0;
    }
    const chunkRef = doc(db, 'companies', companyId, 'bundles', `${colName}_chunk_${chunkIdx}`);
    currentEntries.push({ ref: chunkRef, data: payload, itemCount: chunkList.length });
    currentBytes += entryBytes;
  }
  if (currentEntries.length > 0) {
    batches.push(currentEntries);
  }

  let uploadedChunks = skippedChunks;
  let uploadedItems = skippedItems;
  if (batches.length === 0) {
    if (typeof onProgress === 'function') {
      onProgress({
        uploadedChunks: chunks.length,
        totalChunks: chunks.length,
        uploadedItems: totalItems,
        totalItems
      });
    }
    return { uploadedChunks: 0, skippedChunks, totalChunks: chunks.length };
  }

  for (let i = 0; i < batches.length; i += CONCURRENCY) {
    const group = batches.slice(i, i + CONCURRENCY);
    await Promise.all(
      group.map((batchEntries) =>
        writeWithRetry(() => writeDocsBatch(batchEntries.map(({ ref, data }) => ({ ref, data }))))
      )
    );
    for (const batchEntries of group) {
      uploadedChunks += batchEntries.length;
      uploadedItems += batchEntries.reduce((sum, e) => sum + e.itemCount, 0);
    }
    if (typeof onProgress === 'function') {
      onProgress({
        uploadedChunks: Math.min(chunks.length, uploadedChunks),
        totalChunks: chunks.length,
        uploadedItems,
        totalItems
      });
    }
  }
  return { uploadedChunks: uploadedChunks - skippedChunks, skippedChunks, totalChunks: chunks.length };
};

/**
 * Save whole list as bundle in a single write operation (Write count: 1 or batched chunks)
 * Automatically chunks datasets that exceed ~700KB (Firestore 1MB limit safe).
 */
export const saveBundle = async (companyId, colName, list, options = {}) => {
  if (!canWriteBundle(companyId,colName)) throw new Error('해당 번들 쓰기 권한이 없습니다.');
  if (!companyId || companyId === 'default' || companyId === 'default_company' || !db) return null;
  try {
    const { cleanList, itemSerialized, itemBytes, totalJsonBytes } = prepareBundleWithMetrics(
      companyId,
      colName,
      list,
      { dirtyIds: options?.dirtyIds }
    );

    const curLocalVer = getLocalVersion(companyId, colName);
    const nextVer = Math.max(curLocalVer + 1, Math.floor(Date.now() / 1000));
    const nowIso = new Date().toISOString();
    const bundleDocRef = doc(db, 'companies', companyId, 'bundles', colName);
    const jsonBytes = totalJsonBytes;
    let jsonStr = '';

    const isEmptyList = cleanList.length === 0;
    const chunkCountKey = `bundle_chunks_${colName}_${companyId}`;
    const cachedOldChunks = localStorage.getItem(chunkCountKey);
    let oldChunkCount = cachedOldChunks !== null ? Number(cachedOldChunks) || 0 : 0;
    if (cachedOldChunks === null) {
      try {
        const oldSnap = await getDoc(bundleDocRef);
        if (oldSnap.exists() && oldSnap.data()?.isChunked) {
          oldChunkCount = Number(oldSnap.data().chunkCount) || 0;
        }
      } catch (e) {}
    }

    // 서버 tenantWrite(800KB UTF-8) 및 Firestore 프로토버프 1MiB 문서 한도를 안전하게 준수하기 위해 UTF-8 바이트 기준으로 청크 분할
    const MAX_CHUNK_BYTES = 450000;
    const MAX_ITEMS_PER_CHUNK = 1000;
    let chunkCount = 0;
    let writtenChunks = 0;
    let skippedChunks = 0;
    let firestoreWrites = 0;

    if (jsonBytes > MAX_CHUNK_BYTES || cleanList.length > MAX_ITEMS_PER_CHUNK) {
      const chunks = [];
      const preSerializedChunks = [];
      const chunkByteSizes = [];
      let currentChunk = [];
      let currentSerialized = [];
      let currentChunkBytes = 2;
      for (let i = 0; i < cleanList.length; i++) {
        const item = cleanList[i];
        const ser = itemSerialized[i];
        const iBytes = itemBytes[i] + 1;
        if (currentChunk.length > 0 && (currentChunkBytes + iBytes > MAX_CHUNK_BYTES || currentChunk.length >= MAX_ITEMS_PER_CHUNK)) {
          chunks.push(currentChunk);
          preSerializedChunks.push('[' + currentSerialized.join(',') + ']');
          chunkByteSizes.push(currentChunkBytes);
          currentChunk = [];
          currentSerialized = [];
          currentChunkBytes = 2;
        }
        currentChunk.push(item);
        currentSerialized.push(ser);
        currentChunkBytes += iBytes;
      }
      if (currentChunk.length > 0) {
        chunks.push(currentChunk);
        preSerializedChunks.push('[' + currentSerialized.join(',') + ']');
        chunkByteSizes.push(currentChunkBytes);
      }
      chunkCount = chunks.length;

      const nextHashes = preSerializedChunks.map(computeBundleChunkHash);
      const prevHashState = getSyncedChunkHashes(companyId, colName);
      const prevHashes = (
        !options?.forceFullUpload &&
        prevHashState &&
        Number(prevHashState.version) === Number(curLocalVer) &&
        Number(prevHashState.chunkCount) === Number(oldChunkCount) &&
        Array.isArray(prevHashState.hashes)
      ) ? prevHashState.hashes : null;

      const syncStateRef = doc(db, 'companies', companyId, 'metadata', 'syncState');
      const dirtyChunkEntries = [];
      let dirtyBytes = 0;
      for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
        if (prevHashes && prevHashes[chunkIdx] && prevHashes[chunkIdx] === nextHashes[chunkIdx]) {
          continue;
        }
        const entryBytes = (chunkByteSizes[chunkIdx] || 0) + 45;
        dirtyChunkEntries.push({
          ref: doc(db, 'companies', companyId, 'bundles', `${colName}_chunk_${chunkIdx}`),
          data: { list: chunks[chunkIdx], updatedAt: nowIso },
          itemCount: chunks[chunkIdx].length
        });
        dirtyBytes += entryBytes;
      }

      const masterBundleEntry = {
        ref: bundleDocRef,
        data: {
          isChunked: true,
          isReset: false,
          chunkCount: chunks.length,
          chunkSize: MAX_ITEMS_PER_CHUNK,
          chunkHashes: nextHashes,
          totalItems: cleanList.length,
          version: nextVer,
          updatedAt: nowIso
        }
      };
      const syncStateEntry = {
        ref: syncStateRef,
        data: { [colName]: { version: nextVer, updatedAt: nowIso, isReset: false } },
        options: { merge: true }
      };

      // 1-RTT Atomic Fast Path
      if (oldChunkCount <= chunks.length && dirtyChunkEntries.length <= 8 && (dirtyBytes + 1024) <= 1800000) {
        await writeWithRetry(() => writeDocsBatch([
          ...dirtyChunkEntries.map(({ ref, data }) => ({ ref, data })),
          masterBundleEntry,
          syncStateEntry
        ]));
        writtenChunks = dirtyChunkEntries.length;
        skippedChunks = chunks.length - dirtyChunkEntries.length;
        firestoreWrites = dirtyChunkEntries.length + 2;
        if (typeof options?.onProgress === 'function') {
          options.onProgress({
            uploadedChunks: chunks.length,
            totalChunks: chunks.length,
            uploadedItems: cleanList.length,
            totalItems: cleanList.length
          });
        }
      } else {
        const batchResult = await writeChunksBatched(companyId, colName, chunks, nowIso, cleanList.length, options?.onProgress, {
          prevHashes,
          nextHashes,
          preSerializedChunks
        });
        writtenChunks = batchResult?.uploadedChunks || 0;
        skippedChunks = batchResult?.skippedChunks || 0;

        // Delete surplus chunks if new chunk count is smaller
        let deletedSurplusCount = 0;
        if (oldChunkCount > chunks.length) {
          const delPromises = [];
          for (let i = chunks.length; i < oldChunkCount; i++) {
            delPromises.push(deleteDoc(doc(db, 'companies', companyId, 'bundles', `${colName}_chunk_${i}`)));
          }
          deletedSurplusCount = delPromises.length;
          await Promise.all(delPromises).catch(console.warn);
        }

        // Commit master index document + syncState metadata together in ONE atomic batch transaction
        await writeWithRetry(() => writeDocsBatch([masterBundleEntry, syncStateEntry]));
        firestoreWrites = writtenChunks + 2 + deletedSurplusCount;
      }
      setSyncedChunkHashes(companyId, colName, {
        version: nextVer,
        chunkCount: chunks.length,
        hashes: nextHashes
      });
      void setIdbChunkedBundle(companyId, colName, {
        version: nextVer,
        chunkCount: chunks.length,
        chunkHashes: nextHashes,
        chunks
      }).catch(console.warn);
      try { localStorage.setItem(chunkCountKey, String(chunks.length)); } catch (e) {}
    } else {
      jsonStr = '[' + itemSerialized.join(',') + ']';
      // Prune old chunks if shrinking from chunked to non-chunked (or empty)
      if (oldChunkCount > 0) {
        const delPromises = [];
        for (let i = 0; i < oldChunkCount; i++) {
          delPromises.push(deleteDoc(doc(db, 'companies', companyId, 'bundles', `${colName}_chunk_${i}`)));
        }
        await Promise.all(delPromises).catch(console.warn);
      }

      // 1. Commit Bundle Document + Live syncState Metadata in ONE atomic batch transaction
      const syncStateRef = doc(db, 'companies', companyId, 'metadata', 'syncState');
      await writeWithRetry(() => writeDocsBatch([
        {
          ref: bundleDocRef,
          data: {
            list: cleanList,
            isChunked: false,
            chunkCount: 0,
            isReset: isEmptyList,
            version: nextVer,
            updatedAt: nowIso
          }
        },
        {
          ref: syncStateRef,
          data: { [colName]: { version: nextVer, updatedAt: nowIso, isReset: isEmptyList } },
          options: { merge: true }
        }
      ]));
      clearSyncedChunkHashes(companyId, colName);
      void removeIdbChunkedBundle(companyId, colName).catch(() => {});
      firestoreWrites = 2;
      try { localStorage.setItem(chunkCountKey, '0'); } catch (e) {}
      if (typeof options?.onProgress === 'function') {
        options.onProgress({
          uploadedChunks: 1,
          totalChunks: 1,
          uploadedItems: cleanList.length,
          totalItems: cleanList.length
        });
      }
    }

    // 2. Update local cache without re-filtering or re-serializing (IndexedDB write is non-blocking)
    try {
      localStorage.removeItem(`bundle_reconciled_${colName}_${companyId}`);
    } catch (e) {}
    const storeInIdb = !isEmptyList && (colName === 'salesInvoices' || jsonBytes >= 2000000);
    setLocalBundle(companyId, colName, cleanList, nextVer, {
      skipFilter: true,
      preSerialized: jsonStr || undefined,
      skipIdbWrite: storeInIdb || isEmptyList
    });
    recordFinancialCollectionSnapshot(companyId, colName, cleanList, { triggerIncrementalUpdate: true });
    if (isEmptyList) {
      await removeIdbBundle(companyId, colName);
    } else if (storeInIdb) {
      void setIdbBundle(companyId, colName, cleanList).catch(console.warn);
    }
    return {
      version: nextVer,
      count: cleanList.length,
      totalItems: cleanList.length,
      chunkCount,
      writtenChunks,
      skippedChunks,
      firestoreWrites
    };
  } catch (err) {
    console.error(`[BundleSync] Error saving bundle ${colName}:`, err);
    throw err;
  }
};

/**
 * Single-RPC atomic fast-path for order loading (상차/상차취소):
 * Commits `settings/inventory`, `bundles/inventoryTransferHistory`, `bundles/salesOrders`,
 * and `metadata/syncState` in ONE `writeDocsBatch` transaction when payloads fit non-chunked limits.
 * Returns `{ batched: true, versions }` when committed via fast path, or `{ batched: false }`
 * when the caller should fall back to individual `syncSettingDocSafe` + `saveBundle` calls.
 */
export const saveOrderLoadingAtomicBatch = async (companyId, { inventory, inventoryTransferHistory, salesOrders } = {}) => {
  if (!companyId || companyId === 'default' || companyId === 'default_company' || !db) {
    return { batched: false };
  }
  const bundleInputs = [
    ['inventoryTransferHistory', inventoryTransferHistory],
    ['salesOrders', salesOrders]
  ].filter(([, list]) => list !== undefined);

  for (const [colName] of bundleInputs) {
    if (!canWriteBundle(companyId, colName)) {
      throw new Error('해당 번들 쓰기 권한이 없습니다.');
    }
  }
  if (bundleInputs.length === 0 && inventory === undefined) {
    return { batched: false };
  }

  const MAX_CHUNK_BYTES = 450000;
  const MAX_ITEMS_PER_CHUNK = 1000;
  const MAX_SINGLE_DOC_BYTES = 750000;
  const MAX_TOTAL_BATCH_BYTES = 2200000;
  const nowIso = new Date().toISOString();
  const baseVer = Math.floor(Date.now() / 1000);

  let totalBytes = 0;
  const writes = [];
  const preparedBundles = [];
  const syncStatePatch = {};
  const versions = {};

  if (inventory !== undefined) {
    const cleanInv = sanitizeFirestoreValue({ value: inventory });
    const invBytes = getUtf8ByteLength(JSON.stringify(cleanInv));
    if (invBytes > MAX_SINGLE_DOC_BYTES) {
      return { batched: false };
    }
    totalBytes += invBytes;
    writes.push({
      ref: doc(db, 'companies', companyId, 'settings', 'inventory'),
      data: cleanInv
    });
  }

  for (const [colName, rawList] of bundleInputs) {
    const chunkCountKey = `bundle_chunks_${colName}_${companyId}`;
    const cachedChunks = typeof localStorage !== 'undefined' ? localStorage.getItem(chunkCountKey) : null;
    if (cachedChunks !== '0') {
      return { batched: false };
    }

    const cleanList = prepareBundleCleanList(companyId, colName, rawList);
    if (cleanList.length > MAX_ITEMS_PER_CHUNK) {
      return { batched: false };
    }
    const jsonStr = JSON.stringify(cleanList);
    const jsonBytes = getUtf8ByteLength(jsonStr);
    if (jsonBytes > MAX_CHUNK_BYTES) {
      return { batched: false };
    }

    const nextVer = Math.max(getLocalVersion(companyId, colName) + 1, baseVer);
    const isEmptyList = cleanList.length === 0;
    const bundlePayload = {
      list: cleanList,
      isChunked: false,
      chunkCount: 0,
      isReset: isEmptyList,
      version: nextVer,
      updatedAt: nowIso
    };
    const payloadBytes = getUtf8ByteLength(JSON.stringify(bundlePayload));
    if (payloadBytes > MAX_SINGLE_DOC_BYTES) {
      return { batched: false };
    }
    totalBytes += payloadBytes;
    if (totalBytes > MAX_TOTAL_BATCH_BYTES) {
      return { batched: false };
    }

    writes.push({
      ref: doc(db, 'companies', companyId, 'bundles', colName),
      data: bundlePayload
    });
    syncStatePatch[colName] = { version: nextVer, updatedAt: nowIso, isReset: isEmptyList };
    versions[colName] = nextVer;
    preparedBundles.push({ colName, cleanList, nextVer, isEmptyList, chunkCountKey, jsonStr });
  }

  if (Object.keys(syncStatePatch).length > 0) {
    const syncBytes = getUtf8ByteLength(JSON.stringify(syncStatePatch));
    if (totalBytes + syncBytes > MAX_TOTAL_BATCH_BYTES) {
      return { batched: false };
    }
    writes.push({
      ref: doc(db, 'companies', companyId, 'metadata', 'syncState'),
      data: syncStatePatch,
      options: { merge: true }
    });
  }

  if (writes.length > 10) {
    return { batched: false };
  }

  try {
    await writeWithRetry(() => writeDocsBatch(writes));
  } catch (err) {
    if (inventory !== undefined && isSettingsPathRejectedError(err)) {
      return { batched: false };
    }
    throw err;
  }

  for (const { colName, cleanList, nextVer, isEmptyList, chunkCountKey, jsonStr } of preparedBundles) {
    try {
      localStorage.setItem(chunkCountKey, '0');
      localStorage.removeItem(`bundle_reconciled_${colName}_${companyId}`);
    } catch (e) {}
    setLocalBundle(companyId, colName, cleanList, nextVer, {
      skipFilter: true,
      preSerialized: jsonStr,
      skipIdbWrite: isEmptyList
    });
    recordFinancialCollectionSnapshot(companyId, colName, cleanList, { triggerIncrementalUpdate: true });
    if (isEmptyList) {
      await removeIdbBundle(companyId, colName);
    }
  }

  return { batched: true, versions };
};

/**
 * Multi-bundle optimized invoice save helper:
 * Combines `settings/inventory` + all non-chunked bundles + `metadata/syncState` into ONE
 * `writeDocsBatch` RPC, while running any chunked/large bundles via 1-RTT dirty-chunk `saveBundle`
 * in parallel.
 */
export const saveInvoiceBundlesOptimized = async (
  companyId,
  { inventory, bundles = [], onInventoryFallback } = {}
) => {
  if (!companyId || companyId === 'default' || companyId === 'default_company' || !db) {
    return { batched: false, fallbackCount: 0 };
  }
  const MAX_CHUNK_BYTES = 450000;
  const MAX_ITEMS_PER_CHUNK = 1000;
  const MAX_SINGLE_DOC_BYTES = 750000;
  const MAX_TOTAL_BATCH_BYTES = 2000000;
  const MAX_BATCH_BUNDLE_SLOTS = 9;
  const nowIso = new Date().toISOString();
  const baseVer = Math.floor(Date.now() / 1000);

  const validBundles = (Array.isArray(bundles) ? bundles : []).filter(b => b && b.colName && Array.isArray(b.list));
  const batchedEntries = [];
  const fallbackBundles = [];
  const syncStatePatch = {};
  const writes = [];
  let totalBytes = 0;

  let invWriteEntry = null;
  let invNeedsFallback = false;
  if (inventory !== undefined) {
    const cleanInv = sanitizeFirestoreValue({ value: inventory });
    const invBytes = getUtf8ByteLength(JSON.stringify(cleanInv));
    if (invBytes <= MAX_SINGLE_DOC_BYTES) {
      invWriteEntry = {
        ref: doc(db, 'companies', companyId, 'settings', 'inventory'),
        data: cleanInv
      };
      writes.push(invWriteEntry);
      totalBytes += invBytes;
    } else {
      invNeedsFallback = true;
    }
  }

  for (const b of validBundles) {
    const { colName, list, dirtyIds, optional = false } = b;
    if (!canWriteBundle(companyId, colName)) {
      if (optional) continue;
      throw new Error('해당 번들 쓰기 권한이 없습니다.');
    }
    const chunkCountKey = `bundle_chunks_${colName}_${companyId}`;
    const cachedChunks = typeof localStorage !== 'undefined' ? localStorage.getItem(chunkCountKey) : null;
    if (cachedChunks !== '0') {
      fallbackBundles.push(b);
      continue;
    }

    const { cleanList, itemSerialized, totalJsonBytes } = prepareBundleWithMetrics(companyId, colName, list, { dirtyIds });
    if (
      cleanList.length > MAX_ITEMS_PER_CHUNK ||
      totalJsonBytes > MAX_CHUNK_BYTES ||
      writes.length >= MAX_BATCH_BUNDLE_SLOTS ||
      (totalBytes + totalJsonBytes + 256) > MAX_TOTAL_BATCH_BYTES
    ) {
      fallbackBundles.push(b);
      continue;
    }

    const nextVer = Math.max(getLocalVersion(companyId, colName), baseVer) + 1;
    const isEmptyList = cleanList.length === 0;
    const jsonStr = '[' + itemSerialized.join(',') + ']';
    const bundlePayload = {
      list: cleanList,
      isChunked: false,
      chunkCount: 0,
      isReset: isEmptyList,
      version: nextVer,
      updatedAt: nowIso
    };
    writes.push({
      ref: doc(db, 'companies', companyId, 'bundles', colName),
      data: bundlePayload
    });
    syncStatePatch[colName] = { version: nextVer, updatedAt: nowIso, isReset: isEmptyList };
    totalBytes += totalJsonBytes + 256;
    batchedEntries.push({ colName, cleanList, jsonStr, nextVer, isEmptyList, chunkCountKey, jsonBytes: totalJsonBytes });
  }

  if (Object.keys(syncStatePatch).length > 0) {
    writes.push({
      ref: doc(db, 'companies', companyId, 'metadata', 'syncState'),
      data: syncStatePatch,
      options: { merge: true }
    });
  }

  const jobs = [];
  if (writes.length > 0) {
    const commitBatch = async () => {
      try {
        await writeWithRetry(() => writeDocsBatch(writes));
      } catch (err) {
        if (invWriteEntry && isSettingsPathRejectedError(err)) {
          const writesWithoutInv = writes.filter(w => w !== invWriteEntry);
          if (writesWithoutInv.length > 0) {
            await writeWithRetry(() => writeDocsBatch(writesWithoutInv));
          }
          if (typeof onInventoryFallback === 'function') {
            await onInventoryFallback(inventory);
          }
        } else {
          throw err;
        }
      }
      for (const entry of batchedEntries) {
        const { colName, cleanList, jsonStr, nextVer, isEmptyList, chunkCountKey, jsonBytes } = entry;
        try {
          localStorage.setItem(chunkCountKey, '0');
          localStorage.removeItem(`bundle_reconciled_${colName}_${companyId}`);
        } catch (e) {}
        const storeInIdb = !isEmptyList && (colName === 'salesInvoices' || jsonBytes >= 2000000);
        setLocalBundle(companyId, colName, cleanList, nextVer, {
          skipFilter: true,
          preSerialized: jsonStr,
          skipIdbWrite: storeInIdb || isEmptyList
        });
        recordFinancialCollectionSnapshot(companyId, colName, cleanList, { triggerIncrementalUpdate: true });
        if (isEmptyList) {
          void removeIdbBundle(companyId, colName).catch(console.warn);
        } else if (storeInIdb) {
          void setIdbBundle(companyId, colName, cleanList).catch(console.warn);
        }
      }
    };
    jobs.push(commitBatch());
  }

  if (invNeedsFallback && typeof onInventoryFallback === 'function') {
    jobs.push(onInventoryFallback(inventory));
  }

  for (const fb of fallbackBundles) {
    const p = saveBundle(companyId, fb.colName, fb.list, { dirtyIds: fb.dirtyIds });
    jobs.push(fb.optional ? p.catch(console.warn) : p);
  }

  await Promise.all(jobs);
  return { batched: batchedEntries.length > 0 || Boolean(invWriteEntry), batchedCount: batchedEntries.length, fallbackCount: fallbackBundles.length };
};

/**
 * Upsert or Delete a single item inside the bundle (Write count: 1)
 */
export const saveBundleItem = async (companyId, colName, item, action = 'upsert') => {
  if (!companyId || companyId === 'default' || companyId === 'default_company') return;
  const currentList = getLocalBundle(companyId, colName) || [];
  let nextList = [];

  const targetId = String(companyId);
  const itemId = item.id || item._docId || item.userId || item.name;

  if (action === 'delete') {
    nextList = currentList.filter(existing => {
      const exId = existing.id || existing._docId || existing.userId || existing.name;
      return String(exId) !== String(itemId);
    });
  } else {
    // Upsert (Add or Update)
    const stampedItem = { ...item, companyId: targetId, updatedAt: new Date().toISOString() };
    let found = false;
    nextList = currentList.map(existing => {
      const exId = existing.id || existing._docId || existing.userId || existing.name;
      if (String(exId) === String(itemId)) {
        found = true;
        return { ...existing, ...stampedItem };
      }
      return existing;
    });

    if (!found) {
      nextList.push(stampedItem);
    }
  }

  await saveBundle(companyId, colName, nextList);
  return nextList;
};

/**
 * One-time Bundle Sync (새로고침 또는 창을 열 때 1회 호출):
 * Reads syncState metadata document once, checks version difference, and fetches only updated bundles.
 * Zero background snapshot listeners!
 */
export const syncBundlesOnce = async (
  companyId,
  onBundleChange,
  targetCollections = BUNDLE_COLLECTIONS,
  onlyIfOutdated = false,
  prefetchedSyncStateSnap = null
) => {
  if (!companyId || !db) return;
  targetCollections=(targetCollections||BUNDLE_COLLECTIONS).filter(col=>canReadBundle(companyId,col));
  try {
    const syncStateRef = doc(db, 'companies', companyId, 'metadata', 'syncState');
    const snapshot = prefetchedSyncStateSnap || await getDoc(syncStateRef);

    const prefetchBundleSnaps = async (cols) => {
      const snapMap = new Map();
      if (!Array.isArray(cols) || cols.length === 0) return snapMap;
      const slices = [];
      for (let offset = 0; offset < cols.length; offset += 20) {
        slices.push(cols.slice(offset, offset + 20));
      }
      const batchSnapsList = await runWithConcurrency(slices, 2, async (slice) => {
        const refs = slice.map(colName => doc(db, 'companies', companyId, 'bundles', colName));
        const snaps = await getDocsByRefs(refs);
        return { slice, snaps };
      });
      for (const { slice, snaps } of batchSnapsList) {
        slice.forEach((colName, idx) => {
          if (snaps[idx]) snapMap.set(colName, snaps[idx]);
        });
      }
      return snapMap;
    };

    if (!snapshot.exists()) {
      if (onlyIfOutdated) return;
      const prefetched = await prefetchBundleSnaps(targetCollections);
      await runWithConcurrency(targetCollections, 6, async (colName) => {
        const list = await fetchBundle(companyId, colName, prefetched.get(colName) || null);
        if (onBundleChange) onBundleChange(colName, list);
      });
      return;
    }

    const syncData = snapshot.data() || {};
    const colsToCheck = targetCollections || BUNDLE_COLLECTIONS;

    // Pre-identify all outdated/missing collections and fetch them in ONE batched RPC
    const colsNeedingFetch = colsToCheck.filter((colName) => {
      const serverColState = syncData[colName];
      const localVer = getLocalVersion(companyId, colName);
      if (!serverColState) {
        return !(onlyIfOutdated && localVer > 0);
      }
      const serverVer = Number(serverColState.version || 0);
      if (serverColState.isReset === true) return true;
      if (onlyIfOutdated && localVer >= serverVer && localVer > 0) return false;
      return serverVer > localVer || localVer === 0;
    });
    const prefetched = await prefetchBundleSnaps(colsNeedingFetch);

    await runWithConcurrency(colsToCheck, 6, async (colName) => {
      const serverColState = syncData[colName];
      const localVer = getLocalVersion(companyId, colName);

      if (!serverColState) {
        if (onlyIfOutdated && localVer > 0) return;
        const list = await fetchBundle(companyId, colName, prefetched.get(colName) || null);
        if (list && list.length > 0) {
          if (onBundleChange) onBundleChange(colName, list);
        } else {
          const localList = getLocalBundle(companyId, colName);
          if (localList && localList.length > 0) {
            console.log(`[BundleSync] 🛡️ Server metadata missing for [${colName}] but local has ${localList.length} items. Healing server bundle...`);
            saveBundle(companyId, colName, localList).catch(console.warn);
            if (onBundleChange) onBundleChange(colName, localList);
          } else if (onBundleChange) {
            onBundleChange(colName, []);
          }
        }
        return;
      }

      const serverVer = Number(serverColState.version || 0);

      // If memory state is already hydrated and server version hasn't changed, skip re-parsing local storage / IDB
      if (onlyIfOutdated && localVer >= serverVer && localVer > 0) {
        return;
      }

      // Explicit reset guard (runs BEFORE special collection handling such as salesInvoices)
      if (serverColState.isReset === true) {
        try {
          localStorage.setItem(`bundle_reconciled_${colName}_${companyId}`, 'true');
        } catch (e) {}
        const bundleList = await fetchBundle(companyId, colName, prefetched.get(colName) || null);
        if (bundleList && bundleList.length > 0) {
          console.log(`[BundleSync] 🛡️ Bundle [${colName}] has ${bundleList.length} items despite isReset in syncState. Auto-healing syncState...`);
          const healVer = Math.max(serverVer, Math.floor(Date.now() / 1000)) + 1;
          setDoc(syncStateRef, {
            [colName]: { version: healVer, updatedAt: new Date().toISOString(), isReset: false }
          }, { merge: true }).catch(console.warn);
          try {
            localStorage.removeItem(`bundle_reconciled_${colName}_${companyId}`);
          } catch (e) {}
          setLocalBundle(companyId, colName, bundleList, healVer);
          if (onBundleChange) onBundleChange(colName, bundleList);
        } else {
          await removeIdbBundle(companyId, colName);
          setLocalBundle(companyId, colName, [], serverVer);
          if (onBundleChange) onBundleChange(colName, []);
        }
        return;
      }

      // Special handling for large collections (e.g. salesInvoices) stored in IndexedDB:
      if (colName === 'salesInvoices') {
        const idbList = await getIdbBundle(companyId, colName);
        if (idbList && Array.isArray(idbList) && localVer >= serverVer && serverVer > 0) {
          console.log(`[BundleSync] ⚡ Loaded ${idbList.length} items from IndexedDB for [${colName}]`);
          recordFinancialCollectionSnapshot(companyId, colName, idbList, { triggerIncrementalUpdate: false });
          if (onBundleChange) onBundleChange(colName, idbList);
          return;
        } else {
          console.log(`[BundleSync] 🔄 Syncing chunked bundle from Firestore for [${colName}] (Local v${localVer} -> Server v${serverVer})...`);
          const updatedList = await fetchBundle(companyId, colName, prefetched.get(colName) || null);
          if (onBundleChange) onBundleChange(colName, updatedList);
          return;
        }
      }

      // Only fetch from Firestore if local version is outdated or not present!
      if (serverVer > localVer || localVer === 0) {
        console.log(`[BundleSync] 🔄 Syncing outdated bundle [${colName}] (Local v${localVer} -> Server v${serverVer})`);
        const updatedList = await fetchBundle(companyId, colName, prefetched.get(colName) || null);
        if (updatedList && updatedList.length > 0) {
          if (onBundleChange) onBundleChange(colName, updatedList);
        } else {
          const localList = getLocalBundle(companyId, colName);
          if (localList && localList.length > 0 && serverColState?.isReset !== true) {
            console.log(`[BundleSync] 🛡️ Server returned empty for [${colName}] but local has ${localList.length} items. Healing server bundle...`);
            saveBundle(companyId, colName, localList).catch(console.warn);
            if (onBundleChange) onBundleChange(colName, localList);
          } else if (onBundleChange) {
            onBundleChange(colName, []);
          }
        }
      } else {
        const localList = getLocalBundle(companyId, colName);
        if (localList !== null && onBundleChange) {
          const reconciledFlagKey = `bundle_reconciled_${colName}_${companyId}`;
          if (
            localList.length === 0 &&
            localStorage.getItem(reconciledFlagKey) !== 'true'
          ) {
            const updatedList = await fetchBundle(companyId, colName);
            if (onBundleChange) onBundleChange(colName, updatedList);
          } else {
            recordFinancialCollectionSnapshot(companyId, colName, localList, { triggerIncrementalUpdate: false });
            onBundleChange(colName, localList);
          }
        } else {
          const idbList = (localVer >= serverVer && serverVer > 0) ? await getIdbBundle(companyId, colName) : null;
          if (idbList && Array.isArray(idbList)) {
            recordFinancialCollectionSnapshot(companyId, colName, idbList, { triggerIncrementalUpdate: false });
            if (onBundleChange) onBundleChange(colName, idbList);
          } else {
            const updatedList = await fetchBundle(companyId, colName);
            if (onBundleChange) onBundleChange(colName, updatedList);
          }
        }
      }
    });
  } catch (err) {
    console.warn('[BundleSync] syncBundlesOnce error:', err?.message || err);
  }
};

/**
 * Backward-compatibility wrapper (no-op unsubscribe, single fetch)
 */
export const listenBundleSyncState = (companyId, onBundleChange) => {
  // Trigger single-time sync without background listener
  syncBundlesOnce(companyId, onBundleChange);
  return () => {};
};

/**
 * Completely clear all bundle documents, chunk documents, IndexedDB, and syncState from Firestore and localStorage
 * Zero-read fast batch execution (under 0.5s)
 */
export const clearAllBundles = async (companyId, preservedStaffList = [], options = {}) => {
  if (!companyId || !db) return;
  const strict = options?.strict === true;
  try {
    const allCols = Array.from(new Set([...BUNDLE_COLLECTIONS, 'quotations', 'operations']));
    const nowIso = new Date().toISOString();
    const resetVer = Math.floor(Date.now() / 1000) + 100;

    // 1. Inspect existing master bundle documents via tenant-authorized batched refs (never forbidden collection-level getDocs on bundles)
    const chunkRefsToDelete = [];
    for (let i = 0; i < allCols.length; i += 12) {
      const slice = allCols.slice(i, i + 12);
      const refs = slice.map((colName) => doc(db, 'companies', companyId, 'bundles', colName));
      try {
        const snaps = await getDocsByRefs(refs);
        slice.forEach((colName, idx) => {
          const snap = snaps[idx];
          const data = snap?.exists?.() ? snap.data() : null;
          let count = data?.isChunked ? Number(data.chunkCount || 0) : 0;
          if (!count && typeof localStorage !== 'undefined') {
            count = Number(localStorage.getItem(`bundle_chunks_${colName}_${companyId}`) || 0);
          }
          for (let c = 0; c < count; c += 1) {
            chunkRefsToDelete.push(doc(db, 'companies', companyId, 'bundles', `${colName}_chunk_${c}`));
          }
        });
      } catch (e) {
        if (strict) throw e;
        console.warn('[BundleSync] Error reading bundle metadata for clearAllBundles:', e);
      }
    }

    // 2. Delete known chunk documents through tenantDelete (explicitly allows bundles/*_chunk_\d+)
    const cachedSummaryMonths = listCachedMonthlySummaryMonths(companyId);
    cachedSummaryMonths.forEach((m) => {
      const summaryDocId = getMonthlySummaryDocId(m);
      if (summaryDocId) {
        chunkRefsToDelete.push(doc(db, 'companies', companyId, 'bundles', summaryDocId));
      }
    });
    if (chunkRefsToDelete.length > 0) {
      await runWithConcurrency(chunkRefsToDelete, 6, async (ref) => {
        try {
          await deleteDoc(ref);
        } catch (err) {
          if (strict) throw err;
          console.warn('[BundleSync] Chunk delete warning:', err);
        }
      });
    }

    // 3. Overwrite all master bundle documents via tenant-authorized writeDocsBatch (max 10 per call)
    const masterWrites = allCols.map((colName) => {
      const targetList = (colName === 'staffList' && Array.isArray(preservedStaffList)) ? preservedStaffList : [];
      const isReset = targetList.length === 0;
      return {
        ref: doc(db, 'companies', companyId, 'bundles', colName),
        data: {
          list: targetList,
          isChunked: false,
          chunkCount: 0,
          totalItems: targetList.length,
          isReset,
          version: resetVer,
          updatedAt: nowIso
        },
        merge: false
      };
    });

    for (let i = 0; i < masterWrites.length; i += 10) {
      try {
        await writeDocsBatch(masterWrites.slice(i, i + 10));
      } catch (err) {
        if (strict) throw err;
        console.warn('[BundleSync] Master bundle batch write warning:', err);
      }
    }

    // 4. Update syncState metadata via tenant-authorized setDoc
    const nextSyncState = {};
    allCols.forEach((colName) => {
      const targetList = (colName === 'staffList' && Array.isArray(preservedStaffList)) ? preservedStaffList : [];
      nextSyncState[colName] = { version: resetVer, isReset: targetList.length === 0, updatedAt: nowIso };
    });
    const syncStateRef = doc(db, 'companies', companyId, 'metadata', 'syncState');
    try {
      await setDoc(syncStateRef, nextSyncState);
    } catch (err) {
      if (strict) throw err;
      console.warn('[BundleSync] syncState update warning:', err);
    }

    // 5. Clear localStorage, chunk hash caches, and IndexedDB cache
    allCols.forEach((colName) => {
      clearSyncedChunkHashes(companyId, colName);
      const targetList = (colName === 'staffList' && Array.isArray(preservedStaffList)) ? preservedStaffList : [];
      try {
        removeIdbBundle(companyId, colName);
        localStorage.removeItem(`bundle_${colName}_${companyId}`);
        localStorage.removeItem(`${colName}_${companyId}`);
        localStorage.removeItem(`${colName}`);
        localStorage.setItem(`bundle_chunks_${colName}_${companyId}`, '0');
        localStorage.setItem(`bundle_${colName}_${companyId}`, JSON.stringify(targetList));
        localStorage.setItem(`bundle_ver_${colName}_${companyId}`, String(resetVer));
        localStorage.setItem(`bundle_reconciled_${colName}_${companyId}`, 'true');
      } catch (e) {}
    });
    await clearAllIdbBundles().catch(() => {});
    latestFinancialListsByCompany.delete(String(companyId));
    clearMonthlySummarySessionCacheForCompany(companyId);
    clearCachedDailyFinancials(companyId);

    console.log(`[BundleSync] 🧹 All bundles, chunks, IndexedDB, and syncState completely reset for ${companyId}`);
    return { ok: true, resetVer };
  } catch (err) {
    if (strict) throw err;
    console.warn('[BundleSync] Error clearing all bundles:', err);
    return { ok: false, error: err };
  }
};

/**
 * Fallback helper: persist inventory/physicalInventory snapshot inside the already-allowlisted
 * 'operations' bundle when settings/inventory is rejected by an older Cloud Functions deployment
 * or exceeds the single-doc 800KB limit.
 */
export const saveInventorySnapshotToOperations = async (companyId, keyName, inventoryObj) => {
  if (!companyId || companyId === 'default' || companyId === 'default_company') return null;
  const cleanInv = sanitizeFirestoreValue(inventoryObj && typeof inventoryObj === 'object' ? inventoryObj : {}) || {};
  let existingOps = [];
  try {
    const opsSnap = await getDoc(doc(db, 'companies', companyId, 'bundles', 'operations'));
    if (opsSnap.exists()) {
      existingOps = await fetchBundle(companyId, 'operations', opsSnap);
    }
  } catch (e) {}
  const otherEntries = (Array.isArray(existingOps) ? existingOps : []).filter(
    (item) => item && item.snapshotKey !== keyName
  );

  const nowIso = new Date().toISOString();
  const snapshotEntries = [];
  for (const [wh, stockVal] of Object.entries(cleanInv)) {
    if (!wh || !stockVal || typeof stockVal !== 'object' || Array.isArray(stockVal)) continue;
    const skuEntries = Object.entries(stockVal);
    if (skuEntries.length === 0) {
      snapshotEntries.push({
        id: `${keyName}__${wh}__0`,
        snapshotKey: keyName,
        warehouse: wh,
        partIndex: 0,
        stock: {},
        companyId,
        updatedAt: nowIso
      });
      continue;
    }
    let partIdx = 0;
    let partStock = {};
    let partBytes = 2;
    let partCount = 0;
    for (const [sku, qty] of skuEntries) {
      const entryBytes = getUtf8ByteLength(JSON.stringify([sku, qty])) + 2;
      if (partCount > 0 && (partBytes + entryBytes > 180000 || partCount >= 500)) {
        snapshotEntries.push({
          id: `${keyName}__${wh}__${partIdx}`,
          snapshotKey: keyName,
          warehouse: wh,
          partIndex: partIdx,
          stock: partStock,
          companyId,
          updatedAt: nowIso
        });
        partIdx += 1;
        partStock = {};
        partBytes = 2;
        partCount = 0;
      }
      partStock[sku] = qty;
      partBytes += entryBytes;
      partCount += 1;
    }
    if (partCount > 0) {
      snapshotEntries.push({
        id: `${keyName}__${wh}__${partIdx}`,
        snapshotKey: keyName,
        warehouse: wh,
        partIndex: partIdx,
        stock: partStock,
        companyId,
        updatedAt: nowIso
      });
    }
  }

  const metaEntry = {
    id: `${keyName}__meta`,
    snapshotKey: keyName,
    isMeta: true,
    isEmpty: snapshotEntries.length === 0,
    companyId,
    updatedAt: nowIso
  };

  return saveBundle(companyId, 'operations', [...otherEntries, metaEntry, ...snapshotEntries]);
};

export const loadInventorySnapshotFromOperations = async (companyId, keyName) => {
  if (!companyId || companyId === 'default' || companyId === 'default_company') return null;
  try {
    const opsSnap = await getDoc(doc(db, 'companies', companyId, 'bundles', 'operations'));
    if (!opsSnap.exists()) return null;
    const ops = await fetchBundle(companyId, 'operations', opsSnap);
    if (!Array.isArray(ops) || ops.length === 0) return null;
    const matching = ops.filter((item) => item && item.snapshotKey === keyName);
    if (matching.length === 0) return null;
    const result = {};
    for (const entry of matching) {
      if (entry.isMeta || !entry.warehouse) continue;
      if (!result[entry.warehouse]) result[entry.warehouse] = {};
      if (entry.stock && typeof entry.stock === 'object') {
        Object.assign(result[entry.warehouse], entry.stock);
      }
    }
    return result;
  } catch (err) {
    console.warn(`[BundleSync] loadInventorySnapshotFromOperations warning for ${keyName}:`, err);
    return null;
  }
};

