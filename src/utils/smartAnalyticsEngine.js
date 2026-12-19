export const ANALYTICS_SERIES_COLORS = [
  '#3b82f6', // Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#a855f7', // Purple
  '#06b6d4', // Cyan
  '#f43f5e'  // Rose
];

export const DATE_RANGE_PRESETS = [
  { key: '7d', label: '7일' },
  { key: '30d', label: '30일' },
  { key: '90d', label: '90일' },
  { key: '365d', label: '1년' },
  { key: 'all', label: '전체' }
];

function toDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateStr(str) {
  const clean = String(str || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function shiftDateStr(dateStr, deltaDays) {
  const dt = parseDateStr(dateStr);
  if (!dt) return dateStr;
  dt.setDate(dt.getDate() + deltaDays);
  return toDateStr(dt);
}

function diffDaysInclusive(startStr, endStr) {
  const a = parseDateStr(startStr);
  const b = parseDateStr(endStr);
  if (!a || !b) return 1;
  const diff = Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, diff + 1);
}

function listDatesBetween(startStr, endStr, maxPoints = 120) {
  const a = parseDateStr(startStr);
  const b = parseDateStr(endStr);
  if (!a || !b || a > b) return [];
  const totalDays = diffDaysInclusive(startStr, endStr);
  if (totalDays <= maxPoints) {
    const out = [];
    const cur = new Date(a);
    while (cur <= b) {
      const ds = toDateStr(cur);
      out.push({ startDate: ds, endDate: ds, label: ds.slice(5).replace('-', '.') });
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }
  const bucketSize = Math.ceil(totalDays / maxPoints);
  const out = [];
  const cur = new Date(a);
  while (cur <= b) {
    const bucketStart = toDateStr(cur);
    const end = new Date(cur);
    end.setDate(end.getDate() + bucketSize - 1);
    if (end > b) end.setTime(b.getTime());
    const bucketEnd = toDateStr(end);
    out.push({
      startDate: bucketStart,
      endDate: bucketEnd,
      label: bucketStart.slice(5).replace('-', '.')
    });
    cur.setDate(cur.getDate() + bucketSize);
  }
  return out;
}

export function normalizeRecordDate(rawDate) {
  if (!rawDate) return '';
  if (typeof rawDate === 'string') {
    const m = rawDate.match(/(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  if (typeof rawDate?.toDate === 'function') {
    try { return toDateStr(rawDate.toDate()); } catch { return ''; }
  }
  if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
    return toDateStr(rawDate);
  }
  return '';
}

export function formatCompactKoreanCurrency(value, unit = '원') {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (unit === '건') {
    return `${sign}${Math.round(abs).toLocaleString()}건`;
  }
  if (abs >= 100000000) {
    return `${sign}${(abs / 100000000).toFixed(2).replace(/\.?0+$/, '')}억원`;
  }
  if (abs >= 10000) {
    const man = abs / 10000;
    return `${sign}${man >= 100 ? Math.round(man).toLocaleString() : man.toFixed(1).replace(/\.0$/, '')}만원`;
  }
  return `${sign}${Math.round(abs).toLocaleString()}${unit}`;
}

export function formatSignedPct(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(Number(pct))) return null;
  const n = Number(pct);
  const arrow = n > 0 ? '▲' : n < 0 ? '▼' : '•';
  return `${arrow} ${Math.abs(n).toFixed(1)}%`;
}

export function resolveEffectivePreset(preset, records = [], referenceDate = null) {
  if (preset && preset !== 'auto') return preset;
  const refStr = normalizeRecordDate(referenceDate) || toDateStr(new Date());
  const validDates = (Array.isArray(records) ? records : [])
    .map(r => normalizeRecordDate(r?.date))
    .filter(Boolean);
  if (validDates.length === 0) return '30d';
  const start30 = shiftDateStr(refStr, -29);
  const hasIn30 = validDates.some(d => d >= start30 && d <= refStr);
  return hasIn30 ? '30d' : 'all';
}

export function resolveAnalyticsDateWindow(preset = '30d', records = [], referenceDate = null) {
  const refStr = normalizeRecordDate(referenceDate) || toDateStr(new Date());
  const validDates = (Array.isArray(records) ? records : [])
    .map(r => normalizeRecordDate(r?.date))
    .filter(Boolean)
    .sort();

  const minDate = validDates[0] || shiftDateStr(refStr, -29);
  const maxDate = validDates[validDates.length - 1] || refStr;

  let startDate = shiftDateStr(refStr, -29);
  let endDate = refStr;

  if (preset === '7d') {
    endDate = maxDate > refStr ? maxDate : refStr;
    startDate = shiftDateStr(endDate, -6);
  } else if (preset === '30d') {
    endDate = maxDate > refStr ? maxDate : refStr;
    startDate = shiftDateStr(endDate, -29);
  } else if (preset === '90d') {
    endDate = maxDate > refStr ? maxDate : refStr;
    startDate = shiftDateStr(endDate, -89);
  } else if (preset === '365d') {
    endDate = maxDate > refStr ? maxDate : refStr;
    startDate = shiftDateStr(endDate, -364);
  } else if (preset === 'all') {
    startDate = minDate;
    endDate = maxDate;
  }

  const spanDays = diffDaysInclusive(startDate, endDate);
  const prevEndDate = shiftDateStr(startDate, -1);
  const prevStartDate = shiftDateStr(prevEndDate, -(spanDays - 1));

  return {
    preset,
    startDate,
    endDate,
    spanDays,
    prevStartDate,
    prevEndDate
  };
}

function calcDeltaPct(current, previous) {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) {
    if (cur === 0) return 0;
    return null;
  }
  return Number((((cur - prev) / Math.abs(prev)) * 100).toFixed(1));
}

function aggregateTopBars(recs, keyFn, limit = 6, multiplier = 1) {
  const map = new Map();
  for (const r of recs) {
    const key = String(keyFn(r) || '미분류').trim() || '미분류';
    const prev = map.get(key) || { label: key, value: 0, count: 0 };
    prev.value += Number(r.amount) || 0;
    prev.count += Number(r.count) || 0;
    map.set(key, prev);
  }
  const sorted = Array.from(map.values()).sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    if (b.count !== a.count) return b.count - a.count;
    return a.label.localeCompare(b.label, 'ko');
  });
  const total = sorted.reduce((s, item) => s + item.value, 0);
  const top = sorted.slice(0, limit);
  const maxVal = Math.max(1, ...top.map(item => Math.max(item.value, item.value * multiplier)));
  return top.map((item, idx) => ({
    ...item,
    projectedValue: item.value * multiplier,
    sharePct: total > 0 ? Number(((item.value / total) * 100).toFixed(1)) : 0,
    barPct: item.value > 0 ? Math.max(4, Math.round((item.value / maxVal) * 100)) : 0,
    projectedBarPct: item.value * multiplier > 0 ? Math.max(4, Math.round(((item.value * multiplier) / maxVal) * 100)) : 0,
    color: ANALYTICS_SERIES_COLORS[idx % ANALYTICS_SERIES_COLORS.length]
  }));
}

