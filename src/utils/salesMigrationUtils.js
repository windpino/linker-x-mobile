/**
 * Pure domain helpers for minimal-write historical sales invoice migration.
 * Ensures:
 * - Exact parsing of legacy [소 계]-delimited ERP XLS sheets (zero double-counted discounts)
 * - Optional excludeYears filtering (e.g. ['2026'])
 * - Zero duplicate invoices against existing records (legacyRowKey-aware)
 * - Mandatory companyId scoping
 * - Immutable line-item snapshots (productNameSnapshot, specSnapshot, unitPriceSnapshot)
 * - Missing historical products recorded by name ONLY (productId: null, isLegacyUnmatchedProduct: true)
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

const normalizeHeader = (h) => String(h ?? '').replace(/\s+/g, '').trim().toLowerCase();

const parseNumeric = (val) => {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const parsed = parseFloat(String(val).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

const parseSheetDate = (val) => {
  if (!val && val !== 0) return '';
  if (typeof val === 'number') {
    const d = new Date(Math.round((val - 25569) * 86400 * 1000));
    if (!Number.isNaN(d.getTime())) return d.toISOString().split('T')[0];
  }
  const s = String(val).trim();
  const m = s.match(/(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return s;
};

export function isLegacySubtotalSalesSheet(headers = []) {
  if (!Array.isArray(headers) || headers.length < 10) return false;
  const norm = new Set(headers.map(normalizeHeader));
  const hasDate = norm.has('일자');
  const hasPartner = norm.has('거래처');
  const hasProduct = norm.has('상품명');
  const hasTotal = norm.has('합계액') || norm.has('합계');
  return hasDate && hasPartner && hasProduct && hasTotal;
}

/**
 * Parses legacy ERP sales worksheets formatted with `[소 계]` invoice block delimiters
 * and a final `[합 계]` total row.
 *
 * Discount handling:
 * In the legacy 66-column format, `합계액` already subtracts `할인` (`공급가액 + 부가세 - 할인 = 합계액`).
 * Therefore we set `item.total = 합계액` and `invoice.totalAmount = sum(item.total)` and do NOT
 * set top-level `invoice.discount` (which would cause receivablesUtils to subtract it twice).
 */
