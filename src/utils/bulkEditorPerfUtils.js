export const BULK_ROW_HEIGHT = 39;
export const BULK_OVERSCAN = 10;

export const NON_SEARCHABLE_KEYS = new Set([
  'id',
  'companyId',
  'photo',
  'photos',
  'image',
  'images',
  'thumbnail',
  'nameHistory',
  'updatedAt',
  'createdAt'
]);

/**
 * Computes the visible vertical row window and top/bottom spacer heights
 * for fixed-height row virtualization inside a scrollable table wrapper.
 */
export function computeVirtualWindow({
  scrollTop = 0,
  viewportHeight = 600,
  totalRows = 0,
  rowHeight = BULK_ROW_HEIGHT,
  overscan = BULK_OVERSCAN
} = {}) {
  const safeTotal = Math.max(0, Math.floor(Number(totalRows) || 0));
  const safeRowHeight = Math.max(1, Number(rowHeight) || BULK_ROW_HEIGHT);
  const safeScrollTop = Math.max(0, Number(scrollTop) || 0);
  const safeViewport = Math.max(safeRowHeight, Number(viewportHeight) || 600);
  const safeOverscan = Math.max(0, Math.floor(Number(overscan) || 0));

  if (safeTotal === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0
    };
  }

  const rawStart = Math.floor(safeScrollTop / safeRowHeight) - safeOverscan;
  const rawEnd = Math.ceil((safeScrollTop + safeViewport) / safeRowHeight) + safeOverscan;

  const startIndex = Math.max(0, Math.min(safeTotal, rawStart));
  const endIndex = Math.max(startIndex, Math.min(safeTotal, rawEnd));

  return {
    startIndex,
    endIndex,
    topSpacerHeight: startIndex * safeRowHeight,
    bottomSpacerHeight: Math.max(0, (safeTotal - endIndex) * safeRowHeight)
  };
}

/**
 * Builds an O(1) lookup Map from stringified row id to array index.
 */
export function buildRowIndexMap(rows = []) {
  const map = new Map();
  if (!Array.isArray(rows)) return map;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row && row.id !== undefined && row.id !== null) {
      map.set(String(row.id), i);
    }
  }
  return map;
}

function isSearchablePrimitiveValue(val) {
  if (val === undefined || val === null) return false;
  const t = typeof val;
  if (t !== 'string' && t !== 'number' && t !== 'boolean') return false;
  if (t === 'string') {
    if (val.length === 0 || val.length > 500) return false;
    if (val.startsWith('data:')) return false;
  }
  return true;
}

/**
 * Fast row search restricted to active/allowed primitive fields, skipping
 * base64 images, photo arrays, nested objects, and metadata blobs.
 */
export function filterBulkSearchRows({
  rows = [],
  searchTerm = '',
  activeColumnFields = [],
  isChosungOnlyFn,
  convertEnToKoFn,
  matchesInitialSoundFn,
  getChosungFn
} = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const term = String(searchTerm || '').trim().toLowerCase();
  if (!term) return rows;

  const isChosung = typeof isChosungOnlyFn === 'function' ? isChosungOnlyFn(term) : false;
  const convertedTerm =
    typeof convertEnToKoFn === 'function' ? String(convertEnToKoFn(term) || '').toLowerCase() : '';
  const hasExplicitFields = Array.isArray(activeColumnFields) && activeColumnFields.length > 0;
  const allowedFields = hasExplicitFields
    ? activeColumnFields.filter((f) => f && !NON_SEARCHABLE_KEYS.has(f))
    : null;

  return rows.filter((item) => {
    if (!item || typeof item !== 'object') return false;

    const matchValue = (val) => {
      if (!isSearchablePrimitiveValue(val)) return false;
      const valStr = String(val).toLowerCase();
      if (valStr.includes(term)) return true;
      if (convertedTerm && valStr.includes(convertedTerm)) return true;
      if (typeof matchesInitialSoundFn === 'function') {
        if (matchesInitialSoundFn(valStr, term)) return true;
        if (convertedTerm && matchesInitialSoundFn(valStr, convertedTerm)) return true;
      }
      if (isChosung && typeof getChosungFn === 'function') {
        const chosungVal = String(getChosungFn(valStr) || '').toLowerCase();
        if (chosungVal.includes(term)) return true;
      }
      return false;
    };

    if (allowedFields) {
      for (let i = 0; i < allowedFields.length; i++) {
        if (matchValue(item[allowedFields[i]])) return true;
      }
      return false;
    }

    const keys = Object.keys(item);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (NON_SEARCHABLE_KEYS.has(k)) continue;
      if (matchValue(item[k])) return true;
    }
    return false;
  });
}
