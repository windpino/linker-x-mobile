export function extractActivityDateTime(item) {
  if (!item || typeof item !== 'object') {
    const today = new Date().toISOString().split('T')[0];
    return { displayDate: today, displayTime: '-', numericTimestamp: 0 };
  }

  let dateStr = item.date || '';
  let timeStr = item.time || item.processedAt || '';
  let ts = item.timestamp ?? item.createdAt ?? null;

  if (ts && typeof ts === 'object') {
    if (typeof ts.toDate === 'function') {
      const d = ts.toDate();
      if (!isNaN(d.getTime())) {
        if (!dateStr) dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (!timeStr) timeStr = d.toLocaleTimeString('ko-KR', { hour12: false });
        ts = d.getTime();
      }
    } else if (typeof ts.seconds === 'number') {
      const d = new Date(ts.seconds * 1000);
      if (!isNaN(d.getTime())) {
        if (!dateStr) dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (!timeStr) timeStr = d.toLocaleTimeString('ko-KR', { hour12: false });
        ts = d.getTime();
      }
    }
  } else if (typeof ts === 'string' && ts.includes('T')) {
    const d = new Date(ts);
    if (!isNaN(d.getTime())) {
      if (!dateStr) dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!timeStr) timeStr = d.toLocaleTimeString('ko-KR', { hour12: false });
      ts = d.getTime();
    }
  } else if (typeof ts === 'string' && ts.trim()) {
    const d = new Date(ts);
    if (!isNaN(d.getTime())) {
      if (!dateStr) dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!timeStr && ts.includes(':')) timeStr = d.toLocaleTimeString('ko-KR', { hour12: false });
      ts = d.getTime();
    }
  } else if (typeof ts === 'number' && ts > 1000000000000) {
    const d = new Date(ts);
    if (!isNaN(d.getTime())) {
      if (!dateStr) dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!timeStr) timeStr = d.toLocaleTimeString('ko-KR', { hour12: false });
    }
  }

  const numericId = Number(item.id);
  if ((!ts || !timeStr) && Number.isFinite(numericId) && numericId > 1000000000000) {
    const d = new Date(numericId);
    if (!isNaN(d.getTime())) {
      if (!dateStr) dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!timeStr) timeStr = d.toLocaleTimeString('ko-KR', { hour12: false });
      if (!ts) ts = numericId;
    }
  }

  if (!dateStr) {
    dateStr = new Date().toISOString().split('T')[0];
  }

  if (!timeStr) {
    timeStr = '-';
  }

  if (!ts || isNaN(Number(ts))) {
    const parsed = new Date(dateStr).getTime();
    ts = !isNaN(parsed) ? parsed : 0;
  }

  return { displayDate: dateStr, displayTime: timeStr, numericTimestamp: Number(ts) };
}

export function getRetentionCutoffMs(period, now = Date.now()) {
  if (!period || period === 'none') return null;
  const dayMs = 24 * 60 * 60 * 1000;
  switch (period) {
    case '1day': return now - 1 * dayMs;
    case '1week': return now - 7 * dayMs;
    case '1month': return now - 30 * dayMs;
    case '3months': return now - 90 * dayMs;
    case '6months': return now - 180 * dayMs;
    case '1year': return now - 365 * dayMs;
    default: return null;
  }
}

export function collectDeletedActivityTokens(acts = []) {
  const tokens = [];
  const list = Array.isArray(acts) ? acts : [acts];
  list.forEach((act) => {
    if (!act) return;
    const idStr = act.id !== undefined && act.id !== null ? String(act.id) : '';
    if (idStr) tokens.push(idStr);

    const hasRawId = act.rawId !== undefined && act.rawId !== null && act.rawId !== '';
    if (hasRawId) tokens.push(String(act.rawId));

    const hasTargetId = act.targetId !== undefined && act.targetId !== null && act.targetId !== '';
    if (idStr.startsWith('log-')) {
      const isModOrAdjust =
        act.category === '변경' ||
        act.type === '수정' ||
        act.type === '변경' ||
        act.type === '조정';
      if (hasTargetId && isModOrAdjust) {
        tokens.push(`mod-${act.targetId}`);
        tokens.push(`adj-${act.targetId}`);
      }
    } else if (hasTargetId) {
      tokens.push(String(act.targetId));
    }
  });
  return Array.from(new Set(tokens.filter(Boolean)));
}

