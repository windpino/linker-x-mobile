/**
 * Shared role-separation, transfer-request (상차/하차 요청서), return-request (반품 요청서),
 * and return-invoice (반품 전표) pure domain logic for PC & Mobile.
 */

import { isCompanyAdminIdentity } from './tenantAdminUtils.js';
import { allocateUniqueNumericId } from './orderWarehouseUtils.js';
import { convertEnToKo, matchesInitialSound } from './koreanUtils.js';

export const RETURN_REASONS = ['오배송', '변질/파손', '유통기한', '단순변심', '기타'];
export const RETURN_RESTOCK_VIRTUAL_WAREHOUSE = '반품대기창고';
export const DEFECTIVE_QUARANTINE_LOCATION = '불량/파손 반품 격리';

export const STOCK_TRANSFER_REQUEST_TYPES = {
  LOADING: 'loading',     // 상차 요청서 (메인창고 -> 차량)
  UNLOADING: 'unloading'  // 하차 요청서 (차량 -> 메인창고)
};

export const REQUEST_STATUS = {
  PENDING: 'pending',
  COMPLETED: 'completed',
  REJECTED: 'rejected'
};

export const REQUEST_STATUS_LABELS = {
  pending: '요청 대기',
  completed: '완료',
  rejected: '반려'
};

export const RETURN_STATUS_LABELS = {
  pending: '검수 대기',
  completed: '전표 발행 완료',
  rejected: '반려'
};

/**
 * Returns true ONLY for tenant admins or platform admins in support mode.
 * General staff / drivers return false.
 */
export function isLogisticsManager(currentUser) {
  if (!currentUser || typeof currentUser !== 'object') return false;
  if (isCompanyAdminIdentity(currentUser)) return true;
  if ((currentUser.authRole === 'platform_admin' || currentUser.isPlatformAdmin === true) && currentUser.isPlatformSupportMode === true) {
    return true;
  }
  return false;
}

export function canAccessDirectInventoryTransfer(currentUser) {
  return isLogisticsManager(currentUser);
}

export function canAccessReturnInvoice(currentUser) {
  return isLogisticsManager(currentUser);
}

export function canCreateLogisticsRequest(currentUser) {
  if (!currentUser || typeof currentUser !== 'object') return false;
  if (currentUser.role === 'partner' || currentUser.authRole === 'partner') return false;
  return Boolean(currentUser.companyId || currentUser.userId || currentUser.authUid || currentUser.name);
}

function getActorName(user) {
  return String(user?.name || user?.userId || user?.email || '담당자').trim();
}

function getTodayDateStr(nowIso) {
  if (typeof nowIso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(nowIso)) {
    return nowIso.slice(0, 10);
  }
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Creates a pending stock transfer request (상차/하차 요청서).
 * Does NOT mutate inventory!
 */
export function createStockTransferRequestRecord({
  existingList = [],
  requestType = STOCK_TRANSFER_REQUEST_TYPES.LOADING,
  date = '',
  fromWarehouse = '',
  toWarehouse = '',
  items = [],
  memo = '',
  requester = null,
  companyId = '',
  nowIso = new Date().toISOString()
} = {}) {
  const from = String(fromWarehouse || '').trim();
  const to = String(toWarehouse || '').trim();
  if (!from || !to) {
    throw new Error('출발 위치와 도착 위치를 모두 선택해주세요.');
  }
  if (from === to) {
    throw new Error('출발 위치와 도착 위치가 같을 수 없습니다.');
  }

  const normalizedItems = (Array.isArray(items) ? items : [])
    .map((it) => {
      const name = String(it?.productNameSnapshot || it?.name || it?.item || '').trim();
      const qty = Number(it?.qty) || 0;
      if (!name || qty <= 0) return null;
      const spec = String(it?.specSnapshot ?? it?.spec ?? '').trim();
      const unitPriceSnapshot = Number(it?.unitPriceSnapshot ?? it?.price ?? 0) || 0;
      return {
        productId: it?.productId ?? null,
        name,
        spec,
        productNameSnapshot: name,
        specSnapshot: spec,
        unitPriceSnapshot,
        snapshotCapturedAt: it?.snapshotCapturedAt || nowIso,
        qty
      };
    })
    .filter(Boolean);

  if (normalizedItems.length === 0) {
    throw new Error('요청할 품목과 수량(1 이상)을 입력해주세요.');
  }

  const safeType = requestType === STOCK_TRANSFER_REQUEST_TYPES.UNLOADING
    ? STOCK_TRANSFER_REQUEST_TYPES.UNLOADING
    : STOCK_TRANSFER_REQUEST_TYPES.LOADING;
  const reqDate = (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date))
    ? date.slice(0, 10)
    : getTodayDateStr(nowIso);
  const totalQty = normalizedItems.reduce((sum, it) => sum + it.qty, 0);
  const id = allocateUniqueNumericId(Array.isArray(existingList) ? existingList : [], Date.now());
  const requesterName = typeof requester === 'string' ? requester.trim() : getActorName(requester);

  return {
    id,
    requestType: safeType,
    date: reqDate,
    fromWarehouse: from,
    toWarehouse: to,
    items: normalizedItems,
    totalQty,
    memo: String(memo || '').trim(),
    status: REQUEST_STATUS.PENDING,
    requester: requesterName || '담당자',
    requesterId: typeof requester === 'object' ? (requester?.userId || requester?.authUid || requester?.id || '') : '',
    approver: null,
    approverId: null,
    approvedAt: null,
    rejectedAt: null,
    rejectReason: '',
    companyId: String(companyId || (typeof requester === 'object' ? requester?.companyId : '') || '').trim(),
    createdAt: nowIso,
    updatedAt: nowIso
  };
}

