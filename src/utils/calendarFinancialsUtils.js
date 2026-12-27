/**
 * Shared daily financials aggregation & instant localStorage cache helpers
 * for the Calendar dashboard (수주/발주/매입/매출).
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

function isPlatformAdminSupport(user) {
  return Boolean(
    user?.authUid &&
    (user.authRole === 'platform_admin' || user.isPlatformAdmin === true) &&
    user.isPlatformSupportMode
  );
}

function isRestrictedStaffUser(user) {
  if (!user || typeof user !== 'object') return false;
  if (user.role === 'partner') return false;
  if (isCompanyAdminIdentity(user) || isPlatformAdminSupport(user)) return false;
  return Boolean(String(user.name || '').trim());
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

/**
 * 일별 4대 현황(수주, 발주, 매입, 매출) 집계 맵 (단일 패스 O(N))
 */
export function buildDailyFinancialsMap({
  salesOrders = [],
  purchaseOrders = [],
  purchaseInvoices = [],
  salesInvoices = [],
  currentUser = null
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
  const restricted = isRestrictedStaffUser(currentUser);
  for (let i = 0; i < (salesOrders?.length || 0); i++) {
    const order = salesOrders[i];
    if (!isActiveSalesOrder(order)) continue;
    const dStr = getNormalizedOrderDate(order);
    if (!dStr) continue;
    if (!matchesSalesOrderStaff(order, 'all', { currentUser, isRestricted: restricted })) continue;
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
    const entry = getEntry(invDate);

    const hasItems = Array.isArray(inv.items) && inv.items.length > 0;
    const isPureDep = inv.isDepositOnly || (inv.type === 'deposit') || (!hasItems && (inv.memo === '입금전표' || inv.memo?.includes('입금')));

    if (!isPureDep) {
      let itemsTotal = 0;
      if (hasItems) {
        for (let j = 0; j < inv.items.length; j++) {
          const item = inv.items[j];
          itemsTotal += Number(item?.total) || (Number(item?.qty || 0) * Number(item?.price || 0));
        }
      } else {
        itemsTotal = (Array.isArray(inv.items) && inv.items.length === 0) ? 0 : Number(inv.totalAmount || 0);
      }
      if (itemsTotal > 0) {
        entry.salesAmount += itemsTotal;
      }
    }
  }

  return map;
}

export function getCalendarFinancialsCacheKey(companyId, currentUser = null) {
  if (!companyId || companyId === 'default' || companyId === 'default_company') return null;
  const scope = isRestrictedStaffUser(currentUser)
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
}

/**
 * salesInvoices가 아직 IndexedDB/서버에서 하이드레이션되기 전에는
 * 캐시된 일별 매출(salesAmount)을 즉시 표시하고, 준비가 끝나면 실시간 맵으로 전환한다.
 */
export function mergeLiveAndCachedDailyFinancials({
  liveMap = {},
  cachedMap = null,
  isSalesInvoicesReady = true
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
      merged[dateStr] = { ...cached };
      continue;
    }
    merged[dateStr] = {
      orderQty: live.orderQty || cached.orderQty || 0,
      orderCount: live.orderCount || cached.orderCount || 0,
      purchaseOrderQty: live.purchaseOrderQty || cached.purchaseOrderQty || 0,
      purchaseOrderCount: live.purchaseOrderCount || cached.purchaseOrderCount || 0,
      purchaseAmount: live.purchaseAmount || cached.purchaseAmount || 0,
      salesAmount: live.salesAmount > 0 ? live.salesAmount : (cached.salesAmount || 0)
    };
  }
  return merged;
}