export function computeSmartAnalyticsState({
  records = [],
  preset = '30d',
  activeFilter = null,
  drillCategory = null,
  hiddenSeries = [],
  zoomRange = null,
  comparePrevious = false,
  whatIfPct = 0,
  referenceDate = null
}) {
  const safeRecords = (Array.isArray(records) ? records : [])
    .map((r) => ({
      id: r?.id ?? '',
      date: normalizeRecordDate(r?.date),
      amount: Number(r?.amount) || 0,
      count: Number(r?.count ?? 1) || 0,
      primaryGroup: String(r?.primaryGroup || '미지정').trim() || '미지정',
      category: String(r?.category || '기타').trim() || '기타',
      subItem: String(r?.subItem || r?.category || '기타').trim() || '기타',
      seriesKey: String(r?.seriesKey || r?.primaryGroup || '전체').trim() || '전체'
    }))
    .filter((r) => Boolean(r.date));

  const windowInfo = resolveAnalyticsDateWindow(preset, safeRecords, referenceDate);
  const { startDate, endDate, prevStartDate, prevEndDate, spanDays } = windowInfo;

  const baseCurrentRecords = safeRecords.filter(r => r.date >= startDate && r.date <= endDate);

  const allBuckets = listDatesBetween(startDate, endDate, 90);
  const totalBucketCount = allBuckets.length;

  let effectiveStartDate = startDate;
  let effectiveEndDate = endDate;
  let effectivePrevStartDate = prevStartDate;
  let effectivePrevEndDate = prevEndDate;
  let visibleBuckets = allBuckets;
  let isZoomed = false;

  if (
    zoomRange &&
    totalBucketCount >= 2 &&
    Number.isInteger(zoomRange.startIdx) &&
    Number.isInteger(zoomRange.endIdx)
  ) {
    const sIdx = Math.max(0, Math.min(totalBucketCount - 2, Math.min(zoomRange.startIdx, zoomRange.endIdx)));
    const eIdx = Math.max(sIdx + 1, Math.min(totalBucketCount - 1, Math.max(zoomRange.startIdx, zoomRange.endIdx)));
    if (sIdx > 0 || eIdx < totalBucketCount - 1) {
      isZoomed = true;
      visibleBuckets = allBuckets.slice(sIdx, eIdx + 1);
      effectiveStartDate = visibleBuckets[0].startDate;
      effectiveEndDate = visibleBuckets[visibleBuckets.length - 1].endDate;
      const zoomedDays = diffDaysInclusive(effectiveStartDate, effectiveEndDate);
      effectivePrevEndDate = shiftDateStr(effectiveStartDate, -1);
      effectivePrevStartDate = shiftDateStr(effectivePrevEndDate, -(zoomedDays - 1));
    }
  }

  const currentWindowRecords = isZoomed
    ? baseCurrentRecords.filter(r => r.date >= effectiveStartDate && r.date <= effectiveEndDate)
    : baseCurrentRecords;

  const prevWindowRecords = safeRecords.filter(
    r => r.date >= effectivePrevStartDate && r.date <= effectivePrevEndDate
  );

  const recordsForPrimaryBars = activeFilter?.type === 'category'
    ? currentWindowRecords.filter(r => r.category === activeFilter.value)
    : currentWindowRecords;

  const recordsForCategoryBars = activeFilter?.type === 'primary'
    ? currentWindowRecords.filter(r => r.primaryGroup === activeFilter.value)
    : currentWindowRecords;

  const matchesActiveFilter = (r) => {
    if (!activeFilter || !activeFilter.value) return true;
    if (activeFilter.type === 'primary') return r.primaryGroup === activeFilter.value;
    if (activeFilter.type === 'category') return r.category === activeFilter.value;
    return true;
  };

  const filteredCurrent = currentWindowRecords.filter(matchesActiveFilter);
  const filteredPrev = prevWindowRecords.filter(matchesActiveFilter);

  const seriesTotals = new Map();
  for (const r of filteredCurrent) {
    seriesTotals.set(r.seriesKey, (seriesTotals.get(r.seriesKey) || 0) + r.amount);
  }
  const topSeriesKeys = Array.from(seriesTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([key], idx) => ({
      key,
      label: key,
      color: ANALYTICS_SERIES_COLORS[idx % ANALYTICS_SERIES_COLORS.length]
    }));

  const hiddenSet = new Set(Array.isArray(hiddenSeries) ? hiddenSeries : []);
  const visibleSeriesMeta = topSeriesKeys.map(s => ({
    ...s,
    hidden: hiddenSet.has(s.key)
  }));

  const whatIfPctNum = Number(whatIfPct) || 0;
  const multiplier = 1 + whatIfPctNum / 100;

  const dailySeries = visibleBuckets.map((bucket) => {
    const dayRecs = filteredCurrent.filter(r => r.date >= bucket.startDate && r.date <= bucket.endDate);
    const seriesValues = {};
    let visibleTotal = 0;
    for (const s of topSeriesKeys) {
      const val = dayRecs
        .filter(r => r.seriesKey === s.key)
        .reduce((acc, r) => acc + r.amount, 0);
      seriesValues[s.key] = val;
      if (!hiddenSet.has(s.key)) {
        visibleTotal += val;
      }
    }
    const dayTotal = dayRecs.reduce((acc, r) => acc + r.amount, 0);
    const offsetStart = -spanDays;
    const prevStart = isZoomed
      ? shiftDateStr(bucket.startDate, -diffDaysInclusive(effectiveStartDate, effectiveEndDate))
      : shiftDateStr(bucket.startDate, offsetStart);
    const prevEnd = isZoomed
      ? shiftDateStr(bucket.endDate, -diffDaysInclusive(effectiveStartDate, effectiveEndDate))
      : shiftDateStr(bucket.endDate, offsetStart);
    const prevTotal = filteredPrev
      .filter(r => r.date >= prevStart && r.date <= prevEnd)
      .reduce((acc, r) => acc + r.amount, 0);

    return {
      date: bucket.startDate,
      endDate: bucket.endDate,
      label: bucket.label,
      total: topSeriesKeys.length > 0 ? visibleTotal : dayTotal,
      rawTotal: dayTotal,
      projectedTotal: (topSeriesKeys.length > 0 ? visibleTotal : dayTotal) * multiplier,
      prevTotal,
      seriesValues,
      count: dayRecs.reduce((acc, r) => acc + r.count, 0),
      hiddenAll: topSeriesKeys.length > 0 && visibleSeriesMeta.every(s => s.hidden)
    };
  });

  const activeRecordsForKpi = topSeriesKeys.length > 0 && hiddenSet.size > 0
    ? filteredCurrent.filter(r => !hiddenSet.has(r.seriesKey))
    : filteredCurrent;

  const activePrevForKpi = topSeriesKeys.length > 0 && hiddenSet.size > 0
    ? filteredPrev.filter(r => !hiddenSet.has(r.seriesKey))
    : filteredPrev;

  const totalAmount = activeRecordsForKpi.reduce((s, r) => s + r.amount, 0);
  const totalCount = activeRecordsForKpi.reduce((s, r) => s + r.count, 0);
  const avgAmount = totalCount > 0 ? totalAmount / totalCount : 0;

  const prevTotalAmount = activePrevForKpi.reduce((s, r) => s + r.amount, 0);
  const prevTotalCount = activePrevForKpi.reduce((s, r) => s + r.count, 0);
  const prevAvgAmount = prevTotalCount > 0 ? prevTotalAmount / prevTotalCount : 0;

  const projectedTotalAmount = totalAmount * multiplier;
  const projectedAvgAmount = avgAmount * multiplier;
  const projectedDeltaAmount = projectedTotalAmount - totalAmount;

  const primaryBars = aggregateTopBars(recordsForPrimaryBars, r => r.primaryGroup, 6, multiplier);

  const isDrilled = Boolean(drillCategory);
  const drillSourceRecords = isDrilled
    ? recordsForCategoryBars.filter(r => r.category === drillCategory)
    : recordsForCategoryBars;

  const categoryBars = aggregateTopBars(
    drillSourceRecords,
    isDrilled ? (r => r.subItem) : (r => r.category),
    6,
    multiplier
  );

  return {
    window: {
      ...windowInfo,
      effectiveStartDate,
      effectiveEndDate,
      effectivePrevStartDate,
      effectivePrevEndDate,
      isZoomed
    },
    kpis: {
      totalAmount,
      totalCount,
      avgAmount,
      prevTotalAmount,
      prevTotalCount,
      prevAvgAmount,
      deltaAmountPct: comparePrevious ? calcDeltaPct(totalAmount, prevTotalAmount) : null,
      deltaCountPct: comparePrevious ? calcDeltaPct(totalCount, prevTotalCount) : null,
      deltaAvgPct: comparePrevious ? calcDeltaPct(avgAmount, prevAvgAmount) : null,
      whatIfPct: whatIfPctNum,
      projectedTotalAmount,
      projectedAvgAmount,
      projectedDeltaAmount
    },
    seriesMeta: visibleSeriesMeta,
    dailySeries,
    primaryBars,
    categoryBars,
    isDrilled,
    drillCategory: drillCategory || null
  };
}

