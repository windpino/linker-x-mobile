const BUNDLE_LABEL_MAP = {
  salesInvoices: '매출전표',
  purchaseInvoices: '매입전표',
  salesOrders: '수주',
  purchaseOrders: '발주',
  inventoryTransferHistory: '재고이동',
  inventoryAdjustments: '재고조정',
  partners: '거래처',
  products: '품목',
  categories: '품목분류',
  warehouses: '창고',
  vehicles: '차량',
  vehicleLogs: '차량일지',
  staffList: '직원',
  schedules: '일정',
  accounts: '계좌',
  specialPrices: '특별단가',
  quotations: '견적서',
  expenses: '경비',
  actionLogs: '활동로그'
};

export function formatStorageBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? mb.toFixed(1) : mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function estimateUtf8Bytes(value) {
  let str;
  if (typeof value === 'string') {
    str = value;
  } else {
    try {
      str = JSON.stringify(value ?? null);
    } catch {
      return 0;
    }
  }
  if (!str) return 0;
  if (typeof Buffer !== 'undefined' && typeof Buffer.byteLength === 'function') {
    return Buffer.byteLength(str, 'utf8');
  }
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return unescape(encodeURIComponent(str)).length;
}

export function classifyStorageSubcollection(subcolName = '', docId = '') {
  const sub = String(subcolName || '').trim();
  const rawDocId = String(docId || '').trim();

  if (sub === 'bundles') {
    const baseKey = rawDocId.replace(/_chunk_\d+$/, '');
    const label = BUNDLE_LABEL_MAP[baseKey] || (baseKey || '업무데이터');
    return { bucket: 'bundles', detailKey: baseKey || 'bundles', label };
  }
  if (sub === 'serverBackups') {
    return { bucket: 'serverBackups', detailKey: 'serverBackups', label: '서버백업' };
  }
  if (['settings', 'operations', 'userDashboardConfig', 'metadata', 'billing'].includes(sub)) {
    const key = sub === 'settings' && rawDocId === 'inventory' ? 'inventory' : sub;
    const label = key === 'inventory' ? '창고재고' : sub === 'operations' ? '대용량스냅샷' : '재고·설정';
    return { bucket: 'settingsAndOps', detailKey: key, label };
  }
  const legacyLabel = BUNDLE_LABEL_MAP[sub] || (sub || '기타');
  return { bucket: 'other', detailKey: sub || 'other', label: legacyLabel };
}

export function getStorageCapacityLevel(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 50 * 1024 * 1024) return { label: '대용량', color: '#dc2626', bg: '#fee2e2', barColor: '#ef4444' };
  if (n >= 20 * 1024 * 1024) return { label: '주의', color: '#d97706', bg: '#fef3c7', barColor: '#f59e0b' };
  if (n >= 5 * 1024 * 1024) return { label: '보통', color: '#2563eb', bg: '#dbeafe', barColor: '#3b82f6' };
  return { label: '여유', color: '#059669', bg: '#dcfce7', barColor: '#10b981' };
}

export function computeCompanyStorageSummary(companies = [], storageByCompanyId = {}) {
  const list = Array.isArray(companies) ? companies : [];
  const storageMap = (storageByCompanyId && typeof storageByCompanyId === 'object') ? storageByCompanyId : {};

  let totalBytes = 0;
  let totalDocs = 0;
  let totalItems = 0;
  let measuredCount = 0;
  let maxCompanyBytes = 0;

  const rawRows = list.map((c) => {
    const companyId = String(c?.id || '');
    const stat = storageMap[companyId] || null;
    const measured = Boolean(stat && typeof stat === 'object' && Number.isFinite(Number(stat.totalBytes)));
    const bytes = measured ? Math.max(0, Number(stat.totalBytes) || 0) : 0;
    const docCount = measured ? Math.max(0, Number(stat.docCount) || 0) : 0;
    const itemCount = measured ? Math.max(0, Number(stat.itemCount) || 0) : 0;
    const buckets = {
      bundles: Math.max(0, Number(stat?.buckets?.bundles) || 0),
      serverBackups: Math.max(0, Number(stat?.buckets?.serverBackups) || 0),
      settingsAndOps: Math.max(0, Number(stat?.buckets?.settingsAndOps) || 0),
      other: Math.max(0, Number(stat?.buckets?.other) || 0)
    };
    const topCollections = Array.isArray(stat?.topCollections) ? stat.topCollections.slice(0, 5) : [];

    if (measured) {
      measuredCount += 1;
      totalBytes += bytes;
      totalDocs += docCount;
      totalItems += itemCount;
      if (bytes > maxCompanyBytes) maxCompanyBytes = bytes;
    }

    return {
      companyId,
      companyName: c?.name || c?.companyName || companyId || '회원사',
      ceo: c?.ceo || '-',
      category: c?.category || '일반',
      status: c?.status || 'active',
      measured,
      totalBytes: bytes,
      docCount,
      itemCount,
      buckets,
      topCollections,
      truncated: Boolean(stat?.truncated),
      measuredAt: stat?.measuredAt || null,
      level: getStorageCapacityLevel(bytes)
    };
  });

  const rows = rawRows.map((row) => ({
    ...row,
    sharePct: totalBytes > 0 && row.measured ? Number(((row.totalBytes / totalBytes) * 100).toFixed(1)) : 0,
    barPct: maxCompanyBytes > 0 && row.measured
      ? Math.max(row.totalBytes > 0 ? 4 : 0, Math.round((row.totalBytes / maxCompanyBytes) * 100))
      : 0
  }));

  rows.sort((a, b) => {
    if (a.measured !== b.measured) return a.measured ? -1 : 1;
    if (b.totalBytes !== a.totalBytes) return b.totalBytes - a.totalBytes;
    return String(a.companyName).localeCompare(String(b.companyName), 'ko');
  });

  return {
    totalBytes,
    totalDocs,
    totalItems,
    measuredCount,
    companyCount: list.length,
    maxCompanyBytes,
    rows
  };
}
