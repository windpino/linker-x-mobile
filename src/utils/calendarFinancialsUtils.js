/**
 * Shared daily financials aggregation, instant localStorage cache, and
 * monthly unified calendar summary document helpers (수주/발주/매입/매출).
 * Byte-identical across PC (linker-x-project) and Mobile (linker-x-mobile).
 */

import {
  isActiveSalesOrder,
  getNormalizedOrderDate,
  matchesSalesOrderStaff,
  getSalesOrderItemQty
} from './orderWarehouseUtils.js';
import { isCompanyAdminIdentity } from './tenantAdminUtils.js';

const CACHE_PREFIX = 'calendar_daily_financials_';
const MONTHLY_SUMMARY_PREFIX = 'calendar_monthly_summary_';
const MONTHLY_SUMMARY_INDEX_PREFIX = 'calendar_monthly_summary_months_';

export const CALENDAR_SUMMARY_BUNDLE_BASE = 'returnRequests';
export const CALENDAR_SUMMARY_SCHEMA = 'calendar_monthly_summary_v1';

function isPlatformAdminSupport(user) {
  return Boolean(
    user?.authUid &&
    (user.authRole === 'platform_admin' || user.isPlatformAdmin === true) &&
    user.isPlatformSupportMode
  );
}

export function isStaffRestrictedForCalendar(user) {
  if (!user || typeof user !== 'object') return false;
  if (user.role === 'partner') return false;
  if (
    user.role === 'admin' ||
    user.role === 'super_admin' ||
    user.userId === 'admin' ||
    user.viewOtherWarehouseOrders === true
  ) {
    return false;
  }
  if (isCompanyAdminIdentity(user) || isPlatformAdminSupport(user)) return false;
  return Boolean(String(user.name || '').trim());
}

/**
 * Normalize a Date or date/month string to 'YYYY-MM'.
 */
