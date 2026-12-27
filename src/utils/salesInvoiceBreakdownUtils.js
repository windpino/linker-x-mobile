export const SALES_BREAKDOWN_TABS = [
  { key: 'staff_warehouse', label: '직원별(창고별)' },
  { key: 'product', label: '품목별' },
  { key: 'partner', label: '거래처별' },
  { key: 'category', label: '카테고리별' }
];

const cleanStr = (value) => {
  const s = String(value ?? '').trim();
  return s && s !== '-' ? s : '';
};

export function getInvoiceSalesAmount(inv) {
  if (!inv) return 0;
  if (Array.isArray(inv.items) && inv.items.length > 0) {
    return inv.items.reduce((sum, item) => sum + (Number(item?.total) || 0), 0);
  }
  return Number(inv.totalAmount) || 0;
}

export function getInvoiceQty(inv) {
  if (!inv) return 0;
  if (Array.isArray(inv.items) && inv.items.length > 0) {
    return inv.items.reduce((sum, item) => sum + (Number(item?.qty) || 0), 0);
  }
  return 0;
}

export function resolveInvoiceStaffName(inv, partnerObj = null) {
  if (!inv) return '미지정';
  return (
    cleanStr(inv.manager) ||
    cleanStr(inv.creator) ||
    cleanStr(partnerObj?.manager) ||
    '미지정'
  );
}

export function resolveInvoiceWarehouseName(inv, { staffList = [], warehouses = [], staffName = '' } = {}) {
  const explicitWh =
    cleanStr(inv?.warehouse) ||
    cleanStr(inv?.outWarehouse) ||
    cleanStr(inv?.warehouseName);
  if (explicitWh) return explicitWh;

  const targetStaff = cleanStr(staffName) || cleanStr(inv?.manager) || cleanStr(inv?.creator);
  if (targetStaff && Array.isArray(staffList)) {
    const matched = staffList.find(
      (s) => cleanStr(s?.name || s?.staffName) === targetStaff
    );
    const staffWh = cleanStr(matched?.warehouse);
    if (staffWh) return staffWh;
  }

  if (Array.isArray(warehouses) && warehouses.length > 0) {
    const mainWh = warehouses.find((w) => w?.isMain && cleanStr(w?.name));
    if (mainWh) return cleanStr(mainWh.name);
    const firstWh = warehouses.find((w) => cleanStr(w?.name));
    if (firstWh) return cleanStr(firstWh.name);
  }

  return '기본창고';
}

export function resolveItemCategoryName(item, productById, productByName) {
  const direct =
    cleanStr(item?.category) ||
    cleanStr(item?.mainCategory) ||
    cleanStr(item?.subCategory);
  if (direct) return direct;

  const pId = cleanStr(item?.productId || item?.id);
  const byId = pId && productById ? productById.get(pId) : null;
  if (byId) {
    const cat =
      cleanStr(byId.category) ||
      cleanStr(byId.mainCategory) ||
      cleanStr(byId.subCategory);
    if (cat) return cat;
  }

  const pName = cleanStr(item?.productNameSnapshot || item?.name).toLowerCase();
  const byName = pName && productByName ? productByName.get(pName) : null;
  if (byName) {
    const cat =
      cleanStr(byName.category) ||
      cleanStr(byName.mainCategory) ||
      cleanStr(byName.subCategory);
    if (cat) return cat;
  }

  return '미분류';
}

function toSharePct(amount, grandTotal) {
  if (!grandTotal || grandTotal === 0) return 0;
  return Number(((amount / grandTotal) * 100).toFixed(1));
}