function lookupProductCategory(itemName, products = []) {
  const prod = (products || []).find(p => p && (p.name === itemName || p.abbreviation === itemName));
  return prod?.categoryLarge || prod?.category || prod?.categoryMedium || '일반품목';
}

export function buildSalesReportAnalytics({ salesInvoices = [], products = [] } = {}) {
  const records = [];
  for (const inv of salesInvoices || []) {
    if (!inv || inv.type === '입금' || inv.isDepositSlip === true) continue;
    const date = normalizeRecordDate(inv.date);
    if (!date) continue;
    const manager = String(inv.manager || inv.salesperson || inv.creator || '미지정').trim() || '미지정';
    const items = Array.isArray(inv.items) && inv.items.length > 0 ? inv.items : null;
    if (items) {
      items.forEach((it, idx) => {
        const name = String(it?.name || '품목').trim() || '품목';
        const lineAmt = Number(it?.total ?? it?.amount ?? (Number(it?.price || 0) * Number(it?.qty || 0))) || 0;
        const cat = it?.category || lookupProductCategory(name, products);
        records.push({
          id: `${inv.id || date}-${idx}`,
          date,
          amount: lineAmt,
          count: 1,
          primaryGroup: manager,
          category: cat,
          subItem: name,
          seriesKey: manager
        });
      });
    } else {
      const amt = Number(inv.totalAmount ?? inv.total ?? inv.supplyAmount ?? 0) || 0;
      const partner = String(inv.partner || '일반거래처').trim() || '일반거래처';
      records.push({
        id: String(inv.id || `${date}-${partner}`),
        date,
        amount: amt,
        count: 1,
        primaryGroup: manager,
        category: partner,
        subItem: partner,
        seriesKey: manager
      });
    }
  }
  return {
    records,
    meta: {
      title: '종합매출 인터랙티브 분석',
      primaryLabel: '총 매출액',
      countLabel: '거래 라인수',
      avgLabel: '건당 평균 매출',
      primaryChartTitle: '담당자별 매출 (클릭 시 크로스 필터)',
      trendChartTitle: '일자별 매출 추이',
      categoryChartTitle: '카테고리별 매출 (클릭 시 품목 드릴다운)',
      whatIfTitle: '단가를 조정하면 예상 매출은?',
      whatIfSubtitle: '판매량이 그대로일 때 기준',
      whatIfMin: -20,
      whatIfMax: 30,
      unit: '원'
    }
  };
}

