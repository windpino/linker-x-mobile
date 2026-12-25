/**
 * Immutable product-snapshot utilities shared by PC & Mobile.
 * Freezes productNameSnapshot, specSnapshot, unitPriceSnapshot at document issue/save time
 * so editing a product in `products` never retroactively mutates issued orders/invoices/returns.
 */

export function getItemSnapshotName(item) {
  if (!item || typeof item !== 'object') return '';
  return String(item.productNameSnapshot || item.name || item.item || '').trim();
}

export function getItemSnapshotSpec(item) {
  if (!item || typeof item !== 'object') return '';
  if (item.specSnapshot !== undefined && item.specSnapshot !== null) {
    return String(item.specSnapshot);
  }
  return item.spec !== undefined && item.spec !== null ? String(item.spec) : '';
}

export function getItemSnapshotUnitPrice(item) {
  if (!item || typeof item !== 'object') return 0;
  if (item.unitPriceSnapshot !== undefined && item.unitPriceSnapshot !== null && item.unitPriceSnapshot !== '') {
    return Number(item.unitPriceSnapshot) || 0;
  }
  return Number(item.price ?? item.unitPrice ?? 0) || 0;
}

export function resolveProductForItem(item, products = []) {
  if (!item || !Array.isArray(products) || products.length === 0) return null;
  if (item.productId !== undefined && item.productId !== null && item.productId !== '') {
    const byId = products.find((p) => p && String(p.id) === String(item.productId));
    if (byId) return byId;
  }
  const targetName = String(item.productNameSnapshot || item.name || item.item || '').trim();
  if (!targetName) return null;
  return products.find((p) => p && String(p.name || '').trim() === targetName) || null;
}

/**
 * Freezes snapshot fields onto every line item.
 * - Preserves existing snapshot values when an item already belongs to `existingItems` (matched by id or productId+name).
 * - Keeps `name` === `productNameSnapshot` and `spec` === `specSnapshot` so all existing display,
 *   print, and Excel export logic renders the frozen snapshot without retroactive master overrides.
 */
export function attachProductSnapshotsToItems(
  items,
  products = [],
  { existingItems = null, nowIso = new Date().toISOString() } = {}
) {
  if (!Array.isArray(items)) return [];
  const prevList = Array.isArray(existingItems) ? existingItems : [];

  return items.map((item) => {
    if (!item || typeof item !== 'object') return item;

    const matchedPrev = prevList.find((prev) => {
      if (!prev) return false;
      if (item.id !== undefined && item.id !== null && prev.id !== undefined && prev.id !== null) {
        if (String(prev.id) === String(item.id)) {
          // Ensure the row wasn't replaced with a completely different product
          const sameProdId = item.productId && prev.productId && String(item.productId) === String(prev.productId);
          const sameName = String(item.name || '').trim() && String(item.name || '').trim() === String(prev.productNameSnapshot || prev.name || '').trim();
          return Boolean(sameProdId || sameName);
        }
      }
      return false;
    });

    const master = resolveProductForItem(item, products);
    const hasOwnSnapshot = Boolean(item.productNameSnapshot);
    const hasPrevSnapshot = Boolean(matchedPrev?.productNameSnapshot);

    const productId = item.productId ?? matchedPrev?.productId ?? master?.id ?? null;
    const productNameSnapshot = hasOwnSnapshot
      ? String(item.productNameSnapshot)
      : (hasPrevSnapshot
          ? String(matchedPrev.productNameSnapshot)
          : String(item.name || item.item || master?.name || '').trim());

    const specSnapshot = item.specSnapshot !== undefined && item.specSnapshot !== null
      ? String(item.specSnapshot)
      : (matchedPrev && matchedPrev.specSnapshot !== undefined && matchedPrev.specSnapshot !== null
          ? String(matchedPrev.specSnapshot)
          : String(item.spec ?? master?.spec ?? ''));

    const rawPrice = item.unitPriceSnapshot !== undefined && item.unitPriceSnapshot !== null && item.unitPriceSnapshot !== ''
      ? item.unitPriceSnapshot
      : (item.price !== undefined && item.price !== null && item.price !== ''
          ? item.price
          : (item.unitPrice !== undefined && item.unitPrice !== null && item.unitPrice !== ''
              ? item.unitPrice
              : (matchedPrev?.unitPriceSnapshot ?? matchedPrev?.price ?? master?.salesPriceSingle ?? master?.salesPrice ?? master?.price ?? 0)));
    const unitPriceSnapshot = Number(rawPrice) || 0;

    const snapshotCapturedAt = item.snapshotCapturedAt || matchedPrev?.snapshotCapturedAt || nowIso;

    return {
      ...item,
      productId,
      name: productNameSnapshot,
      spec: specSnapshot,
      productNameSnapshot,
      specSnapshot,
      unitPriceSnapshot,
      snapshotCapturedAt
    };
  });
}

