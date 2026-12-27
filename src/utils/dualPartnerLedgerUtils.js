import { allocateUniqueNumericId } from './orderWarehouseUtils.js';

export function normalizePartnerKey(name) {
  return String(name || '').trim().toLowerCase();
}

export function isDualPartner(partner) {
  if (!partner || typeof partner !== 'object') return false;
  if (partner.isDeleted === true || partner.status === 'inactive' || partner.status === 'deleted') {
    return false;
  }
  const rawType = String(partner.type || partner.partnerType || '').trim();
  if (!rawType) return false;
  const compact = rawType.replace(/[\s/·,_-]+/g, '').toLowerCase();
  if (compact === '혼합' || compact === '매입매출처' || compact === '매출매입처' || compact === 'both' || compact === 'mixed') {
    return true;
  }
  if (compact.includes('매입') && compact.includes('매출')) {
    return true;
  }
  return false;
}

export function buildDualPartnerNameSet(partners = []) {
  const set = new Set();
  (Array.isArray(partners) ? partners : []).forEach((p) => {
    if (!isDualPartner(p)) return;
    const candidates = [
      p.name,
      p.abbreviation,
      p.previousName,
      ...(Array.isArray(p.aliases) ? p.aliases : [])
    ];
    candidates.forEach((c) => {
      const key = normalizePartnerKey(c);
      if (key) set.add(key);
    });
  });
  return set;
}

export function isPurchaseFromDualPartner(purchaseInv, dualPartnerNameSet, resolvePartnerName) {
  if (!purchaseInv || !dualPartnerNameSet || dualPartnerNameSet.size === 0) return false;
  const resolved = resolvePartnerName ? resolvePartnerName(purchaseInv) : purchaseInv.partner;
  const keys = [normalizePartnerKey(resolved), normalizePartnerKey(purchaseInv.partner)].filter(Boolean);
  return keys.some((k) => dualPartnerNameSet.has(k));
}

export function extractPurchaseInvoiceItems(inv) {
  if (!inv || typeof inv !== 'object') return [];
  if (Array.isArray(inv.items) && inv.items.length > 0) {
    return inv.items;
  }
  const totalAmt = Number(inv.totalAmount || 0);
  if (totalAmt > 0 && !inv.isPaymentOnly && inv.type !== 'payment') {
    return [{
      name: inv.memo || '매입',
      spec: '',
      qty: 1,
      price: totalAmt,
      supplyValue: Math.floor(totalAmt / 1.1),
      total: totalAmt
    }];
  }
  return [];
}

export function extractPurchaseInvoicePayments(inv) {
  if (!inv || typeof inv !== 'object') return [];
  const paymentsList = [];
  if (inv.payments && typeof inv.payments === 'object') {
    if (Number(inv.payments.cash) > 0) paymentsList.push({ type: 'cash', amount: Number(inv.payments.cash), label: '지급(현금)' });
    if (Number(inv.payments.account) > 0) {
      const rawAcc = inv.selectedAccount || inv.paymentList?.[0]?.selectedAccount || inv.accountInfo || inv.bankAccount || '';
      const accText = (rawAcc && rawAcc !== '선택안함' && rawAcc !== '-') ? String(rawAcc).trim() : '';
      paymentsList.push({ type: 'account', amount: Number(inv.payments.account), label: accText ? `지급(통장) ${accText}` : '지급(통장)' });
    }
    if (Number(inv.payments.card) > 0) paymentsList.push({ type: 'card', amount: Number(inv.payments.card), label: '지급(카드)' });
    if (Number(inv.payments.bill) > 0) paymentsList.push({ type: 'bill', amount: Number(inv.payments.bill), label: '지급(어음)' });
  }
  const directPaid = Number(inv.paidAmount ?? inv.receivedAmount ?? 0);
  if (paymentsList.length === 0 && directPaid > 0) {
    paymentsList.push({ type: 'cash', amount: directPaid, label: '지급(현금)' });
  }
  return paymentsList;
}

export function getPurchaseInvoiceTotals(inv) {
  const items = extractPurchaseInvoiceItems(inv);
  const purchaseTotal = items.reduce((sum, item) => sum + Number(item.total ?? ((Number(item.qty) || 0) * (Number(item.price) || 0))), 0);
  const paymentsTotal = extractPurchaseInvoicePayments(inv).reduce((sum, pm) => sum + Number(pm.amount || 0), 0);
  const discount = Number(inv?.discount || 0);
  return { purchaseTotal, paymentsTotal, discount, netPayable: purchaseTotal - paymentsTotal - discount };
}