export function buildOrderReportAnalytics({ salesOrders = [], products = [] } = {}) {
  const records = [];
  for (const ord of salesOrders || []) {
    if (!ord) continue;
    const date = normalizeRecordDate(ord.date);
    if (!date) continue;
    const manager = String(ord.manager || ord.creator || '미지정').trim() || '미지정';
    const items = Array.isArray(ord.items) && ord.items.length > 0 ? ord.items : null;
    if (items) {
      items.forEach((it, idx) => {
        const name = String(it?.name || '품목').trim() || '품목';
        const lineAmt = Number(it?.total ?? it?.amount ?? (Number(it?.price || 0) * Number(it?.qty || 0))) || 0;
        const cat = it?.category || lookupProductCategory(name, products);
        records.push({
          id: `${ord.id || date}-${idx}`,
          date,
          amount: lineAmt || (Number(it?.qty || 0) || 1),
          count: 1,
          primaryGroup: manager,
          category: cat,
          subItem: name,
          seriesKey: ord.status === '완료' ? '완료' : '대기/진행'
        });
      });
    } else {
      const amt = Number(ord.totalAmount ?? ord.totalPrice ?? ord.total ?? 0) || 0;
      records.push({
        id: String(ord.id || date),
        date,
        amount: amt,
        count: 1,
        primaryGroup: manager,
        category: ord.status || '대기',
        subItem: ord.partner || '거래처',
        seriesKey: ord.status === '완료' ? '완료' : '대기/진행'
      });
    }
  }
  return {
    records,
    meta: {
      title: '수주 현황 인터랙티브 분석',
      primaryLabel: '총 수주액',
      countLabel: '수주 건수',
      avgLabel: '건당 평균 수주',
      primaryChartTitle: '담당자별 수주 (클릭 시 크로스 필터)',
      trendChartTitle: '일자별 수주 추이',
      categoryChartTitle: '카테고리별 수주 (클릭 시 품목 드릴다운)',
      whatIfTitle: '수주 단가/물량을 조정하면?',
      whatIfSubtitle: '현재 수주 구성이 유지될 때',
      whatIfMin: -20,
      whatIfMax: 30,
      unit: '원'
    }
  };
}

