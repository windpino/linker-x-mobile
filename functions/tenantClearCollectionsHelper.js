/**
 * Shared server-side selective delete helper for tenantClearCollections.
 * Byte-identical across PC (linker-x-project) and Mobile (linker-x-mobile).
 */

export const CALENDAR_SUMMARY_AFFECTED_COLLECTIONS = new Set([
  'salesInvoices',
  'purchaseInvoices',
  'salesOrders',
  'purchaseOrders'
]);

export const MONTHLY_SUMMARY_DOC_PATTERN = /^returnRequests_chunk_(\d{6})$/;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function toKstDateString(ms) {
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Normalize various date representations (string, epoch ms, Date, Firestore Timestamp)
 * to 'YYYY-MM-DD' in KST where timezone conversion applies.
 */
export function normalizeDateString(raw) {
  if (raw === null || raw === undefined || raw === '') return '';

  if (typeof raw === 'object') {
    if (typeof raw.toDate === 'function') {
      try {
        const d = raw.toDate();
        if (d instanceof Date && !isNaN(d.getTime())) {
          return toKstDateString(d.getTime());
        }
      } catch {
        return '';
      }
      return '';
    }
    if (raw instanceof Date) {
      return isNaN(raw.getTime()) ? '' : toKstDateString(raw.getTime());
    }
    const sec = typeof raw.seconds === 'number'
      ? raw.seconds
      : (typeof raw._seconds === 'number' ? raw._seconds : null);
    if (sec !== null && Number.isFinite(sec)) {
      return toKstDateString(sec * 1000);
    }
    return '';
  }

  if (typeof raw === 'number') {
    if (Number.isFinite(raw) && raw > 1e11) {
      return toKstDateString(raw);
    }
    return '';
  }

  const str = String(raw).trim();
  if (!str) return '';

  if (str.includes('T')) {
    const hasTz = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(str);
    if (hasTz) {
      const parsed = Date.parse(str);
      if (Number.isFinite(parsed)) {
        return toKstDateString(parsed);
      }
    }
    const datePartMatch = str.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    if (datePartMatch) {
      return `${datePartMatch[1]}-${datePartMatch[2].padStart(2, '0')}-${datePartMatch[3].padStart(2, '0')}`;
    }
  }

  const ymdMatch = str.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
  }

  return '';
}

/**
 * Extract the best-matching date field for period-based deletion by collection schema.
 */
export function extractItemDateForDelete(item, colName = '') {
  if (!item || typeof item !== 'object') return '';

  let candidates;
  if (colName === 'schedules') {
    candidates = [item.startDate, item.date, item.start, item.endDate, item.createdAt];
  } else if (colName === 'actionLogs') {
    const numericId = Number(item.id);
    candidates = [
      item.date,
      item.timestamp,
      item.createdAt,
      item.updatedAt,
      Number.isFinite(numericId) && numericId > 1e12 ? numericId : ''
    ];
  } else if (colName === 'inventoryTransferHistory') {
    candidates = [item.date, item.transferDate, item.timestamp, item.createdAt];
  } else if (colName === 'quotations') {
    candidates = [item.date, item.quoteDate, item.quotationDate, item.orderDate, item.createdAt];
  } else if (colName === 'salesOrders' || colName === 'purchaseOrders') {
    candidates = [item.date, item.orderDate, item.deliveryDate, item.createdAt];
  } else {
    candidates = [
      item.date,
      item.startDate,
      item.orderDate,
      item.quoteDate,
      item.transferDate,
      item.start,
      item.timestamp,
      item.createdAt
    ];
  }

  for (const val of candidates) {
    const normalized = normalizeDateString(val);
    if (normalized) return normalized;
  }
  return '';
}

export function matchesDeletePeriod(item, startDate, endDate, colName = '') {
  const dateVal = extractItemDateForDelete(item, colName);
  return Boolean(dateVal && dateVal >= startDate && dateVal <= endDate);
}

/**
 * Select server-side monthly calendar summary docs (`returnRequests_chunk_YYYYMM`)
 * invalidated by deleting records in the given collections / date range.
 */
