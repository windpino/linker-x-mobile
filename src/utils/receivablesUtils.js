/**
 * receivablesUtils.js
 * 매출원장(SalesLedger) 및 매입원장(PurchaseLedger)의 잔액 계산식과
 * 거래처 미수금/미지급금(receivables/payables)을 100% 동일하게 일치시키는 통합 유틸리티
 */

/**
 * 특정 매출처의 실제 매출원장 최종 잔액(미수금)을 특정 전표 목록으로부터 고속 계산합니다.
 * 공식: 기초미수금(receivableBase) + 누적매출액 - 누적입금액 - 누적할인액
 * 
 * @param {Object} partner 거래처 객체
 * @param {Array} partnerInvoices 해당 거래처의 전표 목록 (이미 필터링된 배열)
 * @param {string|null} asOfDate 기준 일자 (optional)
 * @returns {number} 실제 누적 미수금
 */
export const calculatePartnerReceivablesFromInvoices = (partner, partnerInvoices = [], asOfDate = null) => {
  if (!partner) return 0;

  // 1. 기초미수금 (receivableBase 우선)
  const base = (partner.receivableBase !== undefined && partner.receivableBase !== null && partner.receivableBase !== '')
    ? (Number(partner.receivableBase) || 0)
    : (Number(partner.initialReceivables) || 0);

  let totalSales = 0;
  let totalReceived = 0;
  let totalDiscount = 0;

  const len = partnerInvoices ? partnerInvoices.length : 0;
  for (let i = 0; i < len; i++) {
    const inv = partnerInvoices[i];
    if (asOfDate && inv.date >= asOfDate) continue;

    // A. 매출액 (반품전표 type:'return' 은 항상 음수로 차감, 일반 매출전표는 품목 합계 우선)
    const isReturnInv = inv.type === 'return' || inv.isReturn === true;
    if (Array.isArray(inv.items) && inv.items.length > 0) {
      let itemSum = 0;
      const itemsLen = inv.items.length;
      for (let j = 0; j < itemsLen; j++) {
        itemSum += (Number(inv.items[j]?.total) || 0);
      }
      totalSales += isReturnInv ? -Math.abs(itemSum) : itemSum;
    } else if (!inv.isDepositOnly) {
      const amt = Number(inv.totalAmount) || Number(inv.returnTotalAmount) || 0;
      totalSales += isReturnInv ? -Math.abs(amt) : amt;
    }

    // B. 입금액 (매출원장 SalesLedger와 100% 동일한 집계)
    let invReceived = 0;
    if (inv.payments) {
      invReceived = (Number(inv.payments.cash) || 0) +
                    (Number(inv.payments.account) || 0) +
                    (Number(inv.payments.card) || 0) +
                    (Number(inv.payments.bill) || 0);
    }
    if (invReceived === 0 && Number(inv.receivedAmount) > 0) {
      invReceived = Number(inv.receivedAmount) || 0;
    }
    totalReceived += invReceived;

    // C. 할인액
    totalDiscount += Number(inv.discount) || 0;
  }

  return base + totalSales - totalReceived - totalDiscount;
};

/**
 * 특정 매출처의 실제 매출원장 최종 잔액(미수금)을 정확하게 계산합니다.
 * 공식: 기초미수금(receivableBase) + 누적매출액 - 누적입금액 - 누적할인액
 * 
 * @param {Object} partner 거래처 객체
 * @param {Array} salesInvoices 전체 매출전표 목록
 * @param {string|null} asOfDate 기준 일자 (optional)
 * @returns {number} 실제 누적 미수금
 */
export const calculatePartnerReceivables = (partner, salesInvoices = [], asOfDate = null) => {
  if (!partner) return 0;
  const pName = (partner.name || '').trim();

  const base = (partner.receivableBase !== undefined && partner.receivableBase !== null && partner.receivableBase !== '')
    ? (Number(partner.receivableBase) || 0)
    : (Number(partner.initialReceivables) || 0);

  if (!pName) return base;

  // 2. 해당 거래처의 전표 필터링
  const partnerInvoices = (salesInvoices || []).filter(inv => {
    if ((inv.partner || '').trim() !== pName) return false;
    if (asOfDate && inv.date >= asOfDate) return false;
    return true;
  });

  return calculatePartnerReceivablesFromInvoices(partner, partnerInvoices, asOfDate);
};