export function buildStaffPerformanceAnalytics({ salesInvoices = [], staffList = [] } = {}) {
  const validStaff = new Set((staffList || []).map(s => String(s?.name || '').trim()).filter(Boolean));
  const records = [];
  for (const inv of salesInvoices || []) {
    if (!inv || inv.type === '입금' || inv.isDepositSlip === true) continue;
    const date = normalizeRecordDate(inv.date);
    if (!date) continue;
    const manager = String(inv.manager || inv.salesperson || inv.creator || '미지정').trim() || '미지정';
    if (validStaff.size > 0 && !validStaff.has(manager) && manager === '미지정') continue;
    const amt = Number(inv.totalAmount ?? inv.total ?? 0) || 0;
    const partner = String(inv.partner || '일반거래처').trim() || '일반거래처';
    const items = Array.isArray(inv.items) && inv.items.length > 0 ? inv.items : null;
    records.push({
      id: String(inv.id || `${date}-${manager}`),
      date,
      amount: amt,
      count: 1,
      primaryGroup: manager,
      category: partner,
      subItem: items?.[0]?.name || partner,
      seriesKey: manager
    });
  }
  return {
    records,
    meta: {
      title: '직원 실적 인터랙티브 분석',
      primaryLabel: '총 실적 금액',
      countLabel: '처리 전표수',
      avgLabel: '전표당 평균 실적',
      primaryChartTitle: '직원별 실적 (클릭 시 크로스 필터)',
      trendChartTitle: '일자별 직원 매출 추이',
      categoryChartTitle: '거래처별 실적 (클릭 시 드릴다운)',
      whatIfTitle: '목표 성장률을 조정하면 예상 실적은?',
      whatIfSubtitle: '현재 거래 건수가 유지될 때',
      whatIfMin: -20,
      whatIfMax: 30,
      unit: '원'
    }
  };
}