/**
 * Approves a pending stock transfer request (admin only) and produces atomic moveEntries.
 */
export function approveStockTransferRequest({
  request = null,
  approverUser = null,
  nowIso = new Date().toISOString()
} = {}) {
  if (!isLogisticsManager(approverUser)) {
    throw new Error('상차/하차 요청서 승인 권한이 없습니다. (관리자 전용)');
  }
  if (!request || typeof request !== 'object') {
    throw new Error('승인할 요청서를 찾을 수 없습니다.');
  }
  if (request.status !== REQUEST_STATUS.PENDING) {
    throw new Error('이미 처리된 요청서입니다.');
  }

  const approverName = getActorName(approverUser);
  const typeLabel = request.requestType === STOCK_TRANSFER_REQUEST_TYPES.UNLOADING ? '하차요청승인' : '상차요청승인';
  const items = Array.isArray(request.items) ? request.items : [];
  const moveEntries = items
    .filter((it) => it && it.name && Number(it.qty) > 0)
    .map((it) => ({
      from: request.fromWarehouse,
      to: request.toWarehouse,
      productName: it.name,
      qty: Number(it.qty),
      isAuto: false,
      customDate: request.date || getTodayDateStr(nowIso),
      relatedOrderId: null,
      operator: approverName,
      customMemo: `[${typeLabel}] #${request.id} (요청: ${request.requester || '-'})`
    }));

  if (moveEntries.length === 0) {
    throw new Error('이동할 유효 품목이 없습니다.');
  }

  const updatedRequest = {
    ...request,
    status: REQUEST_STATUS.COMPLETED,
    approver: approverName,
    approverId: approverUser?.userId || approverUser?.authUid || approverUser?.id || '',
    approvedAt: nowIso,
    updatedAt: nowIso
  };

  return { updatedRequest, moveEntries };
}

export function rejectStockTransferRequest({
  request = null,
  approverUser = null,
  rejectReason = '',
  nowIso = new Date().toISOString()
} = {}) {
  if (!isLogisticsManager(approverUser)) {
    throw new Error('상차/하차 요청서 반려 권한이 없습니다. (관리자 전용)');
  }
  if (!request || typeof request !== 'object') {
    throw new Error('반려할 요청서를 찾을 수 없습니다.');
  }
  if (request.status !== REQUEST_STATUS.PENDING) {
    throw new Error('이미 처리된 요청서입니다.');
  }

  const approverName = getActorName(approverUser);
  return {
    updatedRequest: {
      ...request,
      status: REQUEST_STATUS.REJECTED,
      approver: approverName,
      approverId: approverUser?.userId || approverUser?.authUid || approverUser?.id || '',
      rejectedAt: nowIso,
      rejectReason: String(rejectReason || '').trim(),
      updatedAt: nowIso
    }
  };
}