export function selectAffectedMonthlySummaryDocIds(allBundleDocIds, {
  collections = [],
  isPeriod = false,
  startDate = '',
  endDate = ''
} = {}) {
  const affectsCalendar = (Array.isArray(collections) ? collections : []).some((col) =>
    CALENDAR_SUMMARY_AFFECTED_COLLECTIONS.has(String(col || ''))
  );
  if (!affectsCalendar) return [];

  const startYm = (isPeriod && startDate) ? String(startDate).slice(0, 7).replace('-', '') : '';
  const endYm = (isPeriod && endDate) ? String(endDate).slice(0, 7).replace('-', '') : '';

  const affected = [];
  for (const docId of (allBundleDocIds || [])) {
    const m = String(docId || '').match(MONTHLY_SUMMARY_DOC_PATTERN);
    if (!m) continue;
    const ym = m[1];
    if (!isPeriod) {
      affected.push(String(docId));
    } else if (startYm && endYm && ym >= startYm && ym <= endYm) {
      affected.push(String(docId));
    }
  }
  affected.sort();
  return affected;
}

async function listDocRefsLightweight(colRef) {
  if (!colRef) return [];
  const snap = await (typeof colRef.select === 'function' ? colRef.select().get() : colRef.get());
  if (!snap || snap.empty || !Array.isArray(snap.docs)) return [];
  return snap.docs.map((d) => d.ref).filter(Boolean);
}

async function readChunkSnapsByRefs(adminDb, refs, runWithConcurrencyLimit) {
  if (!Array.isArray(refs) || refs.length === 0) return [];
  const allSnaps = [];
  for (let i = 0; i < refs.length; i += 15) {
    const slice = refs.slice(i, i + 15);
    if (typeof adminDb.getAll === 'function') {
      const snaps = await adminDb.getAll(...slice);
      for (const s of (snaps || [])) allSnaps.push(s);
    } else {
      const snaps = await runWithConcurrencyLimit(slice, 6, (ref) => ref.get());
      for (const s of (snaps || [])) allSnaps.push(s);
    }
  }
  return allSnaps;
}

/**
 * Execute selective collection clear with minimal Firestore reads:
 * - Lists bundle doc IDs via `.select()` (0 payload bytes).
 * - Full deletes NEVER read chunk payloads (0 chunk reads!).
 * - Period deletes read ONLY the target collection's own chunks.
 * - Deletes affected `bundles/returnRequests_chunk_YYYYMM` calendar summary docs.
 */