export function parseLegacySalesWorksheetRows(allRows = [], options = {}) {
  const rows = Array.isArray(allRows) ? allRows : [];
  if (rows.length === 0) {
    return {
      invoices: [],
      itemCount: 0,
      invoiceCount: 0,
      totalAmount: 0,
      subtotalSum: 0,
      grandTotal: 0,
      subtotalDiff: 0,
      byYear: {},
      skippedExcludedYearCount: 0
    };
  }

  const excludeYears = new Set(
    (Array.isArray(options.excludeYears) ? options.excludeYears : []).map((y) => String(y).trim()).filter(Boolean)
  );

  // Locate header row
  let headerIdx = 0;
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const r = rows[i];
    if (Array.isArray(r) && isLegacySubtotalSalesSheet(r)) {
      headerIdx = i;
      break;
    }
  }

  const headerRow = Array.isArray(rows[headerIdx]) ? rows[headerIdx] : [];
  const colIndex = (...aliases) => {
    const normAliases = aliases.map(normalizeHeader);
    for (let i = 0; i < headerRow.length; i++) {
      if (normAliases.includes(normalizeHeader(headerRow[i]))) return i;
    }
    return -1;
  };

  const idxDate = colIndex('일자', '날짜');
  const idxPartner = colIndex('거래처', '상호');
  const idxWarehouse = colIndex('창고명', '창고');
  const idxCode = colIndex('기본코드', '품목코드', '상품코드');
  const idxProduct = colIndex('상품명', '품목명');
  const idxSpec = colIndex('규격');
  const idxQty = colIndex('수량');
  const idxPrice = colIndex('단가');
  const idxSupply = colIndex('공급가액', '공급가');
  const idxTax = colIndex('부가세', '세액');
  const idxDiscount = colIndex('할인');
  const idxTotal = colIndex('합계액', '합계');
  const idxMemo = colIndex('비고');
  const idxTime = colIndex('Time');
  const idxRowKey = colIndex('ROWKEY');
  const idxReturnReason = colIndex('반품사유');
  const idxManager = colIndex('담당자');

  const getCell = (row, idx) => (idx >= 0 && idx < row.length ? row[idx] : '');

  const invoices = [];
  const byYear = {};
  let currentItems = [];
  let currentMeta = null;
  let subtotalSum = 0;
  let grandTotal = 0;
  let totalAmount = 0;
  let itemCount = 0;
  let skippedExcludedYearCount = 0;

  const ensureYearBucket = (yr) => {
    if (!byYear[yr]) byYear[yr] = { invoices: 0, items: 0, totalAmount: 0, subtotalSum: 0 };
    return byYear[yr];
  };

  const flushCurrentInvoice = (subtotalTotal = null) => {
    if (!currentMeta || currentItems.length === 0) {
      currentItems = [];
      currentMeta = null;
      return;
    }
    const yr = String(currentMeta.date || '').slice(0, 4);
    if (yr && excludeYears.has(yr)) {
      skippedExcludedYearCount += 1;
      currentItems = [];
      currentMeta = null;
      return;
    }

    const invTotal = currentItems.reduce((sum, it) => sum + (Number(it.total) || 0), 0);
    const inv = {
      date: currentMeta.date,
      partner: currentMeta.partner,
      manager: currentMeta.manager,
      warehouse: currentMeta.warehouse,
      items: currentItems,
      totalAmount: invTotal,
      receivedAmount: 0
    };
    if (currentMeta.memo) inv.memo = currentMeta.memo;
    if (currentMeta.legacyRowKey) inv.legacyRowKey = currentMeta.legacyRowKey;
    if (currentMeta.legacyTime) inv.legacyTime = currentMeta.legacyTime;

    invoices.push(inv);
    totalAmount += invTotal;
    itemCount += currentItems.length;
    if (subtotalTotal !== null) {
      subtotalSum += subtotalTotal;
    }

    const bucket = ensureYearBucket(yr || 'unknown');
    bucket.invoices += 1;
    bucket.items += currentItems.length;
    bucket.totalAmount += invTotal;
    if (subtotalTotal !== null) {
      bucket.subtotalSum += subtotalTotal;
    }

    currentItems = [];
    currentMeta = null;
  };

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length === 0) continue;

    const rawDateStr = String(getCell(row, idxDate) ?? '').trim();
    const rawProdStr = String(getCell(row, idxProduct) ?? '').trim();

    if (rawDateStr.includes('[합 계]') || rawProdStr.includes('[합 계]')) {
      flushCurrentInvoice(null);
      grandTotal = parseNumeric(getCell(row, idxTotal));
      continue;
    }

    if (rawProdStr.includes('[소 계]')) {
      const subTot = parseNumeric(getCell(row, idxTotal));
      flushCurrentInvoice(subTot);
      continue;
    }

    const date = parseSheetDate(getCell(row, idxDate));
    const partner = String(getCell(row, idxPartner) ?? '').trim();
    if (!date || !partner) continue;

    const yr = date.slice(0, 4);
    if (yr && excludeYears.has(yr)) {
      continue;
    }

    const warehouse = String(getCell(row, idxWarehouse) ?? '').trim();
    const manager = String(getCell(row, idxManager) ?? '').trim();
    const memo = String(getCell(row, idxMemo) ?? '').trim();
    const rowKey = String(getCell(row, idxRowKey) ?? '').trim();
    const timeStr = String(getCell(row, idxTime) ?? '').trim();
    const code = String(getCell(row, idxCode) ?? '').trim();
    const spec = String(getCell(row, idxSpec) ?? '').trim();
    const returnReason = String(getCell(row, idxReturnReason) ?? '').trim();

    const qty = parseNumeric(getCell(row, idxQty));
    const price = parseNumeric(getCell(row, idxPrice));
    const supplyValue = parseNumeric(getCell(row, idxSupply));
    const tax = parseNumeric(getCell(row, idxTax));
    const legacyDiscount = parseNumeric(getCell(row, idxDiscount));
    const total = parseNumeric(getCell(row, idxTotal));

    // If a new invoice header starts without a preceding [소 계], flush previous
    if (currentMeta && (currentMeta.date !== date || currentMeta.partner !== partner)) {
      flushCurrentInvoice(null);
    }

    if (!currentMeta) {
      currentMeta = {
        date,
        partner,
        manager,
        warehouse,
        memo,
        legacyRowKey: rowKey,
        legacyTime: timeStr
      };
    } else {
      if (!currentMeta.manager && manager) currentMeta.manager = manager;
      if (!currentMeta.warehouse && warehouse) currentMeta.warehouse = warehouse;
      if (!currentMeta.memo && memo) currentMeta.memo = memo;
      if (!currentMeta.legacyRowKey && rowKey) currentMeta.legacyRowKey = rowKey;
      if (!currentMeta.legacyTime && timeStr) currentMeta.legacyTime = timeStr;
    }

    const item = {
      name: rawProdStr || '(품목없음)',
      spec,
      qty,
      price,
      supplyValue,
      tax,
      total
    };
    if (code) item.legacyProductCode = code;
    if (legacyDiscount !== 0) item.legacyDiscount = legacyDiscount;
    if (returnReason) item.legacyReturnReason = returnReason;

    currentItems.push(item);
  }

  // Flush trailing invoice if file did not end with [소 계]
  flushCurrentInvoice(null);

  return {
    invoices,
    itemCount,
    invoiceCount: invoices.length,
    totalAmount,
    subtotalSum,
    grandTotal,
    subtotalDiff: totalAmount - subtotalSum,
    byYear,
    skippedExcludedYearCount
  };
}