/**
 * Creates a pending return request (반품 요청서).
 * Does NOT mutate salesInvoices, inventory, or receivables!
 */
export function createReturnRequestRecord({
  existingList = [],
  date = '',
  partner = '',
  partnerId = null,
  originalInvoiceId = null,
  originalOrderId = null,
  reason = '단순변심',
  items = [],
  restockWarehouse = RETURN_RESTOCK_VIRTUAL_WAREHOUSE,
  memo = '',
  requester = null,
  companyId = '',
  nowIso = new Date().toISOString()
} = {}) {
  const cleanPartner = String(partner || '').trim();
  if (!cleanPartner) {
    throw new Error('거래처를 선택해주세요.');
  }
  const normalizedReason = reason === '파손' ? '변질/파손' : reason;
  const safeReason = RETURN_REASONS.includes(normalizedReason) ? normalizedReason : '단순변심';

  const normalizedItems = (Array.isArray(items) ? items : [])
    .map((it, idx) => {
      const name = String(it?.productNameSnapshot || it?.name || '').trim();
      const qty = Math.abs(Number(it?.qty) || 0);
      if (!name || qty <= 0) return null;
      const price = Math.max(0, Number(it?.price ?? it?.unitPriceSnapshot) || 0);
      const spec = String(it?.specSnapshot ?? it?.spec ?? '').trim();
      const total = Math.round(qty * price);
      const condition = it?.condition === 'defective' ? 'defective' : 'normal';
      return {
        id: it?.id ?? idx + 1,
        productId: it?.productId ?? null,
        name,
        spec,
        productNameSnapshot: name,
        specSnapshot: spec,
        unitPriceSnapshot: Number(it?.unitPriceSnapshot ?? price) || 0,
        snapshotCapturedAt: it?.snapshotCapturedAt || nowIso,
        qty,
        price,
        total,
        taxType: it?.taxType || '과세',
        condition
      };
    })
    .filter(Boolean);

  if (normalizedItems.length === 0) {
    throw new Error('반품할 품목과 수량(1 이상)을 입력해주세요.');
  }

  const normalQty = normalizedItems.reduce((s, it) => s + (it.condition === 'normal' ? it.qty : 0), 0);
  const defectiveQty = normalizedItems.reduce((s, it) => s + (it.condition === 'defective' ? it.qty : 0), 0);
  const totalQty = normalQty + defectiveQty;
  const totalAmount = normalizedItems.reduce((s, it) => s + it.total, 0);
  const reqDate = (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date))
    ? date.slice(0, 10)
    : getTodayDateStr(nowIso);
  const id = allocateUniqueNumericId(Array.isArray(existingList) ? existingList : [], Date.now());
  const requesterName = typeof requester === 'string' ? requester.trim() : getActorName(requester);

  return {
    id,
    date: reqDate,
    partner: cleanPartner,
    partnerId: partnerId ?? null,
    originalInvoiceId: originalInvoiceId ? String(originalInvoiceId) : null,
    originalOrderId: originalOrderId ? String(originalOrderId) : null,
    reason: safeReason,
    restockWarehouse: String(restockWarehouse || RETURN_RESTOCK_VIRTUAL_WAREHOUSE).trim() || RETURN_RESTOCK_VIRTUAL_WAREHOUSE,
    items: normalizedItems,
    normalQty,
    defectiveQty,
    totalQty,
    totalAmount,
    memo: String(memo || '').trim(),
    status: REQUEST_STATUS.PENDING,
    returnInvoiceId: null,
    requester: requesterName || '담당자',
    requesterId: typeof requester === 'object' ? (requester?.userId || requester?.authUid || requester?.id || '') : '',
    approver: null,
    approverId: null,
    approvedAt: null,
    rejectedAt: null,
    rejectReason: '',
    companyId: String(companyId || (typeof requester === 'object' ? requester?.companyId : '') || '').trim(),
    createdAt: nowIso,
    updatedAt: nowIso
  };
}

/**
 * Issues a separate type:'return' invoice from a pending returnRequest (admin only).
 * - Original sales invoice is NEVER modified or deleted.
 * - ONLY normal items are returned in `normalRestockItems` (to be added to restockWarehouse stock).
 * - Defective/damaged items are isolated in `defectiveQuarantineRecords` (NEVER mixed into normal stock).
 * - Return invoice carries negative item totals / totalAmount so receivables deduct automatically.
 */
