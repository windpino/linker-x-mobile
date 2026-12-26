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

export const RETURN_RECORD_TYPES = {
  RETURN_REQUEST: 'return_request',
  DISPOSAL: 'disposal',
  STOCK_LOSS: 'stock_loss'
};

export const RETURN_RECORD_TYPE_LABELS = {
  return_request: '회수 반품',
  disposal: '변질·유통기한 폐기',
  stock_loss: '실사 불일치 손실(감모)'
};

export const LIABILITY_TAGS = [
  { value: 'none', label: '귀책 없음 (일반)', isClaim: false },
  { value: 'driver_damage', label: '기사 귀책 파손 (변상청구)', isClaim: true },
  { value: 'courier_damage', label: '택배 귀책 파손 (변상청구)', isClaim: true },
  { value: 'warehouse_fault', label: '창고 관리 과실', isClaim: true },
  { value: 'supplier_defect', label: '매입처 불량 클레임', isClaim: true }
];

export const HANDOVER_ACTION_LABELS = {
  collected: '수거·회수 확인',
  inspected: '검수 확인',
  confirmed: '최종 확정',
  rejected: '반려'
};

export function normalizeReturnRecordType(type) {
  if (type === RETURN_RECORD_TYPES.DISPOSAL) return RETURN_RECORD_TYPES.DISPOSAL;
  if (type === RETURN_RECORD_TYPES.STOCK_LOSS) return RETURN_RECORD_TYPES.STOCK_LOSS;
  return RETURN_RECORD_TYPES.RETURN_REQUEST;
}

export function normalizeLiabilityTag(tag) {
  const found = LIABILITY_TAGS.find((t) => t.value === tag);
  return found ? found.value : 'none';
}

export function getLiabilityTagMeta(tag) {
  return LIABILITY_TAGS.find((t) => t.value === tag) || LIABILITY_TAGS[0];
}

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
  completed: '확정 완료',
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

export function canAccessReturnIntake(currentUser) {
  if (!currentUser || typeof currentUser !== 'object') return false;
  if (currentUser.role === 'partner' || currentUser.authRole === 'partner') return false;
  if (isLogisticsManager(currentUser)) return true;
  const p = currentUser.permissions || {};
  return Boolean(
    p.ALL === true ||
    p['반품·손실 통합 접수/이관'] === true ||
    p['반품손실접수'] === true
  );
}