export const calculatePartnerReceivablesAsOfDate = (partner, salesInvoices = [], asOfDate = null) => {
  return calculatePartnerReceivables(partner, salesInvoices, asOfDate);
};

/**
 * 특정 매입처의 실제 매입원장 최종 잔액(미지급금)을 특정 매입전표 목록으로부터 고속 계산합니다.
 * 공식: 기초미지급(payableBase) + 누적매입액 - 누적지급액 - 누적할인액
 * 
 * @param {Object} partner 거래처 객체
 * @param {Array} partnerInvoices 해당 거래처의 매입전표 목록 (이미 필터링된 배열)
 * @returns {number} 실제 누적 미지급금
 */
export const calculatePartnerPayablesFromInvoices = (partner, partnerInvoices = []) => {
  if (!partner) return 0;

  // 1. 기초미지급금 (payableBase 우선)
  const base = (partner.payableBase !== undefined && partner.payableBase !== null && partner.payableBase !== '')
    ? (Number(partner.payableBase) || 0)
    : (Number(partner.initialPayables) || 0);

  let totalPurchases = 0;
  let totalPaid = 0;
  let totalDiscount = 0;

  const len = partnerInvoices ? partnerInvoices.length : 0;
  for (let i = 0; i < len; i++) {
    const inv = partnerInvoices[i];

    // A. 매입액 (품목 합계 우선, 없으면 totalAmount)
    if (Array.isArray(inv.items) && inv.items.length > 0) {
      let itemSum = 0;
      const itemsLen = inv.items.length;
      for (let j = 0; j < itemsLen; j++) {
        itemSum += (Number(inv.items[j]?.total) || 0);
      }
      totalPurchases += itemSum;
    } else if (!inv.isWithdrawalOnly) {
      totalPurchases += Number(inv.totalAmount) || 0;
    }

    // B. 지급액
    let invPaid = 0;
    if (inv.payments) {
      invPaid = (Number(inv.payments.cash) || 0) +
                (Number(inv.payments.account) || 0) +
                (Number(inv.payments.card) || 0) +
                (Number(inv.payments.bill) || 0);
    }
    if (invPaid === 0 && Number(inv.paidAmount) > 0) {
      invPaid = Number(inv.paidAmount) || 0;
    }
    totalPaid += invPaid;

    // C. 할인액
    totalDiscount += Number(inv.discount) || 0;
  }

  return base + totalPurchases - totalPaid - totalDiscount;
};

/**
 * 특정 매입처의 실제 매입원장 최종 잔액(미지급금)을 정확하게 계산합니다.
 * 공식: 기초미지급(payableBase) + 누적매입액 - 누적지급액 - 누적할인액
 * 
 * @param {Object} partner 거래처 객체
 * @param {Array} purchaseInvoices 전체 매입전표 목록
 * @returns {number} 실제 누적 미지급금
 */
export const calculatePartnerPayables = (partner, purchaseInvoices = []) => {
  if (!partner) return 0;
  const pName = (partner.name || '').trim();

  const base = (partner.payableBase !== undefined && partner.payableBase !== null && partner.payableBase !== '')
    ? (Number(partner.payableBase) || 0)
    : (Number(partner.initialPayables) || 0);

  if (!pName) return base;

  // 2. 해당 거래처의 매입전표 필터링
  const partnerInvoices = (purchaseInvoices || []).filter(inv => (inv.partner || '').trim() === pName);

  return calculatePartnerPayablesFromInvoices(partner, partnerInvoices);
};

