/**
 * Shared pure utilities for partner-specific special prices (거래처별 특별단가).
 * Used identically across PC (SalesInvoice, SalesOrder, PartnerSpecialPriceManager)
 * and Mobile so modified unit prices are remembered per-partner and synced to bundles.
 */

export function getProductNormalPrice(product) {
  if (!product) return 0;
  const raw = Number(product.salesPriceSingle ?? product.salesPrice ?? 0);
  return Number.isFinite(raw) && raw >= 0 ? raw : 0;
}

export function resolvePartnerMeta(partnerOrName, partners = []) {
  if (!partnerOrName) return { partnerId: '', partnerName: '' };
  if (typeof partnerOrName === 'object') {
    const rawName = String(partnerOrName.name || partnerOrName.partnerName || '').trim();
    const rawId = partnerOrName.id !== undefined && partnerOrName.id !== null ? String(partnerOrName.id).trim() : '';
    if (rawId && rawName) return { partnerId: rawId, partnerName: rawName };
    const matched = (partners || []).find(
      p => (rawId && String(p.id) === rawId) || (rawName && String(p.name || '').trim() === rawName)
    );
    return {
      partnerId: matched?.id !== undefined && matched?.id !== null ? String(matched.id).trim() : rawId,
      partnerName: String(matched?.name || rawName).trim()
    };
  }
  const cleanName = String(partnerOrName).trim();
  if (!cleanName) return { partnerId: '', partnerName: '' };
  const matched = (partners || []).find(p => String(p.name || '').trim() === cleanName);
  return {
    partnerId: matched?.id !== undefined && matched?.id !== null ? String(matched.id).trim() : '',
    partnerName: cleanName
  };
}

export function resolveProductMeta(productOrIdOrName, products = []) {
  if (!productOrIdOrName) {
    return { productId: '', productName: '', product: null, normalPrice: 0 };
  }
  if (typeof productOrIdOrName === 'object') {
    const rawId = productOrIdOrName.id !== undefined && productOrIdOrName.id !== null
      ? String(productOrIdOrName.id).trim()
      : (productOrIdOrName.productId !== undefined && productOrIdOrName.productId !== null ? String(productOrIdOrName.productId).trim() : '');
    const rawName = String(productOrIdOrName.name || productOrIdOrName.productName || '').trim();
    const matched = (products || []).find(
      p => (rawId && String(p.id) === rawId) || (rawName && String(p.name || '').trim() === rawName)
    );
    const resolvedProd = matched || productOrIdOrName;
    const productId = resolvedProd.id !== undefined && resolvedProd.id !== null ? String(resolvedProd.id).trim() : rawId;
    const productName = String(resolvedProd.name || resolvedProd.productName || rawName).trim();
    return {
      productId,
      productName,
      product: resolvedProd,
      normalPrice: getProductNormalPrice(resolvedProd)
    };
  }
  const key = String(productOrIdOrName).trim();
  const matched = (products || []).find(p => String(p.id) === key || String(p.name || '').trim() === key);
  if (!matched) {
    return { productId: '', productName: key, product: null, normalPrice: 0 };
  }
  return {
    productId: matched.id !== undefined && matched.id !== null ? String(matched.id).trim() : '',
    productName: String(matched.name || '').trim(),
    product: matched,
    normalPrice: getProductNormalPrice(matched)
  };
}

function isSameRecordPartner(sp, partnerId, partnerName) {
  const spPartnerId = sp?.partnerId !== undefined && sp?.partnerId !== null ? String(sp.partnerId).trim() : '';
  const spPartnerName = String(sp?.partnerName || '').trim();
  if (partnerId && spPartnerId) return spPartnerId === partnerId;
  return Boolean(partnerName && spPartnerName && spPartnerName === partnerName);
}

function isSameRecordProduct(sp, productId, productName) {
  const spProdId = sp?.productId !== undefined && sp?.productId !== null ? String(sp.productId).trim() : '';
  const spProdName = String(sp?.productName || '').trim();
  if (productId && spProdId) return spProdId === productId;
  return Boolean(productName && spProdName && spProdName === productName);
}

export function findPartnerSpecialPrice(specialPrices = [], partner, product, partners = [], products = []) {
  const { partnerId, partnerName } = resolvePartnerMeta(partner, partners);
  if (!partnerId && !partnerName) return null;
  const { productId, productName } = resolveProductMeta(product, products);
  if (!productId && !productName) return null;

  let best = null;
  let bestScore = -1;

  (specialPrices || []).forEach((sp, idx) => {
    if (!sp) return;
    if (!isSameRecordPartner(sp, partnerId, partnerName)) return;
    if (!isSameRecordProduct(sp, productId, productName)) return;
    const ts = Date.parse(sp.updatedAt || sp.createdAt || '') || 0;
    const score = ts > 0 ? ts : idx;
    if (!best || score >= bestScore) {
      best = sp;
      bestScore = score;
    }
  });

  return best;
}