export function buildReceivablesAnalytics({ partners = [], salesInvoices = [], purchaseInvoices = [] } = {}) {
  const partnerMap = new Map((partners || []).map(p => [String(p?.name || '').trim(), p]));
  const records = [];

  for (const inv of salesInvoices || []) {
    if (!inv || inv.type === '입금' || inv.isDepositSlip === true) continue;
    const date = normalizeRecordDate(inv.date);
    if (!date) continue;
    const pName = String(inv.partner || '미지정').trim() || '미지정';
    const pObj = partnerMap.get(pName);
    const manager = String(inv.manager || pObj?.manager || '미지정').trim() || '미지정';
    const total = Number(inv.totalAmount ?? inv.total ?? 0) || 0;
    const paid = Number(inv.paidAmount ?? 0) || 0;
    const unpaid = Math.max(0, total - paid);
    records.push({
      id: `ar-${inv.id || date}-${pName}`,
      date,
      amount: unpaid > 0 ? unpaid : total,
      count: 1,
      primaryGroup: manager,
      category: '매출채권(미수)',
      subItem: pName,
      seriesKey: '매출채권'
    });
  }

  for (const inv of purchaseInvoices || []) {
    if (!inv) continue;
    const date = normalizeRecordDate(inv.date);
    if (!date) continue;
    const pName = String(inv.partner || '미지정').trim() || '미지정';
    const pObj = partnerMap.get(pName);
    const manager = String(inv.manager || pObj?.manager || '미지정').trim() || '미지정';
    const total = Number(inv.totalAmount ?? inv.total ?? 0) || 0;
    const paid = Number(inv.paidAmount ?? 0) || 0;
    const unpaid = Math.max(0, total - paid);
    records.push({
      id: `ap-${inv.id || date}-${pName}`,
      date,
      amount: unpaid > 0 ? unpaid : total,
      count: 1,
      primaryGroup: manager,
      category: '매입채무(미지급)',
      subItem: pName,
      seriesKey: '매입채무'
    });
  }

  return {
    records,
    meta: {
      title: '미수·미지급 인터랙티브 분석',
      primaryLabel: '총 채권·채무액',
      countLabel: '대상 전표수',
      avgLabel: '건당 평균 금액',
      primaryChartTitle: '담당자별 잔액 (클릭 시 크로스 필터)',
      trendChartTitle: '일자별 매출채권 · 매입채무 추이',
      categoryChartTitle: '채권/채무 구분 (클릭 시 거래처 드릴다운)',
      whatIfTitle: '회수율/조정률을 변경하면 예상 잔액은?',
      whatIfSubtitle: '음수(%)는 회수/감축, 양수(%)는 증가 시나리오',
      whatIfMin: -50,
      whatIfMax: 20,
      unit: '원'
    }
  };
}