export function calculateDualPartnerPriorPayables({
  purchaseInvoices = [],
  dualPartnerNameSet,
  startDate = '',
  partnerMatcher = null,
  staffMatcher = null,
  resolvePartnerName = null
} = {}) {
  if (!startDate || !dualPartnerNameSet || dualPartnerNameSet.size === 0) return 0;
  let total = 0;
  (Array.isArray(purchaseInvoices) ? purchaseInvoices : []).forEach((inv) => {
    if (!inv || !inv.date || inv.date >= startDate) return;
    if (!isPurchaseFromDualPartner(inv, dualPartnerNameSet, resolvePartnerName)) return;
    if (staffMatcher && !staffMatcher(inv)) return;
    if (partnerMatcher && !partnerMatcher(inv)) return;
    const { netPayable } = getPurchaseInvoiceTotals(inv);
    total += netPayable;
  });
  return total;
}

function isNegativeLineItem(item) {
  if (!item || typeof item !== 'object') return false;
  const qty = Number(item.qty || 0);
  const total = item.total !== undefined && item.total !== null
    ? Number(item.total || 0)
    : qty * Number(item.price || 0);
  return qty < 0 || total < 0;
}

function isAlreadyConvertedInvoice(inv, convertedSourceIds) {
  if (!inv || inv.convertedToPurchaseId) return true;
  if (convertedSourceIds && convertedSourceIds.has(String(inv.id))) return true;
  return false;
}

function computeSalesInvoicePaymentSum(inv) {
  let sum = 0;
  if (inv?.payments && typeof inv.payments === 'object') {
    sum = (Number(inv.payments.cash) || 0) +
      (Number(inv.payments.account) || 0) +
      (Number(inv.payments.card) || 0) +
      (Number(inv.payments.bill) || 0);
  }
  if (sum === 0 && Number(inv?.receivedAmount) > 0) {
    sum = Number(inv.receivedAmount) || 0;
  }
  return sum;
}

export function listPartnersWithNegativeSales({
  salesInvoices = [],
  purchaseInvoices = [],
  resolvePartnerName = null
} = {}) {
  const convertedSourceIds = new Set(
    (Array.isArray(purchaseInvoices) ? purchaseInvoices : [])
      .map((p) => p?.convertedFromSalesInvoiceId)
      .filter((v) => v !== undefined && v !== null && v !== '')
      .map((v) => String(v))
  );

  const summaryMap = new Map();
  (Array.isArray(salesInvoices) ? salesInvoices : []).forEach((inv) => {
    if (!inv || inv.type === 'return' || inv.isReturn === true) return;
    if (isAlreadyConvertedInvoice(inv, convertedSourceIds)) return;
    const items = Array.isArray(inv.items) ? inv.items : [];
    const negItems = items.filter(isNegativeLineItem);
    if (negItems.length === 0) return;

    const pName = String((resolvePartnerName ? resolvePartnerName(inv) : inv.partner) || inv.partner || '').trim();
    if (!pName) return;
    const key = normalizePartnerKey(pName);
    if (!summaryMap.has(key)) {
      summaryMap.set(key, {
        partnerName: pName,
        invoiceCount: 0,
        pureNegativeCount: 0,
        mixedCount: 0,
        negativeItemCount: 0,
        negativeTotalAbs: 0
      });
    }
    const entry = summaryMap.get(key);
    entry.invoiceCount += 1;
    if (negItems.length === items.length) entry.pureNegativeCount += 1;
    else entry.mixedCount += 1;
    entry.negativeItemCount += negItems.length;
    negItems.forEach((item) => {
      const qty = Number(item.qty || 0);
      const total = item.total !== undefined && item.total !== null
        ? Number(item.total || 0)
        : qty * Number(item.price || 0);
      entry.negativeTotalAbs += Math.abs(total);
    });
  });

  return Array.from(summaryMap.values()).sort((a, b) => b.negativeTotalAbs - a.negativeTotalAbs);
}