export async function executeClearCollectionsOnDb(adminDb, cid, collections, options = {}) {
  const {
    isPeriod = false,
    startDate = '',
    endDate = '',
    commitDeleteRefsInBatches,
    splitItemsIntoUtf8Chunks,
    runWithConcurrencyLimit
  } = options;

  const bundlesColRef = adminDb.collection(`companies/${cid}/bundles`);
  const bundlesMetaSnap = await (typeof bundlesColRef.select === 'function'
    ? bundlesColRef.select().get()
    : bundlesColRef.get());

  const bundleDocRefsMap = new Map();
  if (bundlesMetaSnap && !bundlesMetaSnap.empty && Array.isArray(bundlesMetaSnap.docs)) {
    for (const d of bundlesMetaSnap.docs) {
      if (d?.id && d?.ref) {
        bundleDocRefsMap.set(d.id, d.ref);
      }
    }
  }

  const nowIso = new Date().toISOString();
  const resetVer = Math.floor(Date.now() / 1000) + 100;
  let totalDeletedCount = 0;
  const perCollection = {};
  const syncStatePatch = {};

  for (const col of collections) {
    const chunkPrefix = `${col}_chunk_`;
    const oldChunkEntries = [];
    for (const [docId, ref] of bundleDocRefsMap.entries()) {
      if (docId.startsWith(chunkPrefix) && /^\d+$/.test(docId.slice(chunkPrefix.length))) {
        oldChunkEntries.push({
          idx: Number(docId.slice(chunkPrefix.length)),
          docId,
          ref
        });
      }
    }
    oldChunkEntries.sort((a, b) => a.idx - b.idx);

    const colIsPeriod = Boolean(isPeriod && col !== 'partners' && col !== 'products');
    const masterRef = adminDb.doc(`companies/${cid}/bundles/${col}`);
    const masterSnap = await masterRef.get();
    const masterData = (masterSnap && masterSnap.exists !== false && typeof masterSnap.data === 'function')
      ? (masterSnap.data() || null)
      : null;

    const oldChunkRefs = oldChunkEntries.map((e) => e.ref);

    if (!colIsPeriod) {
      const bundleCount = Number(
        masterData?.totalItems ||
        (Array.isArray(masterData?.list) ? masterData.list.length : 0) ||
        (Array.isArray(masterData?.items) ? masterData.items.length : 0)
      );

      const legacyRefs = await listDocRefsLightweight(adminDb.collection(`companies/${cid}/${col}`));
      if (col === 'actionLogs') {
        const extraLogSubCols = await Promise.all([
          listDocRefsLightweight(adminDb.collection(`companies/${cid}/deletedLogs`)),
          listDocRefsLightweight(adminDb.collection(`companies/${cid}/activityLogs`))
        ]);
        for (const extraRefs of extraLogSubCols) {
          for (const r of extraRefs) legacyRefs.push(r);
        }
      }

      const deletedCount = Math.max(bundleCount, legacyRefs.length);
      totalDeletedCount += deletedCount;
      perCollection[col] = { deletedCount, remainingCount: 0, isReset: true };

      await commitDeleteRefsInBatches(adminDb, [...legacyRefs, ...oldChunkRefs], 400, 5);
      await masterRef.set({
        list: [],
        isChunked: false,
        chunkCount: 0,
        totalItems: 0,
        isReset: true,
        version: resetVer,
        updatedAt: nowIso
      });
      syncStatePatch[col] = { version: resetVer, isReset: true, updatedAt: nowIso };
    } else {
      let bundleItems = [];
      if (masterData) {
        if (masterData.isChunked && Number(masterData.chunkCount || 0) > 0) {
          const expectedCount = Number(masterData.chunkCount || 0);
          const chunkIdxSet = new Set();
          for (let i = 0; i < expectedCount; i += 1) chunkIdxSet.add(i);
          for (const e of oldChunkEntries) chunkIdxSet.add(e.idx);
          const sortedIndices = Array.from(chunkIdxSet).sort((a, b) => a - b);
          const chunkRefsToRead = sortedIndices.map((idx) =>
            bundleDocRefsMap.get(`${col}_chunk_${idx}`) || adminDb.doc(`companies/${cid}/bundles/${col}_chunk_${idx}`)
          );
          const chunkSnaps = await readChunkSnapsByRefs(adminDb, chunkRefsToRead, runWithConcurrencyLimit);
          for (const chunkSnap of chunkSnaps) {
            const chunkList = chunkSnap?.exists !== false ? chunkSnap?.data?.()?.list : null;
            if (Array.isArray(chunkList)) {
              for (const item of chunkList) bundleItems.push(item);
            }
          }
        } else if (Array.isArray(masterData.list)) {
          bundleItems = masterData.list;
        } else if (Array.isArray(masterData.items)) {
          bundleItems = masterData.items;
        }
      }

      const legacyColRef = adminDb.collection(`companies/${cid}/${col}`);
      let legacyDocs = [];
      const probeRef = typeof legacyColRef.select === 'function'
        ? legacyColRef.select()
        : legacyColRef;
      const probeSnap = await (typeof probeRef.limit === 'function' ? probeRef.limit(1).get() : probeRef.get());
      if (probeSnap && !probeSnap.empty) {
        const legacySnap = await legacyColRef.get();
        legacyDocs = (legacySnap && !legacySnap.empty && Array.isArray(legacySnap.docs)) ? legacySnap.docs : [];
      }

      const seenKeys = new Set();
      const combinedItems = [];
      for (const item of bundleItems) {
        if (!item || typeof item !== 'object') continue;
        const key = String(item._docId || item.id || '');
        if (key) seenKeys.add(key);
        combinedItems.push(item);
      }
      for (const d of legacyDocs) {
        const raw = d.data() || {};
        const key = String(d.id || raw.id || '');
        const altKey = raw.id !== undefined && raw.id !== null ? String(raw.id) : '';
        if (!seenKeys.has(key) && (!altKey || !seenKeys.has(altKey))) {
          combinedItems.push({ ...raw, id: raw.id !== undefined && raw.id !== null ? raw.id : d.id, _docId: d.id });
          if (key) seenKeys.add(key);
          if (altKey) seenKeys.add(altKey);
        }
      }

      const removedItems = [];
      const remainingItems = [];
      for (const item of combinedItems) {
        if (matchesDeletePeriod(item, startDate, endDate, col)) {
          removedItems.push(item);
        } else {
          remainingItems.push(item);
        }
      }

      const matchingLegacyRefs = legacyDocs
        .filter((d) => matchesDeletePeriod(d.data() || {}, startDate, endDate, col))
        .map((d) => d.ref);

      const deletedCount = Math.max(removedItems.length, matchingLegacyRefs.length);
      totalDeletedCount += deletedCount;
      perCollection[col] = {
        deletedCount,
        remainingCount: remainingItems.length,
        isReset: remainingItems.length === 0
      };

      await commitDeleteRefsInBatches(adminDb, [...matchingLegacyRefs, ...oldChunkRefs], 400, 5);

      if (remainingItems.length === 0) {
        await masterRef.set({
          list: [],
          isChunked: false,
          chunkCount: 0,
          totalItems: 0,
          isReset: true,
          version: resetVer,
          updatedAt: nowIso
        });
        syncStatePatch[col] = { version: resetVer, isReset: true, updatedAt: nowIso };
      } else {
        const chunks = splitItemsIntoUtf8Chunks(remainingItems, 600000);
        if (chunks.length <= 1) {
          await masterRef.set({
            list: remainingItems,
            isChunked: false,
            chunkCount: 0,
            totalItems: remainingItems.length,
            isReset: false,
            version: resetVer,
            updatedAt: nowIso
          });
        } else {
          const writeBatchGroups = [];
          for (let i = 0; i < chunks.length; i += 4) {
            writeBatchGroups.push(chunks.slice(i, i + 4).map((list, offset) => ({ idx: i + offset, list })));
          }
          await runWithConcurrencyLimit(writeBatchGroups, 4, async (group) => {
            const batch = adminDb.batch();
            for (const entry of group) {
              batch.set(adminDb.doc(`companies/${cid}/bundles/${col}_chunk_${entry.idx}`), {
                list: entry.list,
                chunkIndex: entry.idx,
                version: resetVer,
                updatedAt: nowIso
              });
            }
            await batch.commit();
          });
          await masterRef.set({
            list: [],
            isChunked: true,
            chunkCount: chunks.length,
            totalItems: remainingItems.length,
            isReset: false,
            version: resetVer,
            updatedAt: nowIso
          });
        }
        syncStatePatch[col] = { version: resetVer, isReset: false, updatedAt: nowIso };
      }
    }
  }

  const summaryDocIds = selectAffectedMonthlySummaryDocIds(Array.from(bundleDocRefsMap.keys()), {
    collections,
    isPeriod,
    startDate,
    endDate
  });
  if (summaryDocIds.length > 0) {
    const summaryRefs = summaryDocIds.map((docId) => bundleDocRefsMap.get(docId)).filter(Boolean);
    await commitDeleteRefsInBatches(adminDb, summaryRefs, 400, 5);
  }

  await adminDb.doc(`companies/${cid}/metadata/syncState`).set(syncStatePatch, { merge: true });

  return {
    ok: true,
    totalDeletedCount,
    resetVer,
    perCollection,
    clearedSummaryMonths: summaryDocIds.map((docId) =>
      docId.replace(MONTHLY_SUMMARY_DOC_PATTERN, (_, ym) => `${ym.slice(0, 4)}-${ym.slice(4, 6)}`)
    )
  };
}