export function canAccessReturnAnalytics(currentUser) {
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

function getActorId(user) {
  if (!user || typeof user !== 'object') return '';
  return String(user.userId || user.authUid || user.id || '').trim();
}

function getTodayDateStr(nowIso) {
  if (typeof nowIso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(nowIso)) {
    return nowIso.slice(0, 10);
  }
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normalizePhotos(photos, nowIso) {
  if (!Array.isArray(photos)) return [];
  return photos
    .map((p, idx) => {
      const dataUrl = typeof p === 'string' ? p.trim() : String(p?.dataUrl || '').trim();
      if (!dataUrl) return null;
      return {
        id: (typeof p === 'object' && p?.id) ? String(p.id) : `photo_${Date.now()}_${idx}`,
        name: (typeof p === 'object' && p?.name) ? String(p.name).trim() : `첨부사진_${idx + 1}.jpg`,
        dataUrl,
        addedAt: (typeof p === 'object' && p?.addedAt) ? p.addedAt : nowIso
      };
    })
    .filter(Boolean)
    .slice(0, 3);
}

function buildHandoverLogEntry({ action = 'collected', actorUser = null, memo = '', signatureText = '', nowIso = new Date().toISOString() }) {
  const actorName = typeof actorUser === 'string' ? actorUser.trim() : getActorName(actorUser);
  const actorId = typeof actorUser === 'object' ? getActorId(actorUser) : '';
  const safeAction = HANDOVER_ACTION_LABELS[action] ? action : 'collected';
  return {
    id: `ho_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    action: safeAction,
    actor: actorName || '담당자',
    actorId,
    atIso: nowIso,
    memo: String(memo || '').trim(),
    signatureText: String(signatureText || actorName || '').trim()
  };
}

function assertCompanyMatch(record, companyId, label = '문서') {
  const reqCid = String(record?.companyId || '').trim();
  const targetCid = String(companyId || '').trim();
  if (targetCid && reqCid && reqCid !== targetCid) {
    throw new Error(`다른 회원사의 ${label}에는 접근하거나 처리할 수 없습니다.`);
  }
}

function getInventoryQty(inventory, warehouse, productName) {
  if (!inventory || typeof inventory !== 'object' || !warehouse || !productName) return 0;
  return Number(inventory[warehouse]?.[productName] || 0);
}

function normalizeReturnItems(items, nowIso) {
  return (Array.isArray(items) ? items : [])
    .map((it, idx) => {
      const name = String(it?.productNameSnapshot || it?.name || it?.item || '').trim();
      const qty = Math.abs(Number(it?.qty) || 0);
      if (!name || qty <= 0) return null;
      const price = Math.max(0, Number(it?.price ?? it?.unitPriceSnapshot) || 0);
      const costPrice = Math.max(
        0,
        Number(it?.costPriceSnapshot ?? it?.costPrice ?? it?.purchasePrice ?? 0) || 0
      );
      const spec = String(it?.specSnapshot ?? it?.spec ?? '').trim();
      const total = Math.round(qty * price);
      const costTotal = Math.round(qty * costPrice);
      const condition = it?.condition === 'defective' ? 'defective' : 'normal';
      const lotNo = String(it?.lotNo || '').trim();
      const expiryDate = String(it?.expiryDate || '').trim();
      return {
        id: it?.id ?? idx + 1,
        productId: it?.productId ?? null,
        name,
        spec,
        productNameSnapshot: name,
        specSnapshot: spec,
        unitPriceSnapshot: Number(it?.unitPriceSnapshot ?? price) || 0,
        costPriceSnapshot: costPrice,
        snapshotCapturedAt: it?.snapshotCapturedAt || nowIso,
        qty,
        price,
        total,
        costTotal,
        taxType: it?.taxType || '과세',
        condition,
        lotNo,
        expiryDate,
        bookStock: it?.bookStock !== undefined && it?.bookStock !== null ? Number(it.bookStock) : null,
        physicalStock: it?.physicalStock !== undefined && it?.physicalStock !== null ? Number(it.physicalStock) : null
      };
    })
    .filter(Boolean);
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
 * Creates a pending return / disposal / stock-loss intake record.
 * Does NOT mutate salesInvoices, inventory, or receivables!
 * Strict type separation:
 * - 'return_request': linked to partner & optional source invoice/order; affects receivables on admin approval.
 * - 'disposal':       NO partner/receivables link, NO sales revenue; valued at costPriceSnapshot; tracks Lot/expiry.
 * - 'stock_loss':     NO partner/receivables link; linked to inventory mismatch audit sessionId; warehouse loss only.
 */
export function createReturnRequestRecord({
  existingList = [],
  type = RETURN_RECORD_TYPES.RETURN_REQUEST,
  date = '',
  partner = '',
  partnerId = null,
  originalInvoiceId = null,
  originalOrderId = null,
  sourceRef = null,
  sourceWarehouse = '',
  reason = '단순변심',
  items = [],
  restockWarehouse = RETURN_RESTOCK_VIRTUAL_WAREHOUSE,
  liabilityTag = 'none',
  claimTarget = '',
  claimAmount = 0,
  photos = [],
  handoverConfirm = null,
  alreadyAppliedToInventory = false,
  memo = '',
  requester = null,
  companyId = '',
  nowIso = new Date().toISOString()
} = {}) {
  const resolvedCompanyId = String(companyId || (typeof requester === 'object' ? requester?.companyId : '') || '').trim();
  if (!resolvedCompanyId) {
    throw new Error('회사 식별자(companyId)가 누락되었습니다.');
  }

  const recordType = normalizeReturnRecordType(type);
  const isReturnRequest = recordType === RETURN_RECORD_TYPES.RETURN_REQUEST;
  const cleanPartner = isReturnRequest ? String(partner || '').trim() : '';
  if (isReturnRequest && !cleanPartner) {
    throw new Error('거래처를 선택해주세요.');
  }

  const resolvedSourceWh = String(sourceWarehouse || restockWarehouse || '').trim();
  if (!isReturnRequest && !resolvedSourceWh) {
    throw new Error(recordType === RETURN_RECORD_TYPES.DISPOSAL ? '폐기 대상 창고/차량을 선택해주세요.' : '실사 손실 대상 창고/차량을 선택해주세요.');
  }

  const normalizedReason = reason === '파손' ? '변질/파손' : reason;
  const safeReason = RETURN_REASONS.includes(normalizedReason) ? normalizedReason : '단순변심';
  const normalizedItems = normalizeReturnItems(items, nowIso);

  if (normalizedItems.length === 0) {
    throw new Error('처리할 품목과 수량(1 이상)을 입력해주세요.');
  }

  const normalQty = normalizedItems.reduce((s, it) => s + (it.condition === 'normal' ? it.qty : 0), 0);
  const defectiveQty = normalizedItems.reduce((s, it) => s + (it.condition === 'defective' ? it.qty : 0), 0);
  const totalQty = normalQty + defectiveQty;
  const rawTotalAmount = normalizedItems.reduce((s, it) => s + it.total, 0);
  const totalCostLoss = normalizedItems.reduce((s, it) => s + it.costTotal, 0);
  const totalAmount = isReturnRequest ? rawTotalAmount : 0;

  const reqDate = (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date))
    ? date.slice(0, 10)
    : getTodayDateStr(nowIso);
  const id = allocateUniqueNumericId(Array.isArray(existingList) ? existingList : [], Date.now());
  const requesterName = typeof requester === 'string' ? requester.trim() : getActorName(requester);
  const requesterId = typeof requester === 'object' ? getActorId(requester) : '';

  const safeSourceRef = (() => {
    if (recordType === RETURN_RECORD_TYPES.RETURN_REQUEST) {
      const invId = sourceRef?.invoiceId || (originalInvoiceId ? String(originalInvoiceId) : null);
      const ordId = sourceRef?.orderId || (originalOrderId ? String(originalOrderId) : null);
      return {
        kind: sourceRef?.kind || (invId ? 'sales_invoice' : (ordId ? 'sales_order' : 'manual')),
        invoiceId: invId,
        orderId: ordId
      };
    }
    if (recordType === RETURN_RECORD_TYPES.DISPOSAL) {
      return {
        kind: 'warehouse_disposal',
        warehouse: resolvedSourceWh,
        lotNo: normalizedItems.find((it) => it.lotNo)?.lotNo || String(sourceRef?.lotNo || '').trim() || '',
        expiryDate: normalizedItems.find((it) => it.expiryDate)?.expiryDate || String(sourceRef?.expiryDate || '').trim() || ''
      };
    }
    return {
      kind: 'inventory_mismatch',
      sessionId: String(sourceRef?.sessionId || `AUDIT-${reqDate}-${resolvedSourceWh}`).trim(),
      warehouse: resolvedSourceWh,
      auditDate: String(sourceRef?.auditDate || reqDate).trim()
    };
  })();

  const safeLiabilityTag = normalizeLiabilityTag(liabilityTag);
  const liabilityMeta = getLiabilityTagMeta(safeLiabilityTag);
  const isLiabilityClaim = Boolean(liabilityMeta.isClaim);
  const numericClaimAmount = Math.max(0, Number(claimAmount) || 0);
  const resolvedClaimAmount = isLiabilityClaim
    ? (numericClaimAmount > 0 ? numericClaimAmount : (isReturnRequest ? rawTotalAmount : totalCostLoss))
    : 0;

  const normalizedPhotos = normalizePhotos(photos, nowIso);
  const handoverLogs = [];
  if (handoverConfirm && (handoverConfirm.checked || handoverConfirm.memo || handoverConfirm.signatureText)) {
    handoverLogs.push(
      buildHandoverLogEntry({
        action: 'collected',
        actorUser: handoverConfirm.actor || requester,
        memo: handoverConfirm.memo || '',
        signatureText: handoverConfirm.signatureText || requesterName,
        nowIso
      })
    );
  }

  return {
    id,
    type: recordType,
    date: reqDate,
    partner: cleanPartner,
    partnerId: isReturnRequest ? (partnerId ?? null) : null,
    receivableLinked: isReturnRequest,
    originalInvoiceId: isReturnRequest && originalInvoiceId ? String(originalInvoiceId) : null,
    originalOrderId: isReturnRequest && originalOrderId ? String(originalOrderId) : null,
    sourceRef: safeSourceRef,
    sourceWarehouse: isReturnRequest ? '' : resolvedSourceWh,
    alreadyAppliedToInventory: recordType === RETURN_RECORD_TYPES.STOCK_LOSS ? Boolean(alreadyAppliedToInventory) : false,
    reason: safeReason,
    restockWarehouse: isReturnRequest
      ? (String(restockWarehouse || RETURN_RESTOCK_VIRTUAL_WAREHOUSE).trim() || RETURN_RESTOCK_VIRTUAL_WAREHOUSE)
      : resolvedSourceWh,
    liabilityTag: safeLiabilityTag,
    isLiabilityClaim,
    claimTarget: isLiabilityClaim ? String(claimTarget || '').trim() : '',
    claimAmount: resolvedClaimAmount,
    claimStatus: isLiabilityClaim ? 'pending' : null,
    photos: normalizedPhotos,
    items: normalizedItems,
    normalQty,
    defectiveQty,
    totalQty,
    totalAmount,
    totalCostLoss,
    memo: String(memo || '').trim(),
    status: REQUEST_STATUS.PENDING,
    returnInvoiceId: null,
    lotHistory: [],
    handoverLogs,
    requester: requesterName || '담당자',
    requesterId,
    inspector: null,
    inspectorId: null,
    inspectedAt: null,
    approver: null,
    approverId: null,
    approvedAt: null,
    rejectedAt: null,
    rejectReason: '',
    balanceBefore: null,
    balanceAfter: null,
    stockSnapshotsBefore: [],
    stockSnapshotsAfter: [],
    companyId: resolvedCompanyId,
    createdAt: nowIso,
    updatedAt: nowIso
  };
}

/**
 * Appends an electronic collection / handover / inspection confirmation log entry.
 */
export function addHandoverConfirmationLog({
  request = null,
  actorUser = null,
  action = 'collected',
  memo = '',
  signatureText = '',
  companyId = '',
  nowIso = new Date().toISOString()
} = {}) {
  if (!request || typeof request !== 'object') {
    throw new Error('확인 로그를 기록할 문서를 찾을 수 없습니다.');
  }
  assertCompanyMatch(request, companyId, '반품/손실 문서');
  const entry = buildHandoverLogEntry({ action, actorUser, memo, signatureText, nowIso });
  const existingLogs = Array.isArray(request.handoverLogs) ? request.handoverLogs : [];
  const nextLogs = [...existingLogs, entry];
  return {
    entry,
    updatedRequest: {
      ...request,
      handoverLogs: nextLogs,
      updatedAt: nowIso
    }
  };
}

/**
 * Issues a separate type:'return' invoice from a pending returnRequest (admin only).
 * - Original sales invoice is NEVER modified or deleted.
 * - ONLY normal items are returned in `normalRestockItems` (to be added to restockWarehouse stock).
 * - Defective/damaged items are isolated in `defectiveQuarantineRecords` (NEVER mixed into normal stock).
 * - Return invoice carries negative item totals / totalAmount so receivables deduct automatically.
 * - Disposal & stock_loss records are strictly rejected here (must use confirmDisposalOrStockLossRecord).
 */
export function issueReturnInvoiceFromRequest({
  request = null,
  existingInvoices = [],
  approverUser = null,
  inspectorUser = null,
  restockWarehouse = '',
  inspectedItems = null,
  approverMemo = '',
  partnerBalanceBefore = null,
  currentInventory = null,
  handoverConfirm = null,
  companyId = '',
  nowIso = new Date().toISOString()
} = {}) {
  if (!isLogisticsManager(approverUser)) {
    throw new Error('반품 전표 발행 권한이 없습니다. (관리자 전용)');
  }
  if (!request || typeof request !== 'object') {
    throw new Error('검수할 반품 요청서를 찾을 수 없습니다.');
  }
  assertCompanyMatch(request, companyId || approverUser?.companyId, '반품 요청서');
  const recordType = normalizeReturnRecordType(request.type);
  if (recordType !== RETURN_RECORD_TYPES.RETURN_REQUEST) {
    throw new Error('폐기/실사 손실 문서는 반품 전표로 발행할 수 없습니다. 손실 확정 처리를 사용하세요.');
  }
  if (request.status !== REQUEST_STATUS.PENDING) {
    throw new Error('이미 처리된 반품 요청서입니다.');
  }

  const finalRestockWh = String(restockWarehouse || request.restockWarehouse || RETURN_RESTOCK_VIRTUAL_WAREHOUSE).trim() || RETURN_RESTOCK_VIRTUAL_WAREHOUSE;
  const sourceItems = Array.isArray(inspectedItems) && inspectedItems.length > 0 ? inspectedItems : (Array.isArray(request.items) ? request.items : []);
  const finalItems = normalizeReturnItems(sourceItems, nowIso);

  if (finalItems.length === 0) {
    throw new Error('발행할 반품 품목이 없습니다.');
  }

  const approverName = getActorName(approverUser);
  const approverId = getActorId(approverUser);
  const inspectorObj = inspectorUser || approverUser;
  const inspectorName = getActorName(inspectorObj);
  const inspectorId = getActorId(inspectorObj);
  const invDate = request.date || getTodayDateStr(nowIso);
  const returnInvoiceId = allocateUniqueNumericId(Array.isArray(existingInvoices) ? existingInvoices : [], Date.now());
  const normalQty = finalItems.reduce((s, it) => s + (it.condition === 'normal' ? it.qty : 0), 0);
  const defectiveQty = finalItems.reduce((s, it) => s + (it.condition === 'defective' ? it.qty : 0), 0);
  const totalQty = normalQty + defectiveQty;
  const positiveTotalAmount = finalItems.reduce((s, it) => s + it.total, 0);
  const totalCostLoss = finalItems.reduce((s, it) => s + it.costTotal, 0);
  const resolvedCompanyId = String(companyId || request.companyId || approverUser?.companyId || '').trim();

  const hasPartnerBal = partnerBalanceBefore !== null && partnerBalanceBefore !== undefined && !Number.isNaN(Number(partnerBalanceBefore));
  const balanceBefore = hasPartnerBal ? Number(partnerBalanceBefore) : null;
  const balanceAfter = hasPartnerBal ? (balanceBefore - positiveTotalAmount) : null;

  const stockSnapshotsBefore = [];
  const stockSnapshotsAfter = [];
  if (currentInventory && typeof currentInventory === 'object') {
    finalItems.filter((it) => it.condition === 'normal').forEach((it) => {
      const before = getInventoryQty(currentInventory, finalRestockWh, it.name);
      stockSnapshotsBefore.push({ warehouse: finalRestockWh, productName: it.name, qty: before });
      stockSnapshotsAfter.push({ warehouse: finalRestockWh, productName: it.name, qty: before + it.qty });
    });
  }

  const existingLogs = Array.isArray(request.handoverLogs) ? request.handoverLogs : [];
  const nextHandoverLogs = [
    ...existingLogs,
    buildHandoverLogEntry({
      action: 'confirmed',
      actorUser: handoverConfirm?.actor || approverUser,
      memo: handoverConfirm?.memo || approverMemo || '검수 완료 및 반품 전표 발행 확정',
      signatureText: handoverConfirm?.signatureText || approverName,
      nowIso
    })
  ];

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
      costPriceSnapshot: Number(it.costPriceSnapshot ?? 0) || 0,
      snapshotCapturedAt: it.snapshotCapturedAt || nowIso,
      qty: -it.qty,
      price: it.price,
      supplyValue: -supplyPos,
      tax: -taxPos,
      total: -it.total,
      taxType: it.taxType,
      condition: it.condition,
      lotNo: it.lotNo || '',
      expiryDate: it.expiryDate || '',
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
    sourceRef: request.sourceRef || null,
    liabilityTag: normalizeLiabilityTag(request.liabilityTag),
    isLiabilityClaim: Boolean(request.isLiabilityClaim),
    claimTarget: request.claimTarget || '',
    claimAmount: Number(request.claimAmount || 0),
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
    inspector: inspectorName,
    inspectorId,
    approver: approverName,
    approverId,
    approvedAt: nowIso,
    balanceBefore,
    balanceAfter,
    handoverLogs: nextHandoverLogs,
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
      costPriceSnapshot: it.costPriceSnapshot,
      costTotal: it.costTotal,
      lotNo: it.lotNo || '',
      expiryDate: it.expiryDate || '',
      liabilityTag: normalizeLiabilityTag(request.liabilityTag),
      reason: `반품불량격리 (${request.reason})`,
      returnRequestId: String(request.id),
      returnInvoiceId: String(returnInvoiceId),
      requester: request.requester || '',
      inspector: inspectorName,
      approver: approverName,
      operator: approverName,
      companyId: resolvedCompanyId,
      status: 'quarantined',
      createdAt: nowIso
    }));

  const updatedRequest = {
    ...request,
    type: RETURN_RECORD_TYPES.RETURN_REQUEST,
    items: finalItems,
    restockWarehouse: finalRestockWh,
    normalQty,
    defectiveQty,
    totalQty,
    totalAmount: positiveTotalAmount,
    totalCostLoss,
    status: REQUEST_STATUS.COMPLETED,
    returnInvoiceId: String(returnInvoiceId),
    inspector: inspectorName,
    inspectorId,
    inspectedAt: nowIso,
    approver: approverName,
    approverId,
    approverMemo: String(approverMemo || '').trim(),
    approvedAt: nowIso,
    balanceBefore,
    balanceAfter,
    stockSnapshotsBefore,
    stockSnapshotsAfter,
    handoverLogs: nextHandoverLogs,
    updatedAt: nowIso
  };

  return {
    returnInvoice,
    normalRestockItems,
    defectiveQuarantineRecords,
    updatedRequest
  };
}

/**
 * Confirms a disposal (변질·유통기한 폐기) or stock_loss (실사 불일치 손실) record (admin only).
 * - NEVER creates a salesInvoices record (returnInvoice: null).
 * - NEVER touches partner receivables (receivableImpact: 0).
 * - Values loss strictly at costPriceSnapshot.
 * - Deducts sourceWarehouse stock unless alreadyAppliedToInventory is true.
 * - Captures Lot/expiry history & before/after stock snapshots.
 */
export function confirmDisposalOrStockLossRecord({
  request = null,
  approverUser = null,
  inspectorUser = null,
  currentInventory = {},
  inspectedItems = null,
  approverMemo = '',
  handoverConfirm = null,
  companyId = '',
  nowIso = new Date().toISOString()
} = {}) {
  if (!isLogisticsManager(approverUser)) {
    throw new Error('폐기/손실 확정 권한이 없습니다. (관리자 전용)');
  }
  if (!request || typeof request !== 'object') {
    throw new Error('확정할 폐기/손실 문서를 찾을 수 없습니다.');
  }
  const resolvedCompanyId = String(companyId || request.companyId || approverUser?.companyId || '').trim();
  assertCompanyMatch(request, resolvedCompanyId, '폐기/손실 문서');

  const recordType = normalizeReturnRecordType(request.type);
  if (recordType !== RETURN_RECORD_TYPES.DISPOSAL && recordType !== RETURN_RECORD_TYPES.STOCK_LOSS) {
    throw new Error('회수 반품 요청서는 반품 전표 발행을 사용하세요.');
  }
  if (request.status !== REQUEST_STATUS.PENDING) {
    throw new Error('이미 처리된 폐기/손실 문서입니다.');
  }

  const sourceItems = Array.isArray(inspectedItems) && inspectedItems.length > 0 ? inspectedItems : (Array.isArray(request.items) ? request.items : []);
  const finalItems = normalizeReturnItems(sourceItems, nowIso);
  if (finalItems.length === 0) {
    throw new Error('확정할 품목이 없습니다.');
  }

  const sourceWarehouse = String(request.sourceWarehouse || request.sourceRef?.warehouse || request.restockWarehouse || '').trim();
  if (!sourceWarehouse) {
    throw new Error('대상 창고/차량 정보가 누락되었습니다.');
  }

  const approverName = getActorName(approverUser);
  const approverId = getActorId(approverUser);
  const inspectorObj = inspectorUser || approverUser;
  const inspectorName = getActorName(inspectorObj);
  const inspectorId = getActorId(inspectorObj);
  const confirmDate = request.date || getTodayDateStr(nowIso);
  const totalQty = finalItems.reduce((s, it) => s + it.qty, 0);
  const totalCostLoss = finalItems.reduce((s, it) => s + it.costTotal, 0);
  const skipDeduction = Boolean(request.alreadyAppliedToInventory);

  const nextInventory = { ...(currentInventory || {}) };
  if (!skipDeduction) {
    nextInventory[sourceWarehouse] = { ...(nextInventory[sourceWarehouse] || {}) };
  }

  const stockSnapshotsBefore = [];
  const stockSnapshotsAfter = [];
  const stockDeductions = [];
  const adjustmentRecords = [];
  const lotHistoryRecords = [];
  const baseId = Date.now();
  const safeLiabilityTag = normalizeLiabilityTag(request.liabilityTag);

  finalItems.forEach((it, idx) => {
    const beforeQty = getInventoryQty(currentInventory, sourceWarehouse, it.name);
    const afterQty = skipDeduction ? beforeQty : (beforeQty - it.qty);
    if (!skipDeduction) {
      nextInventory[sourceWarehouse][it.name] = afterQty;
      stockDeductions.push({
        warehouse: sourceWarehouse,
        productName: it.name,
        spec: it.spec,
        qty: -it.qty,
        stockBefore: beforeQty,
        stockAfter: afterQty
      });
    }
    stockSnapshotsBefore.push({ warehouse: sourceWarehouse, productName: it.name, qty: beforeQty });
    stockSnapshotsAfter.push({ warehouse: sourceWarehouse, productName: it.name, qty: afterQty });

    const adjLabel = recordType === RETURN_RECORD_TYPES.DISPOSAL ? '폐기' : '실사감모손실';
    adjustmentRecords.push({
      id: allocateUniqueNumericId([], baseId + idx),
      type: recordType,
      date: confirmDate,
      warehouse: sourceWarehouse,
      partner: '',
      item: it.productNameSnapshot || it.name,
      spec: it.specSnapshot ?? it.spec,
      qty: -it.qty,
      costPriceSnapshot: it.costPriceSnapshot,
      costTotal: it.costTotal,
      lotNo: it.lotNo || '',
      expiryDate: it.expiryDate || '',
      liabilityTag: safeLiabilityTag,
      isLiabilityClaim: Boolean(request.isLiabilityClaim),
      claimTarget: request.claimTarget || '',
      claimAmount: Number(request.claimAmount || 0),
      sourceRef: request.sourceRef || null,
      reason: `[${adjLabel}] ${request.reason}${approverMemo ? ` - ${approverMemo}` : ''}`,
      returnRequestId: String(request.id),
      requester: request.requester || '',
      inspector: inspectorName,
      approver: approverName,
      operator: approverName,
      stockBefore: beforeQty,
      stockAfter: afterQty,
      companyId: resolvedCompanyId,
      status: 'confirmed',
      createdAt: nowIso
    });

    if (it.lotNo || it.expiryDate) {
      lotHistoryRecords.push({
        id: `lot_${baseId}_${idx}`,
        companyId: resolvedCompanyId,
        requestId: String(request.id),
        type: recordType,
        date: confirmDate,
        warehouse: sourceWarehouse,
        productId: it.productId ?? null,
        productNameSnapshot: it.productNameSnapshot || it.name,
        specSnapshot: it.specSnapshot ?? it.spec,
        lotNo: it.lotNo || '',
        expiryDate: it.expiryDate || '',
        quantity: it.qty,
        costPriceSnapshot: it.costPriceSnapshot,
        costTotal: it.costTotal,
        reason: request.reason,
        actor: approverName,
        atIso: nowIso
      });
    }
  });

  const existingLogs = Array.isArray(request.handoverLogs) ? request.handoverLogs : [];
  const nextHandoverLogs = [
    ...existingLogs,
    buildHandoverLogEntry({
      action: 'confirmed',
      actorUser: handoverConfirm?.actor || approverUser,
      memo: handoverConfirm?.memo || approverMemo || (recordType === RETURN_RECORD_TYPES.DISPOSAL ? '폐기 확정 (원가 손실 반영)' : '실사 감모 손실 확정'),
      signatureText: handoverConfirm?.signatureText || approverName,
      nowIso
    })
  ];

  const updatedRequest = {
    ...request,
    type: recordType,
    partner: '',
    partnerId: null,
    receivableLinked: false,
    sourceWarehouse,
    items: finalItems,
    totalQty,
    totalAmount: 0,
    totalCostLoss,
    status: REQUEST_STATUS.COMPLETED,
    returnInvoiceId: null,
    lotHistory: [...(Array.isArray(request.lotHistory) ? request.lotHistory : []), ...lotHistoryRecords],
    inspector: inspectorName,
    inspectorId,
    inspectedAt: nowIso,
    approver: approverName,
    approverId,
    approverMemo: String(approverMemo || '').trim(),
    approvedAt: nowIso,
    balanceBefore: null,
    balanceAfter: null,
    stockSnapshotsBefore,
    stockSnapshotsAfter,
    handoverLogs: nextHandoverLogs,
    updatedAt: nowIso
  };

  return {
    returnInvoice: null,
    receivableImpact: 0,
    totalCostLoss,
    nextInventory,
    stockDeductions,
    adjustmentRecords,
    lotHistoryRecords,
    updatedRequest
  };
}

export function rejectReturnRequest({
  request = null,
  approverUser = null,
  rejectReason = '',
  companyId = '',
  nowIso = new Date().toISOString()
} = {}) {
  if (!isLogisticsManager(approverUser)) {
    throw new Error('반품/손실 문서 반려 권한이 없습니다. (관리자 전용)');
  }
  if (!request || typeof request !== 'object') {
    throw new Error('반려할 문서를 찾을 수 없습니다.');
  }
  assertCompanyMatch(request, companyId || approverUser?.companyId, '반품/손실 문서');
  if (request.status !== REQUEST_STATUS.PENDING) {
    throw new Error('이미 처리된 문서입니다.');
  }

  const approverName = getActorName(approverUser);
  const existingLogs = Array.isArray(request.handoverLogs) ? request.handoverLogs : [];
  const nextHandoverLogs = [
    ...existingLogs,
    buildHandoverLogEntry({
      action: 'rejected',
      actorUser: approverUser,
      memo: String(rejectReason || '반려 처리').trim(),
      signatureText: approverName,
      nowIso
    })
  ];

  return {
    updatedRequest: {
      ...request,
      status: REQUEST_STATUS.REJECTED,
      approver: approverName,
      approverId: getActorId(approverUser),
      rejectedAt: nowIso,
      rejectReason: String(rejectReason || '').trim(),
      handoverLogs: nextHandoverLogs,
      updatedAt: nowIso
    }
  };
}

function getIsoWeekStart(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '미지정';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() - day + 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Strictly companyId-isolated aggregation of returns, disposals, stock losses,
 * and separated liability claims across day / week / month / partner / product / reason / liability.
 */
export function aggregateReturnsAndLosses({
  companyId = '',
  returnRequests = [],
  salesInvoices = [],
  startDate = '',
  endDate = '',
  groupBy = 'day',
  typeFilter = 'all',
  liabilityFilter = 'all',
  partnerFilter = '',
  reasonFilter = 'all',
  statusFilter = 'all'
} = {}) {
  const cleanCid = String(companyId || '').trim();
  const emptySummary = {
    companyId: cleanCid,
    startDate,
    endDate,
    groupBy,
    grossSalesAmount: 0,
    returnCount: 0,
    returnQty: 0,
    returnAmount: 0,
    returnRate: 0,
    disposalCount: 0,
    disposalQty: 0,
    disposalCostLoss: 0,
    stockLossCount: 0,
    stockLossQty: 0,
    stockLossCostLoss: 0,
    totalCostLoss: 0,
    liabilityClaimCount: 0,
    liabilityClaimAmount: 0
  };
  if (!cleanCid) {
    return { summary: emptySummary, rows: [], records: [] };
  }

  const inRange = (d) => {
    const ds = String(d || '').slice(0, 10);
    if (!ds) return false;
    if (startDate && ds < startDate) return false;
    if (endDate && ds > endDate) return false;
    return true;
  };

  // Gross sales strictly within same companyId & period (exclude return invoices & deposits)
  let grossSalesAmount = 0;
  (Array.isArray(salesInvoices) ? salesInvoices : []).forEach((inv) => {
    if (!inv || typeof inv !== 'object') return;
    if (inv.companyId && String(inv.companyId).trim() !== cleanCid) return;
    if (inv.type === 'return' || inv.isReturn === true || inv.isDepositOnly === true) return;
    if (!inRange(inv.date)) return;
    if (Array.isArray(inv.items) && inv.items.length > 0) {
      grossSalesAmount += inv.items.reduce((s, it) => s + (Number(it?.total) || 0), 0);
    } else {
      grossSalesAmount += Number(inv.totalAmount) || 0;
    }
  });

  const cleanPartnerQ = String(partnerFilter || '').trim().toLowerCase();

  const records = (Array.isArray(returnRequests) ? returnRequests : []).filter((req) => {
    if (!req || typeof req !== 'object') return false;
    if (req.companyId && String(req.companyId).trim() !== cleanCid) return false;
    if (!inRange(req.date)) return false;

    const rType = normalizeReturnRecordType(req.type);
    const lTag = normalizeLiabilityTag(req.liabilityTag);
    const isClaim = getLiabilityTagMeta(lTag).isClaim;

    if (typeFilter && typeFilter !== 'all' && rType !== typeFilter) return false;
    if (statusFilter && statusFilter !== 'all' && req.status !== statusFilter) return false;
    if (reasonFilter && reasonFilter !== 'all' && req.reason !== reasonFilter) return false;
    if (liabilityFilter === 'claim_only' && !isClaim) return false;
    if (liabilityFilter === 'none' && isClaim) return false;
    if (liabilityFilter && liabilityFilter !== 'all' && liabilityFilter !== 'claim_only' && liabilityFilter !== 'none' && lTag !== liabilityFilter) return false;
    if (cleanPartnerQ) {
      const targetText = `${req.partner || ''} ${req.sourceWarehouse || ''} ${req.restockWarehouse || ''} ${req.claimTarget || ''}`.toLowerCase();
      if (!targetText.includes(cleanPartnerQ)) return false;
    }
    return true;
  });

  const summary = { ...emptySummary, grossSalesAmount };
  const bucketMap = new Map();

  const ensureBucket = (key, label) => {
    if (!bucketMap.has(key)) {
      bucketMap.set(key, {
        key,
        label: label || key,
        count: 0,
        returnCount: 0,
        returnQty: 0,
        returnAmount: 0,
        disposalCount: 0,
        disposalQty: 0,
        disposalCostLoss: 0,
        stockLossCount: 0,
        stockLossQty: 0,
        stockLossCostLoss: 0,
        liabilityClaimCount: 0,
        liabilityClaimAmount: 0
      });
    }
    return bucketMap.get(key);
  };

  records.forEach((req) => {
    const rType = normalizeReturnRecordType(req.type);
    const lTag = normalizeLiabilityTag(req.liabilityTag);
    const lMeta = getLiabilityTagMeta(lTag);
    const isClaim = Boolean(lMeta.isClaim || req.isLiabilityClaim);
    const items = Array.isArray(req.items) ? req.items : [];
    const qty = Number(req.totalQty) || items.reduce((s, it) => s + (Math.abs(Number(it?.qty)) || 0), 0);
    const retAmt = rType === RETURN_RECORD_TYPES.RETURN_REQUEST
      ? (Number(req.totalAmount) || items.reduce((s, it) => s + (Number(it?.total) || 0), 0))
      : 0;
    const costLoss = rType !== RETURN_RECORD_TYPES.RETURN_REQUEST
      ? (Number(req.totalCostLoss) || items.reduce((s, it) => s + (Number(it?.costTotal) || (Math.abs(Number(it?.qty) || 0) * Number(it?.costPriceSnapshot || 0))), 0))
      : 0;
    const claimAmt = isClaim ? (Number(req.claimAmount) || (rType === RETURN_RECORD_TYPES.RETURN_REQUEST ? retAmt : costLoss)) : 0;

    if (rType === RETURN_RECORD_TYPES.RETURN_REQUEST) {
      summary.returnCount += 1;
      summary.returnQty += qty;
      summary.returnAmount += retAmt;
    } else if (rType === RETURN_RECORD_TYPES.DISPOSAL) {
      summary.disposalCount += 1;
      summary.disposalQty += qty;
      summary.disposalCostLoss += costLoss;
    } else {
      summary.stockLossCount += 1;
      summary.stockLossQty += qty;
      summary.stockLossCostLoss += costLoss;
    }
    if (isClaim) {
      summary.liabilityClaimCount += 1;
      summary.liabilityClaimAmount += claimAmt;
    }

    if (groupBy === 'product') {
      items.forEach((it) => {
        const pName = String(it?.productNameSnapshot || it?.name || '미지정 품목').trim();
        const b = ensureBucket(pName, pName);
        const itQty = Math.abs(Number(it?.qty) || 0);
        const itRet = rType === RETURN_RECORD_TYPES.RETURN_REQUEST ? (Number(it?.total) || 0) : 0;
        const itCost = rType !== RETURN_RECORD_TYPES.RETURN_REQUEST
          ? (Number(it?.costTotal) || (itQty * Number(it?.costPriceSnapshot || 0)))
          : 0;
        b.count += 1;
        if (rType === RETURN_RECORD_TYPES.RETURN_REQUEST) {
          b.returnCount += 1;
          b.returnQty += itQty;
          b.returnAmount += itRet;
        } else if (rType === RETURN_RECORD_TYPES.DISPOSAL) {
          b.disposalCount += 1;
          b.disposalQty += itQty;
          b.disposalCostLoss += itCost;
        } else {
          b.stockLossCount += 1;
          b.stockLossQty += itQty;
          b.stockLossCostLoss += itCost;
        }
        if (isClaim) {
          b.liabilityClaimCount += 1;
          b.liabilityClaimAmount += (rType === RETURN_RECORD_TYPES.RETURN_REQUEST ? itRet : itCost);
        }
      });
      return;
    }

    let key = req.date || '미지정';
    let label = key;
    if (groupBy === 'week') {
      key = getIsoWeekStart(String(req.date || '').slice(0, 10));
      label = `${key} 주`;
    } else if (groupBy === 'month') {
      key = String(req.date || '').slice(0, 7) || '미지정';
      label = key;
    } else if (groupBy === 'partner') {
      key = rType === RETURN_RECORD_TYPES.RETURN_REQUEST ? (req.partner || '미지정 거래처') : `[창고손실] ${req.sourceWarehouse || req.restockWarehouse || '창고'}`;
      label = key;
    } else if (groupBy === 'reason') {
      key = req.reason || '기타';
      label = key;
    } else if (groupBy === 'liability') {
      key = lTag;
      label = lMeta.label;
    }

    const b = ensureBucket(key, label);
    b.count += 1;
    if (rType === RETURN_RECORD_TYPES.RETURN_REQUEST) {
      b.returnCount += 1;
      b.returnQty += qty;
      b.returnAmount += retAmt;
    } else if (rType === RETURN_RECORD_TYPES.DISPOSAL) {
      b.disposalCount += 1;
      b.disposalQty += qty;
      b.disposalCostLoss += costLoss;
    } else {
      b.stockLossCount += 1;
      b.stockLossQty += qty;
      b.stockLossCostLoss += costLoss;
    }
    if (isClaim) {
      b.liabilityClaimCount += 1;
      b.liabilityClaimAmount += claimAmt;
    }
  });

  summary.totalCostLoss = summary.disposalCostLoss + summary.stockLossCostLoss;
  summary.returnRate = grossSalesAmount > 0
    ? Math.round((summary.returnAmount / grossSalesAmount) * 10000) / 100
    : 0;

  const rows = Array.from(bucketMap.values())
    .map((r) => ({
      ...r,
      totalCostLoss: r.disposalCostLoss + r.stockLossCostLoss,
      returnRate: grossSalesAmount > 0
        ? Math.round((r.returnAmount / grossSalesAmount) * 10000) / 100
        : 0
    }))
    .sort((a, b) => (groupBy === 'day' || groupBy === 'week' || groupBy === 'month')
      ? String(b.key).localeCompare(String(a.key))
      : ((b.returnAmount + b.totalCostLoss) - (a.returnAmount + a.totalCostLoss)));

  return { summary, rows, records };
}

/**
 * Formats filtered return/disposal/stock-loss records into Korean Excel rows for exportToExcel.
 */
export function buildReturnLossExcelRows({ records = [] } = {}) {
  return (Array.isArray(records) ? records : []).map((req) => {
    const rType = normalizeReturnRecordType(req.type);
    const lMeta = getLiabilityTagMeta(normalizeLiabilityTag(req.liabilityTag));
    const items = Array.isArray(req.items) ? req.items : [];
    const itemsSummary = items
      .map((it) => `${it.productNameSnapshot || it.name}${it.specSnapshot || it.spec ? `(${it.specSnapshot || it.spec})` : ''} x${it.qty}`)
      .join(', ');
    const lotSummary = items
      .filter((it) => it.lotNo || it.expiryDate)
      .map((it) => `${it.productNameSnapshot || it.name}: ${it.lotNo || '-'}${it.expiryDate ? ` (${it.expiryDate})` : ''}`)
      .join(' | ');
    const refLabel = (() => {
      const sr = req.sourceRef;
      if (!sr) return req.originalInvoiceId ? `전표#${req.originalInvoiceId}` : (req.originalOrderId ? `주문#${req.originalOrderId}` : '-');
      if (sr.kind === 'inventory_mismatch') return `실사세션:${sr.sessionId || '-'}`;
      if (sr.invoiceId) return `전표#${sr.invoiceId}`;
      if (sr.orderId) return `주문#${sr.orderId}`;
      if (sr.kind === 'warehouse_disposal') return `창고폐기(${sr.warehouse || '-'})`;
      return '-';
    })();
    const balanceChange = (req.balanceBefore !== null && req.balanceBefore !== undefined && req.balanceAfter !== null && req.balanceAfter !== undefined)
      ? `${Number(req.balanceBefore).toLocaleString()} → ${Number(req.balanceAfter).toLocaleString()}`
      : '-';

    return {
      '일자': req.date || '',
      '유형': RETURN_RECORD_TYPE_LABELS[rType] || rType,
      '상태': RETURN_STATUS_LABELS[req.status] || req.status || '',
      '사유': req.reason || '',
      '거래처': rType === RETURN_RECORD_TYPES.RETURN_REQUEST ? (req.partner || '') : '(미수금 비연동)',
      '대상창고': rType === RETURN_RECORD_TYPES.RETURN_REQUEST ? (req.restockWarehouse || '') : (req.sourceWarehouse || req.restockWarehouse || ''),
      '원전표/실사세션': refLabel,
      '품목(스냅샷)': itemsSummary,
      '총수량': Number(req.totalQty || 0),
      '반품매출액(원)': rType === RETURN_RECORD_TYPES.RETURN_REQUEST ? Number(req.totalAmount || 0) : 0,
      '원가손실액(원)': rType !== RETURN_RECORD_TYPES.RETURN_REQUEST ? Number(req.totalCostLoss || 0) : 0,
      '귀책/변상구분': lMeta.label,
      '변상대상': req.claimTarget || '',
      '변상청구액(원)': Number(req.claimAmount || 0),
      'Lot/유통기한': lotSummary,
      '미수금 전후잔액': balanceChange,
      '작성자': req.requester || '',
      '검수자': req.inspector || '',
      '승인자': req.approver || '',
      '전자확인건수': Array.isArray(req.handoverLogs) ? req.handoverLogs.length : 0,
      '비고': req.memo || ''
    };
  });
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

/**
 * Formats a sales-ledger item display name.
 * For return invoices (type === 'return' or isReturn === true), appends `반품` and `(사유)`
 * after the snapshot product name.
 */
export function formatSalesLedgerItemName(invoice, item) {
  const baseName = String(item?.productNameSnapshot || item?.name || '').trim() || '품목';
  const isReturn = Boolean(invoice?.type === 'return' || invoice?.isReturn === true);
  if (!isReturn) return baseName;
  const reason = String(item?.returnReason || invoice?.returnReason || '').trim();
  return reason ? `${baseName} 반품 (${reason})` : `${baseName} 반품`;
}