export function previewNegativeSalesConversion({
  salesInvoices = [],
  purchaseInvoices = [],
  targetPartnerName = '',
  resolvePartnerName = null
} = {}) {
  const targetKey = normalizePartnerKey(targetPartnerName);
  if (!targetKey) {
    return {
      partnerName: '',
      invoiceCount: 0,
      pureNegativeCount: 0,
      mixedCount: 0,
      negativeItemCount: 0,
      negativeTotalAbs: 0,
      alreadyConvertedCount: 0
    };
  }

  const convertedSourceIds = new Set(
    (Array.isArray(purchaseInvoices) ? purchaseInvoices : [])
      .map((p) => p?.convertedFromSalesInvoiceId)
      .filter((v) => v !== undefined && v !== null && v !== '')
      .map((v) => String(v))
  );

  let invoiceCount = 0;
  let pureNegativeCount = 0;
  let mixedCount = 0;
  let negativeItemCount = 0;
  let negativeTotalAbs = 0;
  let alreadyConvertedCount = 0;

  (Array.isArray(salesInvoices) ? salesInvoices : []).forEach((inv) => {
    if (!inv || inv.type === 'return' || inv.isReturn === true) return;
    const rawName = String(inv.partner || '').trim();
    const resolvedName = String((resolvePartnerName ? resolvePartnerName(inv) : rawName) || rawName).trim();
    if (normalizePartnerKey(rawName) !== targetKey && normalizePartnerKey(resolvedName) !== targetKey) return;

    if (convertedSourceIds.has(String(inv.id)) || inv.convertedToPurchaseId) {
      alreadyConvertedCount += 1;
      return;
    }

    const items = Array.isArray(inv.items) ? inv.items : [];
    const negItems = items.filter(isNegativeLineItem);
    if (negItems.length === 0) return;

    invoiceCount += 1;
    if (negItems.length === items.length) pureNegativeCount += 1;
    else mixedCount += 1;
    negativeItemCount += negItems.length;
    negItems.forEach((item) => {
      const qty = Number(item.qty || 0);
      const total = item.total !== undefined && item.total !== null
        ? Number(item.total || 0)
        : qty * Number(item.price || 0);
      negativeTotalAbs += Math.abs(total);
    });
  });

  return {
    partnerName: String(targetPartnerName).trim(),
    invoiceCount,
    pureNegativeCount,
    mixedCount,
    negativeItemCount,
    negativeTotalAbs,
    alreadyConvertedCount
  };
}