export function issueReturnInvoiceFromRequest({
  request = null,
  existingInvoices = [],
  approverUser = null,
  restockWarehouse = '',
  inspectedItems = null,
  approverMemo = '',
  companyId = '',
  nowIso = new Date().toISOString()
} = {}) {
  if (!isLogisticsManager(approverUser)) {
    throw new Error('반품 전표 발행 권한이 없습니다. (관리자 전용)');
  }
  if (!request || typeof request !== 'object') {
    throw new Error('검수할 반품 요청서를 찾을 수 없습니다.');
  }
  if (request.status !== REQUEST_STATUS.PENDING) {
    throw new Error('이미 처리된 반품 요청서입니다.');
  }

  const finalRestockWh = String(restockWarehouse || request.restockWarehouse || RETURN_RESTOCK_VIRTUAL_WAREHOUSE).trim() || RETURN_RESTOCK_VIRTUAL_WAREHOUSE;
  const sourceItems = Array.isArray(inspectedItems) && inspectedItems.length > 0 ? inspectedItems : (Array.isArray(request.items) ? request.items : []);
  const finalItems = sourceItems
    .map((it, idx) => {
      const name = String(it?.productNameSnapshot || it?.name || '').trim();
      const qty = Math.abs(Number(it?.qty) || 0);
      if (!name || qty <= 0) return null;
      const price = Math.max(0, Number(it?.price ?? it?.unitPriceSnapshot) || 0);
      const spec = String(it?.specSnapshot ?? it?.spec ?? '').trim();
      const total = Math.round(qty * price);
      const condition = it?.condition === 'defective' ? 'defective' : 'normal';
      return {
        id: it?.id ?? idx + 1,
        productId: it?.productId ?? null,
        name,
        spec,
        productNameSnapshot: name,
        specSnapshot: spec,
        unitPriceSnapshot: Number(it?.unitPriceSnapshot ?? price) || 0,
        snapshotCapturedAt: it?.snapshotCapturedAt || nowIso,
        qty,
        price,
        total,
        taxType: it?.taxType || '과세',
        condition
      };
    })
    .filter(Boolean);

  if (finalItems.length === 0) {
    throw new Error('발행할 반품 품목이 없습니다.');
  }

  const approverName = getActorName(approverUser);
  const invDate = request.date || getTodayDateStr(nowIso);
  const returnInvoiceId = allocateUniqueNumericId(Array.isArray(existingInvoices) ? existingInvoices : [], Date.now());
  const normalQty = finalItems.reduce((s, it) => s + (it.condition === 'normal' ? it.qty : 0), 0);
  const defectiveQty = finalItems.reduce((s, it) => s + (it.condition === 'defective' ? it.qty : 0), 0);
  const totalQty = normalQty + defectiveQty;
  const positiveTotalAmount = finalItems.reduce((s, it) => s + it.total, 0);
  const resolvedCompanyId = String(companyId || request.companyId || approverUser?.companyId || '').trim();

  // Separate negative invoice items so SalesLedger, reports, and receivables naturally deduct returns
  const invoiceItems = finalItems.map((it, idx) => {
    const supplyPos = it.taxType === '면세' ? it.total : Math.floor(it.total / 1.1);
    const taxPos = it.taxType === '면세' ? 0 : (it.total - supplyPos);
    return {
      id: idx + 1,
      productId: it.productId,
      name: it.productNameSnapshot || it.name,
      spec: it.specSnapshot ?? it.spec,
      productNameSnapshot: it.productNameSnapshot || it.name,
      specSnapshot: it.specSnapshot ?? it.spec,
      unitPriceSnapshot: Number(it.unitPriceSnapshot ?? it.price) || 0,
      snapshotCapturedAt: it.snapshotCapturedAt || nowIso,
      qty: -it.qty,
      price: it.price,
      supplyValue: -supplyPos,
      tax: -taxPos,
      total: -it.total,
      taxType: it.taxType,
      condition: it.condition,
      returnReason: request.reason
    };
  });

  const returnInvoice = {
    id: returnInvoiceId,
    type: 'return',
    isReturn: true,
    isDepositOnly: false,
    date: invDate,
    partner: request.partner,
    partnerId: request.partnerId ?? null,
    warehouse: finalRestockWh,
    restockWarehouse: finalRestockWh,
    returnReason: request.reason,
    returnRequestId: String(request.id),
    originalInvoiceId: request.originalInvoiceId || null,
    originalOrderId: request.originalOrderId || null,
    items: invoiceItems,
    totalAmount: -positiveTotalAmount,
    returnTotalAmount: positiveTotalAmount,
    returnQty: totalQty,
    normalQty,
    defectiveQty,
    receivedAmount: 0,
    discount: 0,
    payments: { cash: 0, account: 0, card: 0, bill: 0 },
    memo: `[반품전표] ${request.reason}${request.memo ? ` - ${request.memo}` : ''}${approverMemo ? ` (검수: ${approverMemo})` : ''}`,
    manager: request.requester || approverName,
    creator: request.requester || approverName,
    approver: approverName,
    approverId: approverUser?.userId || approverUser?.authUid || approverUser?.id || '',
    approvedAt: nowIso,
    status: REQUEST_STATUS.COMPLETED,
    companyId: resolvedCompanyId,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  // ONLY normal items go back into normal sellable warehouse stock
  const normalRestockItems = finalItems
    .filter((it) => it.condition === 'normal')
    .map((it) => ({
      productName: it.name,
      spec: it.spec,
      qty: it.qty,
      warehouse: finalRestockWh,
      date: invDate,
      memo: `[반품입고-정상] #${returnInvoiceId} (${request.partner} / ${request.reason})`,
      operator: approverName
    }));

  // Defective / damaged items are quarantined separately (NEVER mixed into normal inventory)
  const defectiveQuarantineRecords = finalItems
    .filter((it) => it.condition === 'defective')
    .map((it, idx) => ({
      id: allocateUniqueNumericId([], Date.now() + 100 + idx),
      type: 'return_defective',
      date: invDate,
      warehouse: DEFECTIVE_QUARANTINE_LOCATION,
      partner: request.partner,
      item: it.name,
      spec: it.spec,
      qty: it.qty,
      reason: `반품불량격리 (${request.reason})`,
      returnRequestId: String(request.id),
      returnInvoiceId: String(returnInvoiceId),
      requester: request.requester || '',
      approver: approverName,
      operator: approverName,
      companyId: resolvedCompanyId,
      status: 'quarantined',
      createdAt: nowIso
    }));

  const updatedRequest = {
    ...request,
    items: finalItems,
    restockWarehouse: finalRestockWh,
    normalQty,
    defectiveQty,
    totalQty,
    totalAmount: positiveTotalAmount,
    status: REQUEST_STATUS.COMPLETED,
    returnInvoiceId: String(returnInvoiceId),
    approver: approverName,
    approverId: approverUser?.userId || approverUser?.authUid || approverUser?.id || '',
    approverMemo: String(approverMemo || '').trim(),
    approvedAt: nowIso,
    updatedAt: nowIso
  };

  return {
    returnInvoice,
    normalRestockItems,
    defectiveQuarantineRecords,
    updatedRequest
  };
}

export function rejectReturnRequest({
  request = null,
  approverUser = null,
  rejectReason = '',
  nowIso = new Date().toISOString()
} = {}) {
  if (!isLogisticsManager(approverUser)) {
    throw new Error('반품 요청서 반려 권한이 없습니다. (관리자 전용)');
  }
  if (!request || typeof request !== 'object') {
    throw new Error('반려할 반품 요청서를 찾을 수 없습니다.');
  }
  if (request.status !== REQUEST_STATUS.PENDING) {
    throw new Error('이미 처리된 반품 요청서입니다.');
  }

  const approverName = getActorName(approverUser);
  return {
    updatedRequest: {
      ...request,
      status: REQUEST_STATUS.REJECTED,
      approver: approverName,
      approverId: approverUser?.userId || approverUser?.authUid || approverUser?.id || '',
      rejectedAt: nowIso,
      rejectReason: String(rejectReason || '').trim(),
      updatedAt: nowIso
    }
  };
}

/**
 * Matches a product by shortcut (abbreviation), full name, en->ko conversion,
 * prefix, substring, or Korean initial sound (초성).
 */
export function findProductByShortcut(searchTerm, productList) {
  if (!searchTerm || !Array.isArray(productList) || productList.length === 0) return null;
  const clean = String(searchTerm).trim().toLowerCase();
  if (!clean) return null;
  const converted = convertEnToKo(clean);
  const convertedLower = converted ? converted.toLowerCase() : '';

  const getAbbr = (p) => (p?.abbreviation ? String(p.abbreviation).trim() : '');
  const getName = (p) => (p?.name ? String(p.name).trim() : '');

  // 1. Exact abbreviation match
  let found = productList.find((p) => getAbbr(p).toLowerCase() === clean);
  if (found) return found;

  // 2. Exact name match
  found = productList.find((p) => getName(p).toLowerCase() === clean);
  if (found) return found;

  // 3. Exact en->ko converted match (abbreviation then name)
  if (convertedLower) {
    found = productList.find((p) => getAbbr(p).toLowerCase() === convertedLower);
    if (found) return found;
    found = productList.find((p) => getName(p).toLowerCase() === convertedLower);
    if (found) return found;
  }

  // 4. Prefix match (abbreviation then name)
  found = productList.find((p) => getAbbr(p).toLowerCase().startsWith(clean));
  if (found) return found;
  found = productList.find((p) => getName(p).toLowerCase().startsWith(clean));
  if (found) return found;

  // 5. Substring match (abbreviation then name)
  found = productList.find((p) => getAbbr(p).toLowerCase().includes(clean));
  if (found) return found;
  found = productList.find((p) => getName(p).toLowerCase().includes(clean));
  if (found) return found;

  // 6. Initial sound (초성) match (clean then converted)
  found = productList.find((p) => getAbbr(p) && matchesInitialSound(getAbbr(p), clean));
  if (found) return found;
  found = productList.find((p) => getName(p) && matchesInitialSound(getName(p), clean));
  if (found) return found;

  if (converted) {
    found = productList.find((p) => getAbbr(p) && matchesInitialSound(getAbbr(p), converted));
    if (found) return found;
    found = productList.find((p) => getName(p) && matchesInitialSound(getName(p), converted));
    if (found) return found;
  }

  return null;
}

/**
 * Parses quick-input shortcut text such as "크릴10 감천5", "감천 5", "ㅋㄹ20", or "크릴".
 * Returns { matched: [{ product, qty, rawName }], unrecognized: [{ rawName, qty }] }.
 */
export function parseQuickStockInputTokens(text, productList) {
  if (!text || !String(text).trim()) return { matched: [], unrecognized: [] };
  const rawTokens = String(text).trim().split(/[\s,]+/);
  const matched = [];
  const unrecognized = [];

  let i = 0;
  while (i < rawTokens.length) {
    const token = rawTokens[i].trim();
    if (!token) {
      i++;
      continue;
    }

    // Pattern 1: joined shortcut+qty (e.g. 크릴10, 감천5, ㅋㄹ20)
    const matchJoined = token.match(/^(.+?)(\d+)$/);
    if (matchJoined) {
      const rawName = matchJoined[1].trim();
      const qty = parseInt(matchJoined[2], 10);
      if (rawName && qty > 0) {
        const product = findProductByShortcut(rawName, productList);
        if (product) {
          matched.push({ product, qty, rawName });
        } else {
          unrecognized.push({ rawName, qty });
        }
      }
      i++;
      continue;
    }

    // Pattern 2: space-separated shortcut and qty (e.g. "감천" "5")
    const nextToken = rawTokens[i + 1] ? rawTokens[i + 1].trim() : '';
    if (nextToken && /^\d+$/.test(nextToken)) {
      const qty = parseInt(nextToken, 10);
      if (qty > 0) {
        const product = findProductByShortcut(token, productList);
        if (product) {
          matched.push({ product, qty, rawName: token });
        } else {
          unrecognized.push({ rawName: token, qty });
        }
      }
      i += 2;
      continue;
    }

    // Pattern 3: shortcut alone (default qty 1)
    const product = findProductByShortcut(token, productList);
    if (product) {
      matched.push({ product, qty: 1, rawName: token });
    } else {
      unrecognized.push({ rawName: token, qty: 1 });
    }
    i++;
  }

  return { matched, unrecognized };
}