export function isActivityDeleted(item, deletedIdSet) {
  if (!item || !deletedIdSet || deletedIdSet.size === 0) return false;
  const idStr = item.id !== undefined && item.id !== null ? String(item.id) : '';
  if (idStr && deletedIdSet.has(idStr)) return true;

  if (item.rawId !== undefined && item.rawId !== null && item.rawId !== '' && deletedIdSet.has(String(item.rawId))) {
    return true;
  }

  if (!idStr.startsWith('log-') && item.targetId !== undefined && item.targetId !== null && item.targetId !== '' && deletedIdSet.has(String(item.targetId))) {
    return true;
  }

  return false;
}

export function buildEditDeleteActivities({
  activityLogs = [],
  inventoryAdjustments = [],
  salesInvoices = [],
  purchaseInvoices = [],
  salesOrders = [],
  purchaseOrders = [],
  quotations = [],
  companyId = null,
  deletedActivityIds = [],
  retentionPeriod = 'none',
  now = Date.now()
} = {}) {
  const list = [];
  const loggedTargetIds = new Set();
  const activeCompanyId = companyId ? String(companyId) : null;

  const isSameCompany = (item) => {
    if (!item) return false;
    if (!activeCompanyId) return true;
    if (item.companyId && String(item.companyId) !== activeCompanyId) return false;
    return true;
  };

  // 1) Action / Activity Logs (변경/수정/조정/삭제 이력만 포함)
  (Array.isArray(activityLogs) ? activityLogs : []).filter(isSameCompany).forEach((log, idx) => {
    const isDelete =
      log.type === '삭제' ||
      (log.action && String(log.action).includes('삭제')) ||
      log.category === '삭제' ||
      (log.title && String(log.title).includes('삭제'));
    const isEdit =
      log.type === '변경' ||
      log.type === '수정' ||
      (log.action && (String(log.action).includes('수정') || String(log.action).includes('변경'))) ||
      (log.title && (String(log.title).includes('수정') || String(log.title).includes('변경')));
    const isAdjust =
      log.type === '조정' ||
      log.category === '재고조정' ||
      (log.action && String(log.action).includes('조정')) ||
      (log.title && String(log.title).includes('조정'));

    if (!isDelete && !isEdit && !isAdjust) return;

    if (log.targetId !== undefined && log.targetId !== null && log.targetId !== '') {
      loggedTargetIds.add(`${log.targetId}_${isDelete ? '삭제' : '변경'}`);
    }

    let type = '수정';
    let badgeBg = '#fff7ed';
    let badgeColor = '#ea580c';
    let category = '변경';

    if (isDelete) {
      type = '삭제';
      badgeBg = '#fef2f2';
      badgeColor = '#ef4444';
      category = '삭제';
    } else if (isAdjust) {
      type = '조정';
      badgeBg = '#fef3c7';
      badgeColor = '#d97706';
      category = '변경';
    }

    const dt = extractActivityDateTime(log);
    const rawId = log.id !== undefined && log.id !== null && log.id !== '' ? log.id : idx;

    list.push({
      id: `log-${rawId}`,
      rawId,
      targetId: log.targetId ?? null,
      category,
      subCategory: log.subCategory || (log.category && log.category !== '삭제' && log.category !== '변경' ? log.category : '전표'),
      title: log.title || log.action || `${type} 처리 완료`,
      detail: log.detail || log.message || '전표 수정/삭제 이력 기록',
      user: log.user || log.operator || log.creator || log.manager || '시스템',
      date: dt.displayDate,
      time: dt.displayTime,
      displayDate: dt.displayDate,
      displayTime: dt.displayTime,
      numericTimestamp: dt.numericTimestamp,
      numericTs: dt.numericTimestamp,
      type,
      badgeBg,
      badgeColor
    });
  });

  // 2) Inventory Adjustments (재고 변경/조정 건)
  (Array.isArray(inventoryAdjustments) ? inventoryAdjustments : []).filter(isSameCompany).forEach((adj) => {
    if (loggedTargetIds.has(`${adj.id}_변경`)) return;
    const dt = extractActivityDateTime(adj);
    list.push({
      id: `adj-${adj.id}`,
      rawId: adj.id,
      targetId: adj.id,
      category: '변경',
      subCategory: '재고조정',
      title: `재고 손실/조정 - ${adj.productName || '품목'}`,
      detail: `조정수량: ${adj.qty > 0 ? '+' + adj.qty : adj.qty}개 | 사유: ${adj.reason || '재고실사 차이'} (창고: ${adj.warehouse || '본사창고'})`,
      user: adj.creator || adj.author || adj.user || '시스템',
      date: dt.displayDate,
      time: dt.displayTime,
      displayDate: dt.displayDate,
      displayTime: dt.displayTime,
      numericTimestamp: dt.numericTimestamp,
      numericTs: dt.numericTimestamp,
      type: '조정',
      badgeBg: '#fef3c7',
      badgeColor: '#d97706'
    });
  });

  // 3) 로그에 누락된 수정 전표 감지 (salesInvoices, purchaseInvoices, salesOrders, purchaseOrders, quotations)
  const checkModifiedDoc = (arr, subCategory, titlePrefix) => {
    (Array.isArray(arr) ? arr : []).filter(isSameCompany).forEach((docItem) => {
      if (loggedTargetIds.has(`${docItem.id}_변경`)) return;
      const hasEditedFlag = Boolean(
        docItem.isEdited ||
        docItem.isModified ||
        (Array.isArray(docItem.history) && docItem.history.length > 0)
      );
      const updatedMs = docItem.updatedAt ? new Date(docItem.updatedAt).getTime() : NaN;
      const createdMs = docItem.createdAt ? new Date(docItem.createdAt).getTime() : NaN;
      const hasUpdatedDiff =
        Number.isFinite(updatedMs) &&
        Number.isFinite(createdMs) &&
        Math.abs(updatedMs - createdMs) > 5000;

      if (hasEditedFlag || hasUpdatedDiff) {
        const dt = extractActivityDateTime(docItem.updatedAt ? { timestamp: docItem.updatedAt } : docItem);
        list.push({
          id: `mod-${docItem.id}`,
          rawId: docItem.id,
          targetId: docItem.id,
          category: '변경',
          subCategory,
          title: `${titlePrefix} 수정 - ${docItem.partner || '미지정 거래처'}`,
          detail: `합계: ${(docItem.totalAmount || docItem.totalPrice || 0).toLocaleString()}원`,
          user: docItem.modifier || docItem.updatedBy || docItem.creator || docItem.user || '시스템',
          date: dt.displayDate,
          time: dt.displayTime,
          displayDate: dt.displayDate,
          displayTime: dt.displayTime,
          numericTimestamp: dt.numericTimestamp,
          numericTs: dt.numericTimestamp,
          type: '수정',
          badgeBg: '#fff7ed',
          badgeColor: '#ea580c'
        });
      }
    });
  };

  checkModifiedDoc(salesInvoices, '매출전표', '매출전표');
  checkModifiedDoc(purchaseInvoices, '매입전표', '매입전표');
  checkModifiedDoc(salesOrders, '수주', '수주서');
  checkModifiedDoc(purchaseOrders, '발주', '발주서');
  checkModifiedDoc(quotations, '견적서', '견적서');

  const deletedIdSet = new Set((Array.isArray(deletedActivityIds) ? deletedActivityIds : []).map(String));
  const cutoffMs = getRetentionCutoffMs(retentionPeriod, now);

  const filteredList = list.filter((item) => {
    if (isActivityDeleted(item, deletedIdSet)) return false;
    if (cutoffMs && Number(item.numericTimestamp) > 0 && Number(item.numericTimestamp) < cutoffMs) return false;
    return true;
  });

  return filteredList.sort((a, b) => Number(b.numericTimestamp) - Number(a.numericTimestamp));
}
