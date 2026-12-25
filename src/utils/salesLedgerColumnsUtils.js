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

/**
 * Ideal, minimum readable width, and relative grow weights for PC SalesLedger columns.
 * Sum(min) = 856px, Sum(ideal) = 1207px.
 * - Container >= totalBase: extra space distributes smoothly by `grow`.
 * - totalMin <= Container < totalBase: slack shrinks smoothly & cell padding/font auto-compact (zero horizontal scroll).
 * - Container < totalMin: columns clamp at `min` and horizontal scroll ("오른쪽 더보기") activates.
 */
export const PC_COLUMN_WIDTH_SPECS = {
  date: { ideal: 88, min: 72, grow: 0.4 },
  manager: { ideal: 72, min: 52, grow: 0.5 },
  partner: { ideal: 118, min: 78, grow: 1.4 },
  name: { ideal: 165, min: 100, grow: 2.2 },
  spec: { ideal: 84, min: 48, grow: 0.9 },
  qty: { ideal: 56, min: 42, grow: 0.3 },
  price: { ideal: 76, min: 56, grow: 0.6 },
  supplyValue: { ideal: 86, min: 64, grow: 0.7 },
  total: { ideal: 88, min: 66, grow: 0.7 },
  received: { ideal: 84, min: 62, grow: 0.7 },
  balance: { ideal: 94, min: 70, grow: 0.8 },
  creator: { ideal: 68, min: 50, grow: 0.4 },
  createdAt: { ideal: 64, min: 48, grow: 0.3 },
  updatedAt: { ideal: 64, min: 48, grow: 0.3 }
};

export function computeAutoFitColumnLayout({
  containerWidth = 0,
  visibleKeys = [],
  manualWidths = {},
  specs = PC_COLUMN_WIDTH_SPECS
} = {}) {
  const keys = (Array.isArray(visibleKeys) ? visibleKeys : []).filter((k) => Boolean(k));
  if (keys.length === 0) {
    return {
      widths: {},
      tableWidth: 0,
      needsHorizontalScroll: false,
      cellPaddingX: 7,
      cellPaddingY: 5,
      fontSizePx: 13
    };
  }

  const manual = manualWidths && typeof manualWidths === 'object' ? manualWidths : {};
  const baseWidths = {};
  const minWidths = {};
  let totalBase = 0;
  let totalMin = 0;

  keys.forEach((k) => {
    const spec = specs[k] || { ideal: 80, min: 50, grow: 0.5 };
    const hasManual = Number.isFinite(Number(manual[k])) && Number(manual[k]) > 0;
    const base = hasManual ? Math.max(spec.min, Math.round(Number(manual[k]))) : spec.ideal;
    const minW = hasManual ? Math.max(spec.min, Math.round(Number(manual[k]))) : spec.min;
    baseWidths[k] = base;
    minWidths[k] = minW;
    totalBase += base;
    totalMin += minW;
  });

  const avail = Math.floor(Number(containerWidth) || 0);
  if (avail <= 0) {
    return {
      widths: { ...baseWidths },
      tableWidth: totalBase,
      needsHorizontalScroll: false,
      cellPaddingX: 7,
      cellPaddingY: 5,
      fontSizePx: 13
    };
  }

  // Case A: Plenty of space -> distribute extra space weighted by `grow`
  if (avail >= totalBase) {
    const extra = avail - totalBase;
    const totalGrow = keys.reduce((sum, k) => sum + ((specs[k]?.grow) || 0.5), 0) || keys.length;
    const widths = {};
    let allocated = 0;
    keys.forEach((k) => {
      const share = Math.floor((extra * ((specs[k]?.grow) || 0.5)) / totalGrow);
      widths[k] = baseWidths[k] + share;
      allocated += widths[k];
    });
    const remainder = avail - allocated;
    const growTarget = keys.includes('name') ? 'name' : keys[keys.length - 1];
    widths[growTarget] += remainder;

    return {
      widths,
      tableWidth: avail,
      needsHorizontalScroll: false,
      cellPaddingX: 7,
      cellPaddingY: 5,
      fontSizePx: 13
    };
  }

  // Case B: Medium width -> compress column slack + tighten padding & font size (no horizontal scroll)
  if (avail >= totalMin) {
    const totalSlack = Math.max(1, totalBase - totalMin);
    const deficit = totalBase - avail;
    const compression = Math.min(1, Math.max(0, deficit / totalSlack));
    const widths = {};
    let allocated = 0;

    keys.forEach((k) => {
      const slack = Math.max(0, baseWidths[k] - minWidths[k]);
      const cut = Math.floor((deficit * slack) / totalSlack);
      widths[k] = Math.max(minWidths[k], baseWidths[k] - cut);
      allocated += widths[k];
    });

    // Fix integer rounding so sum(widths) === avail without dropping below minWidths
    let diff = allocated - avail;
    const shrinkOrder = [...keys].sort(
      (a, b) => (widths[b] - minWidths[b]) - (widths[a] - minWidths[a])
    );
    let guard = 0;
    while (diff > 0 && guard < keys.length * 4) {
      let shrunkAny = false;
      for (const k of shrinkOrder) {
        if (diff <= 0) break;
        if (widths[k] > minWidths[k]) {
          widths[k] -= 1;
          diff -= 1;
          shrunkAny = true;
        }
      }
      if (!shrunkAny) break;
      guard += 1;
    }

    const cellPaddingX = Math.max(2, Math.round(7 - compression * 4.5));
    const cellPaddingY = Math.max(4, Math.round(5 - compression * 1));
    const fontSizePx = Number((13 - compression * 1.2).toFixed(1));

    return {
      widths,
      tableWidth: avail,
      needsHorizontalScroll: false,
      cellPaddingX,
      cellPaddingY,
      fontSizePx
    };
  }

  // Case C: Too narrow -> clamp at readable minimums and enable horizontal scroll hints
  return {
    widths: { ...minWidths },
    tableWidth: totalMin,
    needsHorizontalScroll: true,
    cellPaddingX: 2,
    cellPaddingY: 4,
    fontSizePx: 11.8
  };
}