export function buildTaxReportAnalytics({ salesInvoices = [], purchaseInvoices = [], expenses = [] } = {}) {
  const records = [];
  for (const inv of salesInvoices || []) {
    if (!inv || inv.type === '입금' || inv.isDepositSlip === true) continue;
    const date = normalizeRecordDate(inv.date);
    if (!date) continue;
    const total = Number(inv.totalAmount ?? inv.total ?? 0) || 0;
    const vat = inv.vatAmount !== undefined ? Number(inv.vatAmount) : Math.round(total / 11);
    records.push({
      id: `tax-s-${inv.id || date}`,
      date,
      amount: vat > 0 ? vat : total,
      count: 1,
      primaryGroup: '매출 세액',
      category: '매출 거래처',
      subItem: String(inv.partner || '일반거래처').trim() || '일반거래처',
      seriesKey: '매출 세액'
    });
  }
  for (const inv of purchaseInvoices || []) {
    if (!inv) continue;
    const date = normalizeRecordDate(inv.date);
    if (!date) continue;
    const total = Number(inv.totalAmount ?? inv.total ?? 0) || 0;
    const vat = inv.vatAmount !== undefined ? Number(inv.vatAmount) : Math.round(total / 11);
    records.push({
      id: `tax-p-${inv.id || date}`,
      date,
      amount: vat > 0 ? vat : total,
      count: 1,
      primaryGroup: '매입 세액',
      category: '매입 거래처',
      subItem: String(inv.partner || '매입처').trim() || '매입처',
      seriesKey: '매입 세액'
    });
  }
  for (const exp of expenses || []) {
    if (!exp) continue;
    const date = normalizeRecordDate(exp.date);
    if (!date) continue;
    const amt = Number(exp.amount ?? 0) || 0;
    records.push({
      id: `tax-e-${exp.id || date}`,
      date,
      amount: amt,
      count: 1,
      primaryGroup: '경비 지출',
      category: '경비 항목',
      subItem: String(exp.category || exp.title || '일반경비').trim() || '일반경비',
      seriesKey: '경비 지출'
    });
  }
  return {
    records,
    meta: {
      title: '세금신고 인터랙티브 분석',
      primaryLabel: '합산 세액·경비',
      countLabel: '신고 대상 건수',
      avgLabel: '건당 평균 금액',
      primaryChartTitle: '구분별 금액 (클릭 시 크로스 필터)',
      trendChartTitle: '일자별 매출·매입·경비 추이',
      categoryChartTitle: '항목별 구성 (클릭 시 거래처/항목 드릴다운)',
      whatIfTitle: '과세표준/매출 증감 시나리오는?',
      whatIfSubtitle: '매입·경비 구조가 동일할 때',
      whatIfMin: -20,
      whatIfMax: 30,
      unit: '원'
    }
  };
}

export function buildEditDeleteAnalytics({ actionLogs = [] } = {}) {
  const records = [];
  for (const log of actionLogs || []) {
    if (!log) continue;
    const typeStr = String(log.type || '');
    const catStr = String(log.category || '');
    const isEditOrDelete =
      typeStr.includes('수정') ||
      typeStr.includes('삭제') ||
      catStr.includes('수정') ||
      catStr.includes('삭제') ||
      catStr.includes('변경');
    if (!isEditOrDelete) continue;
    const date = normalizeRecordDate(log.date || log.timestamp);
    if (!date) continue;
    const actionLabel = typeStr.includes('삭제') || catStr.includes('삭제') ? '삭제' : '수정';
    records.push({
      id: String(log.id || `${date}-${Math.random()}`),
      date,
      amount: 1,
      count: 1,
      primaryGroup: String(log.user || '시스템').trim() || '시스템',
      category: String(log.subCategory || log.category || '일반').trim() || '일반',
      subItem: String(log.title || actionLabel).trim() || actionLabel,
      seriesKey: actionLabel
    });
  }
  return {
    records,
    meta: {
      title: '전표 수정/삭제 인터랙티브 분석',
      primaryLabel: '총 변경 건수',
      countLabel: '이력 건수',
      avgLabel: '평균',
      primaryChartTitle: '담당자별 작업 (클릭 시 크로스 필터)',
      trendChartTitle: '일자별 수정 · 삭제 추이',
      categoryChartTitle: '전표 구분별 (클릭 시 작업 드릴다운)',
      whatIfTitle: '작업량 증감 시뮬레이션',
      whatIfSubtitle: '향후 기간 예상 변경 건수',
      whatIfMin: -50,
      whatIfMax: 50,
      unit: '건'
    }
  };
}