export function convertNegativeSalesToPurchases({
  salesInvoices = [],
  purchaseInvoices = [],
  partners = [],
  targetPartnerName = '',
  companyId = '',
  actorName = '관리자',
  nowIso = new Date().toISOString(),
  resolvePartnerName = null
} = {}) {
  const targetClean = String(targetPartnerName || '').trim();
  const targetKey = normalizePartnerKey(targetClean);
  if (!targetKey) {
    return {
      nextSalesInvoices: salesInvoices,
      nextPurchaseInvoices: purchaseInvoices,
      nextPartners: partners,
      partnersChanged: false,
      convertedInvoices: 0,
      convertedItems: 0,
      convertedAmount: 0,
      skippedAlreadyConverted: 0
    };
  }

  const convertedSourceIds = new Set(
    (Array.isArray(purchaseInvoices) ? purchaseInvoices : [])
      .map((p) => p?.convertedFromSalesInvoiceId)
      .filter((v) => v !== undefined && v !== null && v !== '')
      .map((v) => String(v))
  );

  const nextPurchaseInvoices = Array.isArray(purchaseInvoices) ? [...purchaseInvoices] : [];
  const nextSalesInvoices = [];
  let convertedInvoices = 0;
  let convertedItems = 0;
  let convertedAmount = 0;
  let skippedAlreadyConverted = 0;

  (Array.isArray(salesInvoices) ? salesInvoices : []).forEach((inv) => {
    if (!inv || inv.type === 'return' || inv.isReturn === true) {
      nextSalesInvoices.push(inv);
      return;
    }
    const rawName = String(inv.partner || '').trim();
    const resolvedName = String((resolvePartnerName ? resolvePartnerName(inv) : rawName) || rawName).trim();
    const isTarget = normalizePartnerKey(rawName) === targetKey || normalizePartnerKey(resolvedName) === targetKey;
    if (!isTarget) {
      nextSalesInvoices.push(inv);
      return;
    }

    if (convertedSourceIds.has(String(inv.id)) || inv.convertedToPurchaseId) {
      skippedAlreadyConverted += 1;
      nextSalesInvoices.push(inv);
      return;
    }

    const items = Array.isArray(inv.items) ? inv.items : [];
    const negItems = [];
    const keepItems = [];
    items.forEach((item) => {
      if (isNegativeLineItem(item)) negItems.push(item);
      else keepItems.push(item);
    });

    if (negItems.length === 0) {
      nextSalesInvoices.push(inv);
      return;
    }

    const newPurchaseId = allocateUniqueNumericId(nextPurchaseInvoices, Date.now() + nextPurchaseInvoices.length);
    const positiveItems = negItems.map((item, idx) => {
      const qtyAbs = Math.abs(Number(item.qty || 0));
      const rawTotal = item.total !== undefined && item.total !== null
        ? Number(item.total || 0)
        : Number(item.qty || 0) * Number(item.price || 0);
      const totalAbs = Math.abs(rawTotal);
      const priceAbs = Math.abs(Number(item.price || (qtyAbs > 0 ? Math.round(totalAbs / qtyAbs) : totalAbs)));
      const supplyAbs = item.supplyValue !== undefined && item.supplyValue !== null
        ? Math.abs(Number(item.supplyValue || 0))
        : Math.floor(totalAbs / 1.1);
      const taxAbs = item.tax !== undefined && item.tax !== null
        ? Math.abs(Number(item.tax || 0))
        : (totalAbs - supplyAbs);
      return {
        ...item,
        id: item.id !== undefined && item.id !== null ? `${newPurchaseId}_${idx}` : (Date.now() + idx),
        qty: qtyAbs,
        price: priceAbs,
        supplyValue: supplyAbs,
        tax: taxAbs,
        total: totalAbs,
        unitPriceSnapshot: priceAbs
      };
    });

    const purchaseTotalAmount = positiveItems.reduce((s, it) => s + Number(it.total || 0), 0);
    const purchaseSupplyTotal = positiveItems.reduce((s, it) => s + Number(it.supplyValue || 0), 0);
    const purchaseTaxTotal = purchaseTotalAmount - purchaseSupplyTotal;

    const newPurchaseInv = {
      id: newPurchaseId,
      companyId: inv.companyId || companyId || '',
      date: inv.date,
      partner: resolvedName || rawName || targetClean,
      ...(inv.clientId ? { clientId: inv.clientId } : {}),
      ...(inv.partnerId ? { partnerId: inv.partnerId } : {}),
      manager: inv.manager || '',
      creator: actorName || inv.creator || '관리자',
      warehouse: inv.warehouse || '',
      items: positiveItems,
      totalAmount: purchaseTotalAmount,
      supplyValue: purchaseSupplyTotal,
      tax: purchaseTaxTotal,
      discount: 0,
      paidAmount: 0,
      receivedAmount: 0,
      payments: { cash: 0, account: 0, card: 0, bill: 0 },
      memo: inv.memo ? `[매출마이너스 전환] ${inv.memo}` : `[매출마이너스 전환] 원전표 #${inv.id}`,
      convertedFromSalesInvoiceId: String(inv.id),
      convertedAt: nowIso,
      convertedBy: actorName || '관리자',
      createdAt: inv.createdAt || nowIso,
      updatedAt: nowIso
    };

    nextPurchaseInvoices.push(newPurchaseInv);
    convertedSourceIds.add(String(inv.id));
    convertedInvoices += 1;
    convertedItems += positiveItems.length;
    convertedAmount += purchaseTotalAmount;

    const paymentSum = computeSalesInvoicePaymentSum(inv);
    const discountSum = Number(inv.discount || 0);
    const hasPaymentOrDiscount = paymentSum > 0 || discountSum > 0;

    if (keepItems.length > 0) {
      const keepTotal = keepItems.reduce((s, it) => s + Number(it.total || 0), 0);
      const keepSupply = keepItems.reduce((s, it) => s + Number(it.supplyValue !== undefined ? it.supplyValue : Math.floor(Number(it.total || 0) / 1.1)), 0);
      nextSalesInvoices.push({
        ...inv,
        items: keepItems,
        totalAmount: keepTotal,
        supplyValue: keepSupply,
        tax: keepTotal - keepSupply,
        convertedToPurchaseId: String(newPurchaseId),
        convertedToPurchaseAt: nowIso,
        updatedAt: nowIso
      });
    } else if (hasPaymentOrDiscount) {
      // Preserve deposit/payment/discount record on the sales ledger without dropping payments
      nextSalesInvoices.push({
        ...inv,
        items: [],
        totalAmount: 0,
        supplyValue: 0,
        tax: 0,
        isDepositOnly: true,
        type: 'deposit',
        memo: inv.memo || '입금전표',
        convertedToPurchaseId: String(newPurchaseId),
        convertedToPurchaseAt: nowIso,
        updatedAt: nowIso
      });
    }
    // Pure negative invoice with no payments/discount is completely moved to purchaseInvoices
  });

  let partnersChanged = false;
  const nextPartners = (Array.isArray(partners) ? partners : []).map((p) => {
    if (!p || p.isDeleted === true || p.status === 'inactive' || p.status === 'deleted') return p;
    const names = [p.name, p.abbreviation, p.previousName, ...(Array.isArray(p.aliases) ? p.aliases : [])];
    const matchesTarget = names.some((n) => normalizePartnerKey(n) === targetKey);
    if (matchesTarget && !isDualPartner(p)) {
      partnersChanged = true;
      return { ...p, type: '혼합', updatedAt: nowIso };
    }
    return p;
  });

  return {
    nextSalesInvoices,
    nextPurchaseInvoices,
    nextPartners,
    partnersChanged,
    convertedInvoices,
    convertedItems,
    convertedAmount,
    skippedAlreadyConverted
  };
}