export const buildSalesInvoiceDedupKey = (inv) => {
  const date = String(inv?.date || '').trim();
  const partner = String(inv?.partner || '').trim().toLowerCase();
  const totalAmount = Math.round(Number(inv?.totalAmount) || 0);
  const receivedAmount = Math.round(Number(inv?.receivedAmount) || 0);
  const items = Array.isArray(inv?.items) ? inv.items : [];
  const legacyRowKey = String(inv?.legacyRowKey || '').trim();
  if (legacyRowKey) {
    return `legacy|${date}|${partner}|${legacyRowKey}|${totalAmount}|${items.length}`;
  }
  const firstItemName = String(items[0]?.productNameSnapshot || items[0]?.name || '').trim().toLowerCase();
  return `${date}|${partner}|${totalAmount}|${receivedAmount}|${firstItemName}|${items.length}`;
};

/**
 * Prepares historical sales invoices for a single minimal-write saveBundle call.
 * Appends new invoices AFTER existingInvoices so earlier chunk hashes remain identical
 * and bundleSyncManager skips rewriting untouched existing chunks.
 *
 * Product matching rule:
 * - Matches against `existingProducts` by normalized exact product name.
 * - Matched item: links `productId: matched.id` while preserving historical name/spec/price snapshots.
 * - Unmatched item: does NOT create a master product; records ONLY historical name with
 *   `productId: null` and `isLegacyUnmatchedProduct: true`.
 */