export function normalizeMonthKey(dateOrMonth) {
  if (!dateOrMonth) return null;
  if (dateOrMonth instanceof Date) {
    if (isNaN(dateOrMonth.getTime())) return null;
    const y = dateOrMonth.getFullYear();
    const m = String(dateOrMonth.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }
  const str = String(dateOrMonth).trim();
  const m = str.match(/^(\d{4})-(\d{2})/);
  if (!m) return null;
  const monthNum = Number(m[2]);
  if (monthNum < 1 || monthNum > 12) return null;
  return `${m[1]}-${m[2]}`;
}

/**
 * Convert 'YYYY-MM' into a tenant-rpc allowlisted bundle chunk doc id:
 * `returnRequests_chunk_YYYYMM` (bundleBase -> 'returnRequests').
 */
export function getMonthlySummaryDocId(monthKey) {
  const normalized = normalizeMonthKey(monthKey);
  if (!normalized || !/^\d{4}-\d{2}$/.test(normalized)) return null;
  return `${CALENDAR_SUMMARY_BUNDLE_BASE}_chunk_${normalized.replace('-', '')}`;
}

/**
 * 주문 수량 계산 헬퍼 (품목 배열 우선 -> 분할/수정된 주문도 실시간 정확 반영)
 */
export function calculateOrderQuantity(order) {
  if (!order) return 0;
  if (Array.isArray(order.items) && order.items.length > 0) {
    const sum = order.items.reduce((acc, it) => acc + (Number(it?.qty) || Number(it?.quantity) || 0), 0);
    if (sum > 0) return sum;
  }
  if (order.itemsText && typeof order.itemsText === 'string') {
    const tokens = order.itemsText.trim().split(/\s+/).filter(Boolean);
    let tokenQtySum = 0;
    tokens.forEach((tok) => {
      const m = tok.match(/^(.+?)(\d+)$/);
      if (m && m[2]) {
        tokenQtySum += parseInt(m[2], 10);
      } else {
        tokenQtySum += 1;
      }
    });
    if (tokenQtySum > 0) return tokenQtySum;
  }
  if (order.totalQty !== undefined && !isNaN(Number(order.totalQty)) && Number(order.totalQty) > 0) {
    return Number(order.totalQty);
  }
  return 1;
}

function getSalesInvoiceNonDepositAmount(inv) {
  const hasItems = Array.isArray(inv?.items) && inv.items.length > 0;
  const isPureDep = inv?.isDepositOnly || (inv?.type === 'deposit') || (!hasItems && (inv?.memo === '입금전표' || inv?.memo?.includes('입금')));
  if (isPureDep) return 0;
  let itemsTotal = 0;
  if (hasItems) {
    for (let j = 0; j < inv.items.length; j++) {
      const item = inv.items[j];
      itemsTotal += Number(item?.total) || (Number(item?.qty || 0) * Number(item?.price || 0));
    }
  } else {
    itemsTotal = (Array.isArray(inv?.items) && inv.items.length === 0) ? 0 : Number(inv?.totalAmount || 0);
  }
  return itemsTotal > 0 ? itemsTotal : 0;
}

/**
 * 일별 4대 현황(수주, 발주, 매입, 매출) 집계 맵 (단일 패스 O(N))
 */
export function buildDailyFinancialsMap({
  salesOrders = [],
  purchaseOrders = [],
  purchaseInvoices = [],
  salesInvoices = [],
  currentUser = null,
  partners = []
} = {}) {
  const map = {};

  const getEntry = (dateStr) => {
    if (!map[dateStr]) {
      map[dateStr] = {
        orderQty: 0,
        orderCount: 0,
        purchaseOrderQty: 0,
        purchaseOrderCount: 0,
        purchaseAmount: 0,
        salesAmount: 0
      };
    }
    return map[dateStr];
  };

  // 1. 수주 (Sales Orders - 주문량 & 건수: 품목 합계/날짜 실시간 반영)
  const restricted = isStaffRestrictedForCalendar(currentUser);
  for (let i = 0; i < (salesOrders?.length || 0); i++) {
    const order = salesOrders[i];
    if (!isActiveSalesOrder(order)) continue;
    const dStr = getNormalizedOrderDate(order);
    if (!dStr) continue;
    if (!matchesSalesOrderStaff(order, 'all', { currentUser, partners, isRestricted: restricted })) continue;
    const entry = getEntry(dStr);
    entry.orderCount += 1;
    entry.orderQty += getSalesOrderItemQty(order);
  }

  // 2. 발주 (Purchase Orders - 주문량 & 건수)
  for (let i = 0; i < (purchaseOrders?.length || 0); i++) {
    const pOrder = purchaseOrders[i];
    if (!pOrder || !pOrder.date) continue;
    if (pOrder.isDeleted === true || pOrder.status === 'deleted' || pOrder.status === 'cancelled') continue;
    const dStr = String(pOrder.date).substring(0, 10);
    const entry = getEntry(dStr);
    entry.purchaseOrderCount += 1;
    entry.purchaseOrderQty += calculateOrderQuantity(pOrder);
  }

  // 3. 매입 (Purchase Invoices - 금액)
  for (let i = 0; i < (purchaseInvoices?.length || 0); i++) {
    const pinv = purchaseInvoices[i];
    if (!pinv || !pinv.date) continue;
    if (pinv.isDeleted === true || pinv.status === 'deleted' || pinv.status === 'inactive') continue;
    const pDate = String(pinv.date).substring(0, 10);
    const entry = getEntry(pDate);
    entry.purchaseAmount += Number(pinv.totalAmount || 0);
  }

  // 4. 매출 (Sales Invoices - 금액)
  for (let i = 0; i < (salesInvoices?.length || 0); i++) {
    const inv = salesInvoices[i];
    if (!inv || !inv.date) continue;
    if (inv.isDeleted === true || inv.status === 'deleted' || inv.status === 'inactive') continue;
    const invDate = String(inv.date).substring(0, 10);
    const salesAmt = getSalesInvoiceNonDepositAmount(inv);
    if (salesAmt > 0) {
      const entry = getEntry(invDate);
      entry.salesAmount += salesAmt;
    }
  }

  return map;
}

export function compactDayEntry(entry = {}) {
  return {
    oq: Number(entry?.orderQty ?? entry?.oq ?? 0),
    oc: Number(entry?.orderCount ?? entry?.oc ?? 0),
    pq: Number(entry?.purchaseOrderQty ?? entry?.pq ?? 0),
    pc: Number(entry?.purchaseOrderCount ?? entry?.pc ?? 0),
    pa: Number(entry?.purchaseAmount ?? entry?.pa ?? 0),
    sa: Number(entry?.salesAmount ?? entry?.sa ?? 0)
  };
}

export function expandCompactDayEntry(compact = {}) {
  return {
    orderQty: Number(compact?.oq ?? compact?.orderQty ?? 0),
    orderCount: Number(compact?.oc ?? compact?.orderCount ?? 0),
    purchaseOrderQty: Number(compact?.pq ?? compact?.purchaseOrderQty ?? 0),
    purchaseOrderCount: Number(compact?.pc ?? compact?.purchaseOrderCount ?? 0),
    purchaseAmount: Number(compact?.pa ?? compact?.purchaseAmount ?? 0),
    salesAmount: Number(compact?.sa ?? compact?.salesAmount ?? 0)
  };
}

function isNonZeroCompact(c) {
  return Boolean(c && (c.oq !== 0 || c.oc !== 0 || c.pq !== 0 || c.pc !== 0 || c.pa !== 0 || c.sa !== 0));
}

/**
 * Deterministic fast dual-32bit hash (FNV-1a + djb2) over sorted day keys & values.
 */
export function computeMonthlySummaryHash(daysObj = {}) {
  const keys = Object.keys(daysObj && typeof daysObj === 'object' ? daysObj : {}).sort();
  let payload = '';
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const c = compactDayEntry(daysObj[k]);
    if (!isNonZeroCompact(c)) continue;
    payload += `${k}:${c.oq},${c.oc},${c.pq},${c.pc},${c.pa},${c.sa}|`;
  }
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < payload.length; i++) {
    const code = payload.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2, 33) ^ code;
  }
  return `${payload.length}:${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

/**
 * Convert a monthly summary doc into the expanded daily map shape used by Calendar.jsx.
 */
export function monthlySummaryDocToDailyMap(summaryDoc) {
  const out = {};
  if (!summaryDoc || typeof summaryDoc !== 'object' || !summaryDoc.days || typeof summaryDoc.days !== 'object') {
    return out;
  }
  for (const [dateStr, compact] of Object.entries(summaryDoc.days)) {
    if (!compact || typeof compact !== 'object') continue;
    const expanded = expandCompactDayEntry(compact);
    if (
      expanded.orderQty !== 0 ||
      expanded.orderCount !== 0 ||
      expanded.purchaseOrderQty !== 0 ||
      expanded.purchaseOrderCount !== 0 ||
      expanded.purchaseAmount !== 0 ||
      expanded.salesAmount !== 0
    ) {
      out[dateStr] = expanded;
    }
  }
  return out;
}

/**
 * Build compact monthly unified summary documents keyed by 'YYYY-MM'.
 * When `targetMonths` is provided (non-empty array), generates docs strictly for those months
 * (including empty-days docs when a month's last item was deleted/moved).
 */
export function buildMonthlySummaryDocs({
  companyId = '',
  salesOrders = [],
  purchaseOrders = [],
  purchaseInvoices = [],
  salesInvoices = [],
  targetMonths = null,
  updatedAt = null
} = {}) {
  const dailyMap = buildDailyFinancialsMap({
    salesOrders,
    purchaseOrders,
    purchaseInvoices,
    salesInvoices,
    currentUser: null
  });

  const daysByMonth = {};
  for (const [dateStr, entry] of Object.entries(dailyMap)) {
    const monthKey = normalizeMonthKey(dateStr);
    if (!monthKey) continue;
    const c = compactDayEntry(entry);
    if (!isNonZeroCompact(c)) continue;
    if (!daysByMonth[monthKey]) daysByMonth[monthKey] = {};
    daysByMonth[monthKey][dateStr] = c;
  }

  let monthsToEmit;
  if (Array.isArray(targetMonths) && targetMonths.length > 0) {
    const set = new Set();
    targetMonths.forEach((m) => {
      const norm = normalizeMonthKey(m);
      if (norm) set.add(norm);
    });
    monthsToEmit = Array.from(set).sort();
  } else {
    monthsToEmit = Object.keys(daysByMonth).sort();
  }

  const stamp = updatedAt || new Date().toISOString();
  const result = {};

  for (const monthKey of monthsToEmit) {
    const rawDays = daysByMonth[monthKey] || {};
    const sortedDays = {};
    const totals = { oq: 0, oc: 0, pq: 0, pc: 0, pa: 0, sa: 0 };
    const sortedDates = Object.keys(rawDays).sort();
    for (const dStr of sortedDates) {
      const c = rawDays[dStr];
      sortedDays[dStr] = c;
      totals.oq += c.oq;
      totals.oc += c.oc;
      totals.pq += c.pq;
      totals.pc += c.pc;
      totals.pa += c.pa;
      totals.sa += c.sa;
    }
    result[monthKey] = {
      schema: CALENDAR_SUMMARY_SCHEMA,
      companyId: String(companyId || ''),
      month: monthKey,
      days: sortedDays,
      totals,
      hash: computeMonthlySummaryHash(sortedDays),
      updatedAt: stamp
    };
  }

  return result;
}

function accumulateDateMetricByCollection(list, colName) {
  const perDate = new Map();
  if (!Array.isArray(list) || list.length === 0) return perDate;

  const add = (dateStr, countDelta, valueDelta) => {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
    const prev = perDate.get(dateStr);
    if (prev) {
      prev[0] += countDelta;
      prev[1] += valueDelta;
    } else {
      perDate.set(dateStr, [countDelta, valueDelta]);
    }
  };

  if (colName === 'salesOrders') {
    for (let i = 0; i < list.length; i++) {
      const order = list[i];
      if (!isActiveSalesOrder(order)) continue;
      const dStr = getNormalizedOrderDate(order);
      if (!dStr) continue;
      add(dStr, 1, Number(getSalesOrderItemQty(order) || 0));
    }
  } else if (colName === 'purchaseOrders') {
    for (let i = 0; i < list.length; i++) {
      const pOrder = list[i];
      if (!pOrder || !pOrder.date) continue;
      if (pOrder.isDeleted === true || pOrder.status === 'deleted' || pOrder.status === 'cancelled') continue;
      const dStr = String(pOrder.date).substring(0, 10);
      add(dStr, 1, Number(calculateOrderQuantity(pOrder) || 0));
    }
  } else if (colName === 'purchaseInvoices') {
    for (let i = 0; i < list.length; i++) {
      const pinv = list[i];
      if (!pinv || !pinv.date) continue;
      if (pinv.isDeleted === true || pinv.status === 'deleted' || pinv.status === 'inactive') continue;
      const dStr = String(pinv.date).substring(0, 10);
      add(dStr, 0, Number(pinv.totalAmount || 0));
    }
  } else if (colName === 'salesInvoices') {
    for (let i = 0; i < list.length; i++) {
      const inv = list[i];
      if (!inv || !inv.date) continue;
      if (inv.isDeleted === true || inv.status === 'deleted' || inv.status === 'inactive') continue;
      const dStr = String(inv.date).substring(0, 10);
      const salesAmt = getSalesInvoiceNonDepositAmount(inv);
      if (salesAmt > 0) add(dStr, 0, salesAmt);
    }
  }

  return perDate;
}

/**
 * Diff previous and next collection arrays by per-date totals in O(N).
 * Returns sorted unique 'YYYY-MM' keys affected by create/edit/delete/date-change.
 */
export function diffAffectedMonths(prevList = [], nextList = [], colName = '') {
  if (!['salesOrders', 'purchaseOrders', 'purchaseInvoices', 'salesInvoices'].includes(colName)) {
    return [];
  }
  const prevMap = accumulateDateMetricByCollection(prevList, colName);
  const nextMap = accumulateDateMetricByCollection(nextList, colName);
  const affectedMonths = new Set();

  for (const [dateStr, prevPair] of prevMap.entries()) {
    const nextPair = nextMap.get(dateStr);
    if (!nextPair || prevPair[0] !== nextPair[0] || prevPair[1] !== nextPair[1]) {
      const m = normalizeMonthKey(dateStr);
      if (m) affectedMonths.add(m);
    }
  }
  for (const [dateStr] of nextMap.entries()) {
    if (!prevMap.has(dateStr)) {
      const m = normalizeMonthKey(dateStr);
      if (m) affectedMonths.add(m);
    }
  }

  return Array.from(affectedMonths).sort();
}

export function getCalendarFinancialsCacheKey(companyId, currentUser = null) {
  if (!companyId || companyId === 'default' || companyId === 'default_company') return null;
  const scope = isStaffRestrictedForCalendar(currentUser)
    ? `staff_${String(currentUser?.userId || currentUser?.id || currentUser?.name || 'restricted').trim()}`
    : 'all';
  return `${CACHE_PREFIX}${companyId}_${scope}`;
}

export function loadCachedDailyFinancials(companyId, currentUser = null) {
  if (typeof localStorage === 'undefined') return null;
  const key = getCalendarFinancialsCacheKey(companyId, currentUser);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.map === 'object' && parsed.map !== null) {
      return parsed.map;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCachedDailyFinancials(companyId, currentUser = null, map = {}) {
  if (typeof localStorage === 'undefined') return false;
  const key = getCalendarFinancialsCacheKey(companyId, currentUser);
  if (!key || !map || typeof map !== 'object') return false;
  try {
    const compact = {};
    for (const [dateStr, entry] of Object.entries(map)) {
      if (!entry || typeof entry !== 'object') continue;
      const orderQty = Number(entry.orderQty || 0);
      const orderCount = Number(entry.orderCount || 0);
      const purchaseOrderQty = Number(entry.purchaseOrderQty || 0);
      const purchaseOrderCount = Number(entry.purchaseOrderCount || 0);
      const purchaseAmount = Number(entry.purchaseAmount || 0);
      const salesAmount = Number(entry.salesAmount || 0);
      if (
        orderQty !== 0 ||
        orderCount !== 0 ||
        purchaseOrderQty !== 0 ||
        purchaseOrderCount !== 0 ||
        purchaseAmount !== 0 ||
        salesAmount !== 0
      ) {
        compact[dateStr] = {
          orderQty,
          orderCount,
          purchaseOrderQty,
          purchaseOrderCount,
          purchaseAmount,
          salesAmount
        };
      }
    }
    localStorage.setItem(key, JSON.stringify({ updatedAt: Date.now(), map: compact }));
    return true;
  } catch {
    return false;
  }
}

export function listCachedMonthlySummaryMonths(companyId) {
  if (typeof localStorage === 'undefined' || !companyId) return [];
  const months = new Set();
  try {
    const indexKey = `${MONTHLY_SUMMARY_INDEX_PREFIX}${companyId}`;
    const rawIdx = localStorage.getItem(indexKey);
    if (rawIdx) {
      const parsed = JSON.parse(rawIdx);
      if (Array.isArray(parsed)) {
        parsed.forEach((m) => {
          const norm = normalizeMonthKey(m);
          if (norm) months.add(norm);
        });
      }
    }
    const prefix = `${MONTHLY_SUMMARY_PREFIX}${companyId}_`;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        const norm = normalizeMonthKey(k.slice(prefix.length));
        if (norm) months.add(norm);
      }
    }
  } catch {
    // ignore storage errors
  }
  return Array.from(months).sort();
}

export function loadCachedMonthlySummary(companyId, monthKey) {
  if (typeof localStorage === 'undefined' || !companyId) return null;
  const norm = normalizeMonthKey(monthKey);
  if (!norm) return null;
  try {
    const raw = localStorage.getItem(`${MONTHLY_SUMMARY_PREFIX}${companyId}_${norm}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.schema === CALENDAR_SUMMARY_SCHEMA && parsed.days && typeof parsed.days === 'object') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function getCachedMonthlySummaryHash(companyId, monthKey) {
  const cached = loadCachedMonthlySummary(companyId, monthKey);
  return cached?.hash ? String(cached.hash) : '';
}