export function resolvePartnerProductPrice(product, partner, specialPrices = [], partners = [], products = []) {
  const normalPrice = getProductNormalPrice(product);
  const record = findPartnerSpecialPrice(specialPrices, partner, product, partners, products);
  if (
    record &&
    record.specialPrice !== undefined &&
    record.specialPrice !== null &&
    record.specialPrice !== '' &&
    !Number.isNaN(Number(record.specialPrice))
  ) {
    return {
      price: Number(record.specialPrice),
      isSpecialPrice: true,
      record,
      normalPrice
    };
  }
  return {
    price: normalPrice,
    isSpecialPrice: false,
    record: null,
    normalPrice
  };
}

export function resolveAutoItemPrice({ product, partner, specialPrices = [], partners = [], products = [], qty = 1, manualPrice = null }) {
  const { price: defaultPrice, isSpecialPrice, record, normalPrice } = resolvePartnerProductPrice(
    product,
    partner,
    specialPrices,
    partners,
    products
  );

  // If the user explicitly edited the price input away from the auto-loaded defaultPrice, honor the edited amount
  if (manualPrice !== null && manualPrice !== undefined && !Number.isNaN(Number(manualPrice)) && Number(manualPrice) !== defaultPrice) {
    return {
      price: Number(manualPrice),
      isSpecialPrice: false,
      isModified: true,
      isBoxApplied: false,
      record,
      normalPrice
    };
  }

  // Partner's remembered special price takes precedence over generic box discount
  if (isSpecialPrice) {
    return {
      price: defaultPrice,
      isSpecialPrice: true,
      isModified: false,
      isBoxApplied: false,
      record,
      normalPrice
    };
  }

  const numQty = Number(qty);
  const innerQty = Number(product?.innerQty || 0);
  const boxPrice = Number(product?.salesPriceBox || 0);
  if (innerQty > 1 && numQty === innerQty && boxPrice > 0) {
    return {
      price: boxPrice / numQty,
      isSpecialPrice: false,
      isModified: false,
      isBoxApplied: true,
      record: null,
      normalPrice
    };
  }

  return {
    price: defaultPrice,
    isSpecialPrice: false,
    isModified: false,
    isBoxApplied: false,
    record: null,
    normalPrice
  };
}

export function shouldSaveEditedSpecialPrice({ existingRecord, normalPrice, newPrice }) {
  const numPrice = Number(newPrice);
  if (newPrice === '' || newPrice === null || newPrice === undefined || !Number.isFinite(numPrice) || numPrice < 0) {
    return false;
  }
  if (existingRecord) {
    return Number(existingRecord.specialPrice) !== numPrice;
  }
  return Number(normalPrice) !== numPrice;
}

function stableHashHex(input) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const str = String(input || '');
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function makeDeterministicSpecialPriceId(companyId, partnerId, partnerName, productId, productName) {
  const pKey = partnerId || partnerName;
  const prodKey = productId || productName;
  return `sp_${stableHashHex(`${companyId}|${pKey}|${prodKey}`)}`;
}

export function upsertPartnerSpecialPrices({
  specialPrices = [],
  entries = [],
  partners = [],
  products = [],
  companyId = 'default',
  actorName = '시스템',
  sourceName = '매출전표',
  nowIso = new Date().toISOString()
}) {
  let workingList = Array.isArray(specialPrices) ? [...specialPrices] : [];
  const changedRecords = [];
  const designatedDate = String(nowIso).split('T')[0];

  for (const entry of entries || []) {
    if (!entry) continue;
    const { partner, product, newPrice } = entry;
    const { partnerId, partnerName } = resolvePartnerMeta(partner, partners);
    if (!partnerName && !partnerId) continue;

    const { productId, productName, product: prodObj, normalPrice } = resolveProductMeta(product, products);
    if (!prodObj && !productId) continue;
    if (!productName && !productId) continue;

    const existingSP = findPartnerSpecialPrice(workingList, { id: partnerId, name: partnerName }, prodObj || { id: productId, name: productName }, partners, products);
    if (!shouldSaveEditedSpecialPrice({ existingRecord: existingSP, normalPrice, newPrice })) {
      continue;
    }

    const numPrice = Number(newPrice);
    const spId = existingSP
      ? String(existingSP._docId || existingSP.id || makeDeterministicSpecialPriceId(companyId, partnerId, partnerName, productId, productName))
      : makeDeterministicSpecialPriceId(companyId, partnerId, partnerName, productId, productName);

    const record = {
      id: spId,
      _docId: spId,
      partnerId,
      partnerName,
      productId,
      productName,
      specialPrice: numPrice,
      memo: `${sourceName}에서 단가 수정으로 자동 등록됨`,
      source: sourceName,
      companyId,
      createdAt: existingSP?.createdAt || nowIso,
      creator: existingSP?.creator || actorName || '시스템',
      updatedAt: nowIso,
      updatedBy: actorName || '시스템',
      designatedDate,
      designatedBy: actorName || '시스템'
    };

    workingList = workingList.filter(sp => {
      if (!sp) return false;
      const curId = String(sp._docId || sp.id || '');
      if (curId && curId === spId) return false;
      return !(isSameRecordPartner(sp, partnerId, partnerName) && isSameRecordProduct(sp, productId, productName));
    });
    workingList.push(record);
    changedRecords.push(record);
  }

  return {
    nextList: workingList,
    changedRecords
  };
}