export function buildSalesInvoiceBreakdown({
  invoices = [],
  mode = 'staff_warehouse',
  products = [],
  partners = [],
  staffList = [],
  warehouses = [],
  getPartnerName = null
} = {}) {
  const list = Array.isArray(invoices) ? invoices : [];

  const partnerByName = new Map();
  (partners || []).forEach((p) => {
    const name = cleanStr(p?.name);
    if (name) partnerByName.set(name.toLowerCase(), p);
  });

  const productById = new Map();
  const productByName = new Map();
  (products || []).forEach((p) => {
    if (!p) return;
    if (p.id !== undefined && p.id !== null && p.id !== '') {
      productById.set(String(p.id), p);
    }
    if (p._docId) productById.set(String(p._docId), p);
    if (p.productId) productById.set(String(p.productId), p);
    const name = cleanStr(p.name);
    if (name) productByName.set(name.toLowerCase(), p);
    const abbr = cleanStr(p.abbreviation);
    if (abbr) productByName.set(abbr.toLowerCase(), p);
  });

  const safeMode = SALES_BREAKDOWN_TABS.some((t) => t.key === mode)
    ? mode
    : 'staff_warehouse';

  const rowMap = new Map();
  const warehouseMap = new Map();

  let grandTotalSales = 0;
  let grandTotalQty = 0;
  let grandTotalCount = 0;

  const addRow = (key, label, subLabel, { count = 0, qty = 0, sales = 0, received = 0 }) => {
    let entry = rowMap.get(key);
    if (!entry) {
      entry = { key, label, subLabel, count: 0, qty: 0, sales: 0, received: 0, sharePct: 0 };
      rowMap.set(key, entry);
    }
    entry.count += count;
    entry.qty += qty;
    entry.sales += sales;
    entry.received += received;
  };

  for (let i = 0; i < list.length; i += 1) {
    const inv = list[i];
    if (!inv) continue;

    const livePartner =
      (typeof getPartnerName === 'function' ? cleanStr(getPartnerName(inv)) : '') ||
      cleanStr(inv.partner) ||
      cleanStr(inv.partnerName) ||
      '미지정 거래처';
    const partnerObj = partnerByName.get(livePartner.toLowerCase()) || null;

    const staffName = resolveInvoiceStaffName(inv, partnerObj);
    const warehouseName = resolveInvoiceWarehouseName(inv, {
      staffList,
      warehouses,
      staffName
    });

    const invSales = getInvoiceSalesAmount(inv);
    const invQty = getInvoiceQty(inv);
    const invReceived = Number(inv.receivedAmount) || 0;

    grandTotalSales += invSales;
    grandTotalQty += invQty;
    grandTotalCount += 1;

    // 창고별 총액은 항상 계산 (staff_warehouse 탭의 창고별 배지 표시용)
    let whEntry = warehouseMap.get(warehouseName);
    if (!whEntry) {
      whEntry = { warehouse: warehouseName, count: 0, qty: 0, sales: 0, received: 0, sharePct: 0 };
      warehouseMap.set(warehouseName, whEntry);
    }
    whEntry.count += 1;
    whEntry.qty += invQty;
    whEntry.sales += invSales;
    whEntry.received += invReceived;

    if (safeMode === 'staff_warehouse') {
      const key = `${staffName}||${warehouseName}`;
      addRow(key, staffName, warehouseName, {
        count: 1,
        qty: invQty,
        sales: invSales,
        received: invReceived
      });
    } else if (safeMode === 'partner') {
      addRow(livePartner, livePartner, staffName, {
        count: 1,
        qty: invQty,
        sales: invSales,
        received: invReceived
      });
    } else if (safeMode === 'product') {
      if (Array.isArray(inv.items) && inv.items.length > 0) {
        const seenInInv = new Set();
        inv.items.forEach((item) => {
          const itemName = cleanStr(item?.productNameSnapshot || item?.name) || '미지정 품목';
          const catName = resolveItemCategoryName(item, productById, productByName);
          const itemQty = Number(item?.qty) || 0;
          const itemSales = Number(item?.total) || 0;
          const isFirst = !seenInInv.has(itemName);
          if (isFirst) seenInInv.add(itemName);
          addRow(itemName, itemName, catName, {
            count: isFirst ? 1 : 0,
            qty: itemQty,
            sales: itemSales,
            received: 0
          });
        });
      } else {
        const fallbackName = cleanStr(inv.memo) || '기타 매출';
        addRow(fallbackName, fallbackName, '미분류', {
          count: 1,
          qty: 0,
          sales: invSales,
          received: invReceived
        });
      }
    } else if (safeMode === 'category') {
      if (Array.isArray(inv.items) && inv.items.length > 0) {
        const seenInInv = new Set();
        inv.items.forEach((item) => {
          const catName = resolveItemCategoryName(item, productById, productByName);
          const itemQty = Number(item?.qty) || 0;
          const itemSales = Number(item?.total) || 0;
          const isFirst = !seenInInv.has(catName);
          if (isFirst) seenInInv.add(catName);
          addRow(catName, catName, '', {
            count: isFirst ? 1 : 0,
            qty: itemQty,
            sales: itemSales,
            received: 0
          });
        });
      } else {
        addRow('미분류', '미분류', '', {
          count: 1,
          qty: 0,
          sales: invSales,
          received: invReceived
        });
      }
    }
  }

  const rows = Array.from(rowMap.values())
    .map((r) => ({ ...r, sharePct: toSharePct(r.sales, grandTotalSales) }))
    .sort((a, b) => b.sales - a.sales || a.label.localeCompare(b.label, 'ko'));

  const warehouseTotals = Array.from(warehouseMap.values())
    .map((w) => ({ ...w, sharePct: toSharePct(w.sales, grandTotalSales) }))
    .sort((a, b) => b.sales - a.sales || a.warehouse.localeCompare(b.warehouse, 'ko'));

  return {
    mode: safeMode,
    grandTotalSales,
    grandTotalQty,
    grandTotalCount,
    warehouseTotals,
    rows
  };
}