export function saveCachedMonthlySummary(companyId, monthKey, summaryDoc) {
  if (typeof localStorage === 'undefined' || !companyId || !summaryDoc || typeof summaryDoc !== 'object') return false;
  const norm = normalizeMonthKey(monthKey || summaryDoc.month);
  if (!norm) return false;
  try {
    const key = `${MONTHLY_SUMMARY_PREFIX}${companyId}_${norm}`;
    localStorage.setItem(key, JSON.stringify({ ...summaryDoc, month: norm, schema: CALENDAR_SUMMARY_SCHEMA }));
    const indexKey = `${MONTHLY_SUMMARY_INDEX_PREFIX}${companyId}`;
    const existing = listCachedMonthlySummaryMonths(companyId);
    if (!existing.includes(norm)) {
      existing.push(norm);
      existing.sort();
      localStorage.setItem(indexKey, JSON.stringify(existing));
    }
    return true;
  } catch {
    return false;
  }
}

export function clearCachedMonthlySummaries(companyId) {
  if (typeof localStorage === 'undefined' || !companyId) return;
  const prefix = `${MONTHLY_SUMMARY_PREFIX}${companyId}_`;
  const indexKey = `${MONTHLY_SUMMARY_INDEX_PREFIX}${companyId}`;
  try {
    const keysToRemove = [indexKey];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

export function clearCachedDailyFinancials(companyId) {
  if (typeof localStorage === 'undefined' || !companyId) return;
  const prefix = `${CACHE_PREFIX}${companyId}_`;
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
  clearCachedMonthlySummaries(companyId);
}

/**
 * salesInvoices가 아직 IndexedDB/서버에서 하이드레이션되기 전에는
 * 캐시된 일별 매출(salesAmount)을 즉시 표시하고, 준비가 끝나면 실시간 맵으로 전환한다.
 */
export function mergeLiveAndCachedDailyFinancials({
  liveMap = {},
  cachedMap = null,
  isSalesInvoicesReady = true,
  isSalesOrdersReady = false
} = {}) {
  if (isSalesInvoicesReady || !cachedMap || typeof cachedMap !== 'object') {
    return liveMap || {};
  }
  const merged = {};
  const allDates = new Set([...Object.keys(cachedMap), ...Object.keys(liveMap || {})]);
  for (const dateStr of allDates) {
    const live = liveMap?.[dateStr] || null;
    const cached = cachedMap?.[dateStr] || null;
    if (!cached) {
      merged[dateStr] = live;
      continue;
    }
    if (!live) {
      if (isSalesOrdersReady) {
        const nextEntry = { ...cached, orderQty: 0, orderCount: 0 };
        if (
          nextEntry.purchaseOrderQty ||
          nextEntry.purchaseOrderCount ||
          nextEntry.purchaseAmount ||
          nextEntry.salesAmount
        ) {
          merged[dateStr] = nextEntry;
        }
      } else {
        merged[dateStr] = { ...cached };
      }
      continue;
    }
    merged[dateStr] = {
      orderQty: isSalesOrdersReady ? (live.orderQty || 0) : (live.orderQty || cached.orderQty || 0),
      orderCount: isSalesOrdersReady ? (live.orderCount || 0) : (live.orderCount || cached.orderCount || 0),
      purchaseOrderQty: live.purchaseOrderQty || cached.purchaseOrderQty || 0,
      purchaseOrderCount: live.purchaseOrderCount || cached.purchaseOrderCount || 0,
      purchaseAmount: live.purchaseAmount || cached.purchaseAmount || 0,
      salesAmount: live.salesAmount > 0 ? live.salesAmount : (cached.salesAmount || 0)
    };
  }
  return merged;
}
