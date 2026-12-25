/**
 * Shared column visibility configuration & persistence helpers for SalesLedger (PC & Mobile).
 * Stores column show/hide preferences per tenant/user in localStorage under `lx_sales_ledger_cols_*`.
 */

export const PC_SALES_LEDGER_COLUMNS = [
  { key: 'date', label: '거래일자', defaultVisible: true },
  { key: 'manager', label: '담당직원', defaultVisible: true },
  { key: 'partner', label: '거래처명', defaultVisible: true },
  { key: 'name', label: '상품명', defaultVisible: true },
  { key: 'spec', label: '규격', defaultVisible: true },
  { key: 'qty', label: '수량', defaultVisible: true },
  { key: 'price', label: '단가', defaultVisible: true },
  { key: 'supplyValue', label: '공급가액', defaultVisible: true },
  { key: 'total', label: '합계액', defaultVisible: true },
  { key: 'received', label: '입금액', defaultVisible: true },
  { key: 'balance', label: '잔액', defaultVisible: true },
  { key: 'creator', label: '발행자', defaultVisible: true },
  { key: 'createdAt', label: '최초 발행', defaultVisible: true },
  { key: 'updatedAt', label: '최종 수정', defaultVisible: true }
];

export const MOBILE_SALES_LEDGER_COLUMNS = [
  { key: 'date', label: '거래일자', defaultVisible: true },
  { key: 'manager', label: '담당직원', defaultVisible: true },
  { key: 'partner', label: '거래처명', defaultVisible: true },
  { key: 'name', label: '상품명', defaultVisible: true },
  { key: 'spec', label: '규격', defaultVisible: true },
  { key: 'price', label: '단가', defaultVisible: true },
  { key: 'qty', label: '수량', defaultVisible: true },
  { key: 'total', label: '합계액', defaultVisible: true },
  { key: 'received', label: '입금액', defaultVisible: true },
  { key: 'balance', label: '잔액', defaultVisible: true }
];

export function getDefaultVisibleColumns(columns = PC_SALES_LEDGER_COLUMNS) {
  const result = {};
  (Array.isArray(columns) ? columns : []).forEach((col) => {
    if (col && col.key) {
      result[col.key] = col.defaultVisible !== false;
    }
  });
  return result;
}

export function normalizeVisibleColumns(raw, columns = PC_SALES_LEDGER_COLUMNS) {
  const defaults = getDefaultVisibleColumns(columns);
  const list = Array.isArray(columns) ? columns : [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }

  const normalized = {};
  let visibleCount = 0;
  list.forEach((col) => {
    if (!col || !col.key) return;
    const isVis = typeof raw[col.key] === 'boolean' ? raw[col.key] : defaults[col.key];
    normalized[col.key] = Boolean(isVis);
    if (normalized[col.key]) visibleCount += 1;
  });

  if (visibleCount === 0) {
    return defaults;
  }
  return normalized;
}

export function getVisibleColumnCount(visibleMap, columns = PC_SALES_LEDGER_COLUMNS) {
  const normalized = normalizeVisibleColumns(visibleMap, columns);
  return (Array.isArray(columns) ? columns : []).reduce(
    (count, col) => count + (col && col.key && normalized[col.key] ? 1 : 0),
    0
  );
}

export function getHiddenColumnCount(visibleMap, columns = PC_SALES_LEDGER_COLUMNS) {
  const total = (Array.isArray(columns) ? columns : []).filter((col) => col && col.key).length;
  return Math.max(0, total - getVisibleColumnCount(visibleMap, columns));
}

export function toggleVisibleColumn(current, key, columns = PC_SALES_LEDGER_COLUMNS) {
  const normalized = normalizeVisibleColumns(current, columns);
  if (!key || !(key in normalized)) {
    return { next: normalized, blocked: false };
  }

  const currentlyVisible = Boolean(normalized[key]);
  if (currentlyVisible && getVisibleColumnCount(normalized, columns) <= 1) {
    return { next: normalized, blocked: true };
  }

  return {
    next: {
      ...normalized,
      [key]: !currentlyVisible
    },
    blocked: false
  };
}

function sanitizeKeySegment(val, fallback) {
  const s = String(val ?? '').trim();
  if (!s) return fallback;
  return s.replace(/[^a-zA-Z0-9._@-]/g, '_');
}

export function getSalesLedgerColumnsStorageKey(currentUser = null, variant = 'pc') {
  const safeVariant = variant === 'mobile' ? 'mobile' : 'pc';
  const companyId = sanitizeKeySegment(currentUser?.companyId, 'global');
  const userSlug = sanitizeKeySegment(
    currentUser?.userId || currentUser?.uid || currentUser?.authUid || currentUser?.id || currentUser?.name,
    'default'
  );
  return `lx_sales_ledger_cols_${safeVariant}_${companyId}_${userSlug}`;
}

export function loadSalesLedgerVisibleColumns(currentUser = null, columns = PC_SALES_LEDGER_COLUMNS, variant = 'pc') {
  const defaults = getDefaultVisibleColumns(columns);
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const key = getSalesLedgerColumnsStorageKey(currentUser, variant);
    const raw = localStorage.getItem(key);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return normalizeVisibleColumns(parsed, columns);
  } catch {
    return defaults;
  }
}

export function saveSalesLedgerVisibleColumns(currentUser = null, visibleMap, columns = PC_SALES_LEDGER_COLUMNS, variant = 'pc') {
  const normalized = normalizeVisibleColumns(visibleMap, columns);
  if (typeof localStorage === 'undefined') return normalized;
  try {
    const key = getSalesLedgerColumnsStorageKey(currentUser, variant);
    localStorage.setItem(key, JSON.stringify(normalized));
  } catch {}
  return normalized;
}