export function prepareMigratedSalesInvoices({
  incomingInvoices = [],
  existingInvoices = [],
  existingProducts = [],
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

  const productByName = new Map();
  if (Array.isArray(existingProducts)) {
    for (let i = 0; i < existingProducts.length; i++) {
      const p = existingProducts[i];
      if (!p || typeof p !== 'object' || p.isDeleted === true || p.status === 'deleted') continue;
      const nm = String(p.name || '').trim().toLowerCase();
      if (nm && !productByName.has(nm)) {
        productByName.set(nm, p);
      }
    }
  }

  const existingKeys = new Set(baseList.map(buildSalesInvoiceDedupKey));
  const usedIds = [...baseList];
  const newInvoices = [];
  let duplicateCount = 0;
  let matchedItemCount = 0;
  let unmatchedItemCount = 0;
  const unmatchedNamesSet = new Set();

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

      const matched = snapName ? productByName.get(snapName.toLowerCase()) : null;
      const outItem = {
        id: it?.id ?? idx + 1,
        productId: matched ? matched.id : null,
        name: snapName,
        spec: snapSpec,
        productNameSnapshot: snapName,
        specSnapshot: snapSpec,
        unitPriceSnapshot: price,
        qty,
        price,
        supplyValue,
        tax,
        total
      };

      if (matched) {
        matchedItemCount += 1;
      } else {
        outItem.isLegacyUnmatchedProduct = true;
        unmatchedItemCount += 1;
        if (snapName) unmatchedNamesSet.add(snapName);
      }

      if (it?.legacyProductCode) outItem.legacyProductCode = it.legacyProductCode;
      if (it?.legacyDiscount) outItem.legacyDiscount = it.legacyDiscount;
      if (it?.legacyReturnReason) outItem.legacyReturnReason = it.legacyReturnReason;

      return outItem;
    });

    const totalAmount = raw.totalAmount !== undefined
      ? Math.round(Number(raw.totalAmount) || 0)
      : normalizedItems.reduce((sum, it) => sum + (Number(it.total) || 0), 0);
    const receivedAmount = Math.round(Number(raw.receivedAmount) || 0);

    const assignedId = nextNumericId;
    nextNumericId += 1;

    const invObj = {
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
    };

    newInvoices.push(invObj);
  }

  return {
    mergedInvoices: [...baseList, ...newInvoices],
    newInvoices,
    duplicateCount,
    matchedItemCount,
    unmatchedItemCount,
    unmatchedProductNames: Array.from(unmatchedNamesSet)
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

/**
 * Extracts original YYYY-MM-DD date from a migrated ERP `legacyRowKey`
 * (e.g. '261201012002' -> '2026-12-01'). Returns '' if invalid.
 */
export function extractExpectedDateFromLegacyRowKey(legacyRowKey) {
  const clean = String(legacyRowKey || '').trim();
  const m = clean.match(/^(\d{2})(\d{2})(\d{2})/);
  if (!m) return '';
  const yy = m[1];
  const mm = Number(m[2]);
  const dd = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return '';
  return `20${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/**
 * Audits all active migrated sales invoices whose current `date` differs
 * from the original date encoded in `legacyRowKey` (YYMMDD prefix).
 */
export function findDateMismatchedMigratedInvoices(invoices = []) {
  const list = Array.isArray(invoices) ? invoices : [];
  const mismatched = [];
  for (let i = 0; i < list.length; i++) {
    const inv = list[i];
    if (!inv || typeof inv !== 'object') continue;
    if (inv.isDeleted === true || inv.status === 'deleted' || inv.status === 'inactive') continue;
    const legacyRowKey = String(inv.legacyRowKey || '').trim();
    if (!legacyRowKey) continue;
    const expectedDate = extractExpectedDateFromLegacyRowKey(legacyRowKey);
    if (!expectedDate) continue;
    const currentDate = String(inv.date || '').trim().slice(0, 10);
    if (currentDate && currentDate !== expectedDate) {
      const items = Array.isArray(inv.items) ? inv.items : [];
      const totalAmount = items.length > 0
        ? items.reduce((sum, it) => sum + (Number(it?.total) || 0), 0)
        : Number(inv.totalAmount || 0);
      mismatched.push({
        invoice: inv,
        id: inv.id,
        partner: String(inv.partner || '').trim(),
        currentDate,
        expectedDate,
        legacyRowKey,
        totalAmount,
        itemCount: items.length
      });
    }
  }
  return mismatched;
}

/**
 * Restores `date` back to `expectedDate` ONLY for date-mismatched migrated invoices
 * and returns `dirtyIds` for minimal delta-chunk bundle writes.
 */
export function repairDateMismatchedMigratedInvoices(invoices = [], { nowIso = new Date().toISOString() } = {}) {
  const list = Array.isArray(invoices) ? invoices : [];
  const fixedEntries = [];
  const dirtyIds = [];
  const repairedInvoices = list.map((inv) => {
    if (!inv || typeof inv !== 'object') return inv;
    if (inv.isDeleted === true || inv.status === 'deleted' || inv.status === 'inactive') return inv;
    const legacyRowKey = String(inv.legacyRowKey || '').trim();
    if (!legacyRowKey) return inv;
    const expectedDate = extractExpectedDateFromLegacyRowKey(legacyRowKey);
    if (!expectedDate) return inv;
    const currentDate = String(inv.date || '').trim().slice(0, 10);
    if (!currentDate || currentDate === expectedDate) return inv;

    const items = Array.isArray(inv.items) ? inv.items : [];
    const totalAmount = items.length > 0
      ? items.reduce((sum, it) => sum + (Number(it?.total) || 0), 0)
      : Number(inv.totalAmount || 0);

    fixedEntries.push({
      id: inv.id,
      partner: String(inv.partner || '').trim(),
      fromDate: currentDate,
      toDate: expectedDate,
      legacyRowKey,
      totalAmount,
      itemCount: items.length
    });
    if (inv.id !== undefined && inv.id !== null) {
      dirtyIds.push(inv.id);
    }
    return {
      ...inv,
      date: expectedDate,
      updatedAt: nowIso
    };
  });

  return { repairedInvoices, fixedEntries, dirtyIds };
}