/**
 * 모든 거래처의 실제 누적 미수금을 단 1회 순회(O(N + P))로 일괄 고속 계산합니다.
 * @param {Array} partners 전체 거래처 목록
 * @param {Array} salesInvoices 전체 매출전표 목록
 * @param {string|null} asOfDate 기준 일자 (optional)
 * @returns {Map<string, number>} 거래처명 -> 실제 누적 미수금 Map
 */
export const calculateAllPartnersReceivablesMap = (partners = [], salesInvoices = [], asOfDate = null) => {
  const resultMap = new Map();
  const partnerAcc = new Map();

  (partners || []).forEach(p => {
    const pName = (p?.name || '').trim();
    if (!pName) return;
    const base = (p.receivableBase !== undefined && p.receivableBase !== null && p.receivableBase !== '')
      ? (Number(p.receivableBase) || 0)
      : (Number(p.initialReceivables) || 0);
    partnerAcc.set(pName, { base, sales: 0, received: 0, discount: 0 });
  });

  (salesInvoices || []).forEach(inv => {
    if (asOfDate && inv.date >= asOfDate) return;
    const pName = (inv.partner || '').trim();
    if (!pName) return;

    let record = partnerAcc.get(pName);
    if (!record) {
      record = { base: 0, sales: 0, received: 0, discount: 0 };
      partnerAcc.set(pName, record);
    }

    if (Array.isArray(inv.items) && inv.items.length > 0) {
      let itemSum = 0;
      for (let j = 0; j < inv.items.length; j++) {
        itemSum += (Number(inv.items[j]?.total) || 0);
      }
      record.sales += itemSum;
    } else if (!inv.isDepositOnly) {
      record.sales += Number(inv.totalAmount) || 0;
    }

    let invReceived = 0;
    if (inv.payments) {
      invReceived = (Number(inv.payments.cash) || 0) +
                    (Number(inv.payments.account) || 0) +
                    (Number(inv.payments.card) || 0) +
                    (Number(inv.payments.bill) || 0);
    }
    if (invReceived === 0 && Number(inv.receivedAmount) > 0) {
      invReceived = Number(inv.receivedAmount) || 0;
    }
    record.received += invReceived;
    record.discount += Number(inv.discount) || 0;
  });

  partnerAcc.forEach((val, pName) => {
    resultMap.set(pName, val.base + val.sales - val.received - val.discount);
  });

  return resultMap;
};

/**
 * 모든 매입처의 실제 누적 미지급금을 단 1회 순회(O(N + P))로 일괄 고속 계산합니다.
 * @param {Array} partners 전체 거래처 목록
 * @param {Array} purchaseInvoices 전체 매입전표 목록
 * @returns {Map<string, number>} 거래처명 -> 실제 누적 미지급금 Map
 */
export const calculateAllPartnersPayablesMap = (partners = [], purchaseInvoices = []) => {
  const resultMap = new Map();
  const partnerAcc = new Map();

  (partners || []).forEach(p => {
    const pName = (p?.name || '').trim();
    if (!pName) return;
    const base = (p.payableBase !== undefined && p.payableBase !== null && p.payableBase !== '')
      ? (Number(p.payableBase) || 0)
      : (Number(p.initialPayables) || 0);
    partnerAcc.set(pName, { base, purchases: 0, paid: 0, discount: 0 });
  });

  (purchaseInvoices || []).forEach(inv => {
    const pName = (inv.partner || '').trim();
    if (!pName) return;

    let record = partnerAcc.get(pName);
    if (!record) {
      record = { base: 0, purchases: 0, paid: 0, discount: 0 };
      partnerAcc.set(pName, record);
    }

    if (Array.isArray(inv.items) && inv.items.length > 0) {
      let itemSum = 0;
      for (let j = 0; j < inv.items.length; j++) {
        itemSum += (Number(inv.items[j]?.total) || 0);
      }
      record.purchases += itemSum;
    } else if (!inv.isWithdrawalOnly) {
      record.purchases += Number(inv.totalAmount) || 0;
    }

    let invPaid = 0;
    if (inv.payments) {
      invPaid = (Number(inv.payments.cash) || 0) +
                (Number(inv.payments.account) || 0) +
                (Number(inv.payments.card) || 0) +
                (Number(inv.payments.bill) || 0);
    }
    if (invPaid === 0 && Number(inv.paidAmount) > 0) {
      invPaid = Number(inv.paidAmount) || 0;
    }
    record.paid += invPaid;
    record.discount += Number(inv.discount) || 0;
  });

  partnerAcc.forEach((val, pName) => {
    resultMap.set(pName, val.base + val.purchases - val.paid - val.discount);
  });

  return resultMap;
};

