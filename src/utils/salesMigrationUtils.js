/**
 * Pure domain helpers for minimal-write historical sales invoice migration.
 * Ensures:
 * - Zero duplicate invoices against existing records
 * - Mandatory companyId scoping
 * - Immutable line-item snapshots (productNameSnapshot, specSnapshot, unitPriceSnapshot)
 * - Append-only ordering so bundleSyncManager's delta chunk hashing skips untouched existing chunks
 * - Accurate pre-flight Firestore write estimate (vs per-record writes)
 */

import { allocateUniqueNumericId } from './orderWarehouseUtils.js';

export const MIGRATION_CHUNK_MAX_BYTES = 450000;
export const MIGRATION_CHUNK_MAX_ITEMS = 1000;

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const getUtf8Bytes = (str) => {
  if (!str) return 0;
  if (utf8Encoder) return utf8Encoder.encode(str).length;
  return unescape(encodeURIComponent(str)).length;
};

export const buildSalesInvoiceDedupKey = (inv) => {
  const date = String(inv?.date || '').trim();
  const partner = String(inv?.partner || '').trim().toLowerCase();
  const totalAmount = Math.round(Number(inv?.totalAmount) || 0);
  const receivedAmount = Math.round(Number(inv?.receivedAmount) || 0);
  const items = Array.isArray(inv?.items) ? inv.items : [];
  const firstItemName = String(items[0]?.productNameSnapshot || items[0]?.name || '').trim().toLowerCase();
  return `${date}|${partner}|${totalAmount}|${receivedAmount}|${firstItemName}|${items.length}`;
};

/**
 * Prepares historical sales invoices for a single minimal-write saveBundle call.
 * Appends new invoices AFTER existingInvoices so earlier chunk hashes remain identical
 * and bundleSyncManager skips rewriting untouched existing chunks.
 */
export function prepareMigratedSalesInvoices({
  incomingInvoices = [],
  existingInvoices = [],
  companyId = '',
  operatorName = '',
  nowIso = new Date().toISOString()
} = {}) {
  const cleanCompanyId = String(companyId || '').trim();
  if (!cleanCompanyId || cleanCompanyId === 'default' || cleanCompanyId === 'default_company') {
    throw new Error('회사 식별자(companyId)가 없어 마이그레이션을 진행할 수 없습니다.');
  }

  const baseList = Array.isArray(existingInvoices) ? existingInvoices : [];
  const sourceList = Array.isArray(incomingInvoices) ? incomingInvoices : [];

  const existingKeys = new Set(baseList.map(buildSalesInvoiceDedupKey));
  const usedIds = [...baseList];
  const newInvoices = [];
  let duplicateCount = 0;

  let nextNumericId = allocateUniqueNumericId(usedIds, Date.now());
  const creatorLabel = String(operatorName || '마이그레이션').trim() || '마이그레이션';

  for (let i = 0; i < sourceList.length; i++) {
    const raw = sourceList[i];
    if (!raw || typeof raw !== 'object') continue;

    const dedupKey = buildSalesInvoiceDedupKey(raw);
    if (existingKeys.has(dedupKey)) {
      duplicateCount += 1;
      continue;
    }
    existingKeys.add(dedupKey);

    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const normalizedItems = rawItems.map((it, idx) => {
      const snapName = String(it?.productNameSnapshot || it?.name || '').trim();
      const snapSpec = String(it?.specSnapshot ?? it?.spec ?? '').trim();
      const price = Number(it?.price ?? it?.unitPriceSnapshot ?? 0) || 0;
      const qty = Number(it?.qty ?? 0) || 0;
      const total = it?.total !== undefined ? Number(it.total) || 0 : Math.round(qty * price);
      const supplyValue = it?.supplyValue !== undefined ? Number(it.supplyValue) || 0 : Math.floor(total / 1.1);
      const tax = it?.tax !== undefined ? Number(it.tax) || 0 : (total - supplyValue);

      return {
        ...it,
        id: it?.id ?? idx + 1,
        name: snapName,
        spec: snapSpec,
        productNameSnapshot: snapName,
        specSnapshot: snapSpec,
        unitPriceSnapshot: price,
        snapshotCapturedAt: it?.snapshotCapturedAt || nowIso,
        qty,
        price,
        supplyValue,
        tax,
        total
      };
    });

    const totalAmount = raw.totalAmount !== undefined
      ? Math.round(Number(raw.totalAmount) || 0)
      : normalizedItems.reduce((sum, it) => sum + (Number(it.total) || 0), 0);
    const receivedAmount = Math.round(Number(raw.receivedAmount) || 0);

    const assignedId = nextNumericId;
    nextNumericId += 1;

    newInvoices.push({
      ...raw,
      id: assignedId,
      companyId: cleanCompanyId,
      date: String(raw.date || '').trim(),
      partner: String(raw.partner || '').trim(),
      manager: String(raw.manager || '').trim(),
      warehouse: String(raw.warehouse || '').trim(),
      items: normalizedItems,
      totalAmount,
      receivedAmount,
      isMigrated: true,
      migratedAt: nowIso,
      creator: raw.creator || creatorLabel,
      createdAt: raw.createdAt || nowIso,
      updatedAt: nowIso
    });
  }

  return {
    mergedInvoices: [...baseList, ...newInvoices],
    newInvoices,
    duplicateCount
  };
}