/**
 * Determines whether a document is still unissued / draft / pending and thus eligible
 * for an optional user-confirmed product name refresh.
 */
export function isUnissuedDraftDocument(doc, kind = 'salesOrder') {
  if (!doc || typeof doc !== 'object') return false;
  if (doc.isDeleted === true || doc.status === 'deleted') return false;
  if (doc.isDraft === true || doc.status === 'draft' || doc.status === '임시저장') return true;

  if (kind === 'salesOrder') {
    if (doc.isCompleted === true) return false;
    if (doc.status === '완료' || doc.status === 'completed' || doc.status === '납품완료') return false;
    if (doc.salesInvoiceId || doc.invoiceId) return false;
    return true;
  }

  if (kind === 'stockTransferRequest' || kind === 'returnRequest') {
    return doc.status === 'pending';
  }

  // salesInvoice, purchaseInvoice, returnInvoice are treated as issued unless explicitly flagged as draft
  return false;
}

function itemMatchesProduct(item, productId, previousName) {
  if (!item || typeof item !== 'object') return false;
  const pidStr = productId !== undefined && productId !== null && productId !== '' ? String(productId) : '';
  if (pidStr && item.productId !== undefined && item.productId !== null && String(item.productId) === pidStr) {
    return true;
  }
  const prevTrim = String(previousName || '').trim();
  if (!prevTrim) return false;
  const itemName = String(item.productNameSnapshot || item.name || item.item || '').trim();
  return itemName === prevTrim;
}

function docMatchesCompany(doc, companyId) {
  if (!companyId) return true;
  if (!doc?.companyId) return false;
  return String(doc.companyId) === String(companyId);
}

/**
 * Finds unissued/draft/pending documents strictly within `companyId` that reference the renamed product.
 */
export function findUnissuedDocumentsUsingProduct({
  companyId = '',
  productId = null,
  previousName = '',
  salesOrders = [],
  stockTransferRequests = [],
  returnRequests = []
} = {}) {
  const matchList = (list, kind) =>
    (Array.isArray(list) ? list : [])
      .filter((doc) => docMatchesCompany(doc, companyId) && isUnissuedDraftDocument(doc, kind))
      .filter((doc) => Array.isArray(doc.items) && doc.items.some((it) => itemMatchesProduct(it, productId, previousName)))
      .map((doc) => doc.id);

  const salesOrderIds = matchList(salesOrders, 'salesOrder');
  const stockTransferRequestIds = matchList(stockTransferRequests, 'stockTransferRequest');
  const returnRequestIds = matchList(returnRequests, 'returnRequest');

  return {
    salesOrderIds,
    stockTransferRequestIds,
    returnRequestIds,
    totalCount: salesOrderIds.length + stockTransferRequestIds.length + returnRequestIds.length
  };
}

/**
 * Purely refreshes ONLY matching unissued/draft/pending documents within `companyId`.
 * Issued invoices, completed orders, and documents from other companies are NEVER modified.
 */
export function refreshUnissuedDocumentsProductName({
  companyId = '',
  productId = null,
  previousName = '',
  newName = '',
  newSpec = undefined,
  docs = [],
  kind = 'salesOrder',
  nowIso = new Date().toISOString()
} = {}) {
  const cleanNewName = String(newName || '').trim();
  if (!cleanNewName || !Array.isArray(docs)) {
    return { docs: Array.isArray(docs) ? docs : [], updatedCount: 0 };
  }

  let updatedCount = 0;
  const nextDocs = docs.map((doc) => {
    if (!docMatchesCompany(doc, companyId) || !isUnissuedDraftDocument(doc, kind)) {
      return doc;
    }
    if (!Array.isArray(doc.items) || doc.items.length === 0) return doc;

    let docChanged = false;
    const nextItems = doc.items.map((item) => {
      if (!itemMatchesProduct(item, productId, previousName)) return item;
      docChanged = true;
      const nextSpecVal = newSpec !== undefined && newSpec !== null ? String(newSpec) : (item.specSnapshot ?? item.spec ?? '');
      return {
        ...item,
        productId: item.productId ?? productId ?? null,
        name: cleanNewName,
        spec: nextSpecVal,
        productNameSnapshot: cleanNewName,
        specSnapshot: nextSpecVal,
        snapshotCapturedAt: nowIso
      };
    });

    if (!docChanged) return doc;
    updatedCount += 1;
    return {
      ...doc,
      items: nextItems,
      updatedAt: nowIso
    };
  });

  return { docs: nextDocs, updatedCount };
}