/**
 * 모든 거래처 목록을 매출원장 및 매입원장 잔액과 1:1로 일치하도록 동기화합니다.
 * 고성능 최적화: 전체 전표를 1회만 순회하여 Map으로 인덱싱한 뒤 O(1) 매칭 (O(N*M) -> O(N+M))
 * 
 * @param {Array} partners 거래처 배열
 * @param {Array} salesInvoices 매출전표 배열
 * @param {Array} purchaseInvoices 매입전표 배열
 * @returns {{ updatedPartners: Array, hasChanges: boolean }}
 */
export const syncAllPartnersBalances = (partners = [], salesInvoices = [], purchaseInvoices = []) => {
  if (!Array.isArray(partners) || partners.length === 0) {
    return { updatedPartners: partners, hasChanges: false };
  }

  // 1. 고속 해시 맵 인덱싱 (전표 목록 1회 선형 순회)
  const salesMap = new Map();
  if (Array.isArray(salesInvoices)) {
    const sLen = salesInvoices.length;
    for (let i = 0; i < sLen; i++) {
      const inv = salesInvoices[i];
      const pName = (inv?.partner || '').trim();
      if (!pName) continue;
      let list = salesMap.get(pName);
      if (!list) {
        list = [];
        salesMap.set(pName, list);
      }
      list.push(inv);
    }
  }

  const purchaseMap = new Map();
  if (Array.isArray(purchaseInvoices)) {
    const pLen = purchaseInvoices.length;
    for (let i = 0; i < pLen; i++) {
      const inv = purchaseInvoices[i];
      const pName = (inv?.partner || '').trim();
      if (!pName) continue;
      let list = purchaseMap.get(pName);
      if (!list) {
        list = [];
        purchaseMap.set(pName, list);
      }
      list.push(inv);
    }
  }

  let hasChanges = false;

  const updatedPartners = partners.map(p => {
    let nextP = null;
    let changed = false;
    const pName = (p?.name || '').trim();

    // 매출처 / 혼합 거래처의 미수금 계산
    if (p.type === '매출처' || p.type === '혼합' || p.type === '매입매출처' || !p.type) {
      const pInvoices = salesMap.get(pName) || [];
      const actualReceivables = calculatePartnerReceivablesFromInvoices(p, pInvoices);
      if (Number(p.receivables || 0) !== actualReceivables) {
        if (!nextP) nextP = { ...p };
        nextP.receivables = actualReceivables;
        changed = true;
      }
    }

    // 매입처 / 혼합 거래처의 미지급금 계산
    if (p.type === '매입처' || p.type === '혼합') {
      const pPurchases = purchaseMap.get(pName) || [];
      const actualPayables = calculatePartnerPayablesFromInvoices(p, pPurchases);
      if (p.type === '매입처') {
        if (Number(p.receivables || p.payables || 0) !== actualPayables) {
          if (!nextP) nextP = { ...p };
          nextP.receivables = actualPayables;
          nextP.payables = actualPayables;
          changed = true;
        }
      } else if (p.type === '혼합') {
        if (Number(p.payables || 0) !== actualPayables) {
          if (!nextP) nextP = { ...p };
          nextP.payables = actualPayables;
          changed = true;
        }
      }
    }

    if (changed) {
      hasChanges = true;
      return nextP;
    }
    return p;
  });

  return { updatedPartners, hasChanges };
};