/**
 * Estimates Firestore write count for a bundled salesInvoices upload vs per-document writes.
 */
export function estimateBundleWriteStats({
  existingInvoices = [],
  newInvoices = [],
  maxChunkBytes = MIGRATION_CHUNK_MAX_BYTES,
  maxItemsPerChunk = MIGRATION_CHUNK_MAX_ITEMS
} = {}) {
  const existing = Array.isArray(existingInvoices) ? existingInvoices : [];
  const incoming = Array.isArray(newInvoices) ? newInvoices : [];
  const merged = [...existing, ...incoming];
  if (merged.length === 0) {
    return {
      totalItems: 0,
      newItems: 0,
      totalChunks: 0,
      estimatedChangedChunks: 0,
      estimatedFirestoreWrites: 0,
      perRecordWrites: 0,
      savingsPercent: 0
    };
  }

  const chunkCountFor = (list) => {
    if (list.length === 0) return 0;
    let totalBytes = 2;
    const itemSizes = list.map((item) => {
      const b = getUtf8Bytes(JSON.stringify(item)) + 1;
      totalBytes += b;
      return b;
    });
    if (totalBytes <= maxChunkBytes && list.length <= maxItemsPerChunk) {
      return 1;
    }
    let chunks = 1;
    let curBytes = 2;
    let curItems = 0;
    for (let i = 0; i < itemSizes.length; i++) {
      if (curItems > 0 && (curBytes + itemSizes[i] > maxChunkBytes || curItems >= maxItemsPerChunk)) {
        chunks += 1;
        curBytes = 2;
        curItems = 0;
      }
      curBytes += itemSizes[i];
      curItems += 1;
    }
    return chunks;
  };

  const oldChunks = existing.length === 0 ? 0 : chunkCountFor(existing);
  const totalChunks = chunkCountFor(merged);

  // When single non-chunked bundle, Firestore writes = 2 (bundle doc + syncState)
  const isSingleDoc = totalChunks === 1;
  // With append-only ordering, at most the last existing chunk + newly added chunks are dirty
  const estimatedChangedChunks = isSingleDoc
    ? 0
    : (oldChunks === 0 ? totalChunks : Math.min(totalChunks, Math.max(1, totalChunks - oldChunks + 1)));
  const estimatedFirestoreWrites = isSingleDoc ? 2 : (estimatedChangedChunks + 2);
  const perRecordWrites = incoming.length;
  const savingsPercent = perRecordWrites > 0
    ? Math.max(0, Math.round((1 - estimatedFirestoreWrites / perRecordWrites) * 1000) / 10)
    : 0;

  return {
    totalItems: merged.length,
    newItems: incoming.length,
    totalChunks,
    estimatedChangedChunks,
    estimatedFirestoreWrites,
    perRecordWrites,
    savingsPercent
  };
}
