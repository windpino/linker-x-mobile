/**
 * Shared warehouse resolution & loading-transfer helpers for SalesOrder, OrderList, and SalesInvoice.
 * Ensures Main Warehouse defaults, order-header warehouse selection overrides, and zero-transfer
 * own-warehouse direct sales work identically across Desktop and Mobile.
 */

import { getProductWarehouseInitialStock } from './productStockUtils.js';

export function getMainWarehouseName(warehouses = []) {
  const list = Array.isArray(warehouses) ? warehouses : [];
  const mainObj = list.find(w => w && typeof w === 'object' && w.isMain);
  if (mainObj?.name) return mainObj.name;

  const byKorMain = list.find(w => w?.name && String(w.name).includes('메인'));
  if (byKorMain?.name) return byKorMain.name;

  const byEngMain = list.find(w => w?.name && String(w.name).toLowerCase().includes('main'));
  if (byEngMain?.name) return byEngMain.name;

  const firstNonVehicle = list.find(w => {
    const name = typeof w === 'string' ? w : w?.name;
    const isVeh = typeof w === 'object' ? Boolean(w?.isVehicle) : false;
    return name && !isVeh && !String(name).startsWith('[차량]');
  });
  if (firstNonVehicle) return typeof firstNonVehicle === 'string' ? firstNonVehicle : firstNonVehicle.name;

  const firstAny = list[0];
  if (firstAny) return typeof firstAny === 'string' ? firstAny : (firstAny.name || '본사창고');
  return '본사창고';
}

export function isMainWarehouseName(whName, warehouses = []) {
  if (!whName) return false;
  const trimmed = String(whName).trim();
  if (!trimmed || trimmed === '-' || trimmed === '전체 창고') return false;

  const list = Array.isArray(warehouses) ? warehouses : [];
  const found = list.find(w => (typeof w === 'string' ? w : w?.name) === trimmed);
  if (found && typeof found === 'object' && found.isMain) return true;

  const mainWH = getMainWarehouseName(list);
  if (trimmed === mainWH) return true;

  if (trimmed === '본사창고' || trimmed === '메인창고' || trimmed === '기본창고') {
    if (!list.some(w => w && typeof w === 'object' && w.isMain && w.name !== trimmed)) {
      return true;
    }
  }
  return false;
}

export function normalizeWarehouseName(whName, warehouses = []) {
  const trimmed = String(whName || '').trim();
  if (!trimmed || trimmed === '-' || trimmed === '전체 창고' || trimmed === '차량') {
    return '';
  }
  if (isMainWarehouseName(trimmed, warehouses)) {
    return getMainWarehouseName(warehouses);
  }
  return trimmed;
}

function isValidRawWarehouse(raw) {
  const s = String(raw || '').trim();
  return Boolean(s && s !== '-' && s !== '전체 창고' && s !== '차량');
}

export function resolveUserOwnWarehouse({ currentUser = null, staffList = [], warehouses = [], vehicles = [] } = {}) {
  const list = Array.isArray(warehouses) ? warehouses : [];
  const staffs = Array.isArray(staffList) ? staffList : [];
  const vehs = Array.isArray(vehicles) ? vehicles : [];

  if (isValidRawWarehouse(currentUser?.warehouse)) {
    return normalizeWarehouseName(currentUser.warehouse, list);
  }

  const userName = String(currentUser?.name || '').trim();
  const userId = currentUser?.userId;
  const uid = currentUser?.id;

  const matchedStaff = staffs.find(s =>
    (userId && s.userId === userId) ||
    (uid !== undefined && uid !== null && String(s.id) === String(uid)) ||
    (userName && String(s.name || '').trim() === userName)
  );
  if (isValidRawWarehouse(matchedStaff?.warehouse)) {
    return normalizeWarehouseName(matchedStaff.warehouse, list);
  }

  if (userName && vehs.length > 0) {
    const v = vehs.find(veh =>
      String(veh.driver || '').trim() === userName ||
      String(veh.manager || '').trim() === userName
    );
    if (v) {
      const driverOrMgr = String(v.driver || v.manager || v.name || '').trim();
      const expectedName = `[차량] ${driverOrMgr}`;
      const foundWh = list.find(w =>
        w?.name === expectedName ||
        (w?.isVehicle && v.id !== undefined && Number(w.vehicleId) === Number(v.id))
      );
      return foundWh?.name || expectedName;
    }
  }

  if (userName && list.length > 0) {
    const matchedWh = list.find(w => {
      const name = String(w?.name || '');
      const isVeh = Boolean(w?.isVehicle) || name.startsWith('[차량]');
      return isVeh && (
        String(w?.manager || '').trim() === userName ||
        name === `[차량] ${userName}` ||
        name.includes(userName)
      );
    });
    if (matchedWh?.name) return matchedWh.name;

    const mainWH = getMainWarehouseName(list);
    const nonMainMatchedWh = list.find(w => {
      const name = String(w?.name || '').trim();
      if (!name || name === mainWH) return false;
      return (
        name === userName ||
        String(w?.manager || '').trim() === userName ||
        name.includes(userName)
      );
    });
    if (nonMainMatchedWh?.name) return nonMainMatchedWh.name;

    const anyMatchedWh = list.find(w => {
      const name = String(w?.name || '').trim();
      if (!name) return false;
      return (
        name === userName ||
        String(w?.manager || '').trim() === userName ||
        name.includes(userName)
      );
    });
    if (anyMatchedWh?.name) return anyMatchedWh.name;
  }

  return getMainWarehouseName(list);
}

/**
 * Unified default outbound/source warehouse resolver (출고창고/출발창고 = 메인창고).
 */
export function resolveDefaultOutboundWarehouse({ warehouses = [] } = {}) {
  return getMainWarehouseName(warehouses);
}

/**
 * Unified default inbound/target warehouse resolver (입고창고/도착창고 = 로그인 사용자 담당 창고/차량).
 */
export function resolveDefaultInboundWarehouse({ currentUser = null, staffList = [], warehouses = [], vehicles = [] } = {}) {
  return resolveUserOwnWarehouse({ currentUser, staffList, warehouses, vehicles });
}

export function resolveOrderTargetWarehouse({ order = null, item = null, currentUser = null, staffList = [], warehouses = [], vehicles = [] } = {}) {
  const list = Array.isArray(warehouses) ? warehouses : [];
  const staffs = Array.isArray(staffList) ? staffList : [];

  if (isValidRawWarehouse(item?.inWarehouse)) {
    return normalizeWarehouseName(item.inWarehouse, list);
  }
  if (isValidRawWarehouse(order?.inWarehouse)) {
    return normalizeWarehouseName(order.inWarehouse, list);
  }
  const orderMgr = String(order?.manager || '').trim();
  if (orderMgr && orderMgr !== '알 수 없음' && orderMgr !== '선택안함') {
    const mgrStaff = staffs.find(s => String(s.name || '').trim() === orderMgr);
    if (isValidRawWarehouse(mgrStaff?.warehouse)) {
      return normalizeWarehouseName(mgrStaff.warehouse, list);
    }
  }
  return resolveUserOwnWarehouse({ currentUser, staffList: staffs, warehouses: list, vehicles });
}

/**
 * Resolves the destination (receiving) warehouse when loading an order item in OrderList.
 * Priority:
 *  1) Explicit manual item-level override (`item.inWarehouseManual`)
 *  2) Logged-in user's own non-main warehouse/vehicle (even if order was created by admin/MALL)
 *  3) Existing non-main item/order/manager warehouse (for admin loading another staff's order)
 *  4) Fallback to logged-in user's warehouse (main warehouse)
 */
export function resolveOrderLoadTargetWarehouse({ order = null, item = null, currentUser = null, staffList = [], warehouses = [], vehicles = [] } = {}) {
  const list = Array.isArray(warehouses) ? warehouses : [];
  const staffs = Array.isArray(staffList) ? staffList : [];
  const vehs = Array.isArray(vehicles) ? vehicles : [];

  if (isValidRawWarehouse(item?.inWarehouseManual)) {
    return normalizeWarehouseName(item.inWarehouseManual, list);
  }

  const userOwnWh = resolveUserOwnWarehouse({ currentUser, staffList: staffs, warehouses: list, vehicles: vehs });
  if (isValidRawWarehouse(userOwnWh) && !isMainWarehouseName(userOwnWh, list)) {
    return userOwnWh;
  }

  if (isValidRawWarehouse(item?.inWarehouse) && !isMainWarehouseName(item.inWarehouse, list)) {
    return normalizeWarehouseName(item.inWarehouse, list);
  }
  if (isValidRawWarehouse(order?.inWarehouse) && !isMainWarehouseName(order.inWarehouse, list)) {
    return normalizeWarehouseName(order.inWarehouse, list);
  }

  const orderMgr = String(order?.manager || '').trim();
  if (orderMgr && orderMgr !== '알 수 없음' && orderMgr !== '선택안함') {
    const mgrWh = resolveUserOwnWarehouse({ currentUser: { name: orderMgr }, staffList: staffs, warehouses: list, vehicles: vehs });
    if (isValidRawWarehouse(mgrWh) && !isMainWarehouseName(mgrWh, list)) {
      return mgrWh;
    }
  }

  return userOwnWh;
}

/**
 * Returns true if the given sales invoice originated from OrderList delivery (`납품` button).
 */
export function isOrderDeliveryInvoice(inv) {
  if (!inv || typeof inv !== 'object') return false;
  if (inv.issueSource === 'order_delivery') return true;
  if (inv.isFromOrder === true) return true;
  if (inv.salesOrderId !== undefined && inv.salesOrderId !== null && String(inv.salesOrderId).trim() !== '') return true;
  if (inv.orderId !== undefined && inv.orderId !== null && String(inv.orderId).trim() !== '') return true;
  return false;
}

/**
 * Selects the current user's existing direct (non-order-delivery) sales invoice for (partner, date),
 * ensuring direct SalesInvoice entry never merges into or overwrites an OrderList delivery invoice.
 */
export function selectOwnDirectInvoiceForPartner({
  savedInvoices = [],
  partner = '',
  clientId = '',
  date = '',
  currentUser = null
} = {}) {
  const cleanPartner = String(partner || '').trim();
  const cleanClientId = String(clientId || '').trim();
  const cleanDate = String(date || '').trim();
  if ((!cleanPartner && !cleanClientId) || !cleanDate) {
    return {
      allStack: [],
      ownStack: [],
      ownDirectStack: [],
      existingDirectInvoice: null,
      hasOrderDeliveryInvoices: false
    };
  }

  const allStack = (Array.isArray(savedInvoices) ? savedInvoices : []).filter((inv) => {
    if (!inv || typeof inv !== 'object') return false;
    if (inv.isDeleted === true || inv.status === 'deleted') return false;
    if (isPureDepositSalesInvoice(inv)) return false;
    if (String(inv.date || '').trim() !== cleanDate) return false;
    if (cleanClientId && inv.clientId && String(inv.clientId) === cleanClientId) return true;
    return cleanPartner && String(inv.partner || '').trim() === cleanPartner;
  });

  const ownStack = allStack.filter((inv) => isInvoiceOwnedByUser(inv, currentUser));
  const ownDirectStack = ownStack.filter((inv) => !isOrderDeliveryInvoice(inv));

  return {
    allStack,
    ownStack,
    ownDirectStack,
    existingDirectInvoice: ownDirectStack.length > 0 ? ownDirectStack[ownDirectStack.length - 1] : null,
    hasOrderDeliveryInvoices: allStack.some(isOrderDeliveryInvoice)
  };
}

export function resolveOrderOutWarehouse({ order = null, warehouses = [] } = {}) {
  const list = Array.isArray(warehouses) ? warehouses : [];
  const raw = String(order?.outWarehouse || '').trim();
  if (raw && raw !== '-' && raw !== '전체 창고') {
    return normalizeWarehouseName(raw, list) || getMainWarehouseName(list);
  }
  return getMainWarehouseName(list);
}

export function resolveOrderItemOutWarehouse({ order = null, item = null, warehouses = [] } = {}) {
  const list = Array.isArray(warehouses) ? warehouses : [];
  const itemRaw = String(item?.outWarehouse || '').trim();
  if (itemRaw && itemRaw !== '-' && itemRaw !== '전체 창고') {
    return normalizeWarehouseName(itemRaw, list) || resolveOrderOutWarehouse({ order, warehouses: list });
  }
  return resolveOrderOutWarehouse({ order, warehouses: list });
}

export function shouldTransferStockOnLoad(outWh, inWh, warehouses = []) {
  const normOut = normalizeWarehouseName(outWh, warehouses);
  const normIn = normalizeWarehouseName(inWh, warehouses);
  return Boolean(normOut && normIn && normOut !== normIn);
}

export function isOwnWarehouseSelected({ outWarehouse, ownWarehouse, warehouses = [] } = {}) {
  if (!outWarehouse || !ownWarehouse) return false;
  const normOut = normalizeWarehouseName(outWarehouse, warehouses);
  const normOwn = normalizeWarehouseName(ownWarehouse, warehouses);
  return Boolean(normOut && normOwn && normOut === normOwn);
}

export function applyOrderWarehouseChange(order, newWarehouse, parsedFallbackItems = [], warehouses = []) {
  const normalizedNewWh = normalizeWarehouseName(newWarehouse, warehouses) || String(newWarehouse || '').trim() || getMainWarehouseName(warehouses);
  const baseItems = (order?.items && Array.isArray(order.items) && order.items.length > 0)
    ? order.items
    : (Array.isArray(parsedFallbackItems) ? parsedFallbackItems : []);

  const updatedItems = baseItems.map(item => {
    if (!item || typeof item !== 'object') return item;
    if (item.loaded) {
      return item;
    }
    return {
      ...item,
      outWarehouse: normalizedNewWh
    };
  });

  return {
    outWarehouse: normalizedNewWh,
    items: updatedItems
  };
}

export function applyOrderInWarehouseChange(order, newInWarehouse, parsedFallbackItems = [], warehouses = []) {
  const normalizedNewWh = normalizeWarehouseName(newInWarehouse, warehouses) || String(newInWarehouse || '').trim() || getMainWarehouseName(warehouses);
  const baseItems = (order?.items && Array.isArray(order.items) && order.items.length > 0)
    ? order.items
    : (Array.isArray(parsedFallbackItems) ? parsedFallbackItems : []);

  const updatedItems = baseItems.map(item => {
    if (!item || typeof item !== 'object') return item;
    if (item.loaded) {
      return item;
    }
    return {
      ...item,
      inWarehouse: normalizedNewWh
    };
  });

  return {
    inWarehouse: normalizedNewWh,
    items: updatedItems
  };
}

export function getWarehouseSelectOptions({ warehouses = [], ownWarehouse = '', currentValue = '' } = {}) {
  const list = Array.isArray(warehouses) ? warehouses : [];
  const mainWH = getMainWarehouseName(list);
  const normOwn = normalizeWarehouseName(ownWarehouse, list);
  const normCurrent = normalizeWarehouseName(currentValue, list);

  const seen = new Set();
  const options = [];

  const pushOption = (rawName, explicitMeta = {}) => {
    const name = normalizeWarehouseName(rawName, list) || String(rawName || '').trim();
    if (!name || seen.has(name)) return;
    seen.add(name);
    const isMain = name === mainWH || Boolean(explicitMeta.isMain);
    const isOwn = Boolean(normOwn && name === normOwn);

    let suffix = '';
    if (isMain && isOwn) suffix = ' (메인·본인창고)';
    else if (isMain) suffix = ' (메인)';
    else if (isOwn) suffix = ' (본인창고)';

    options.push({
      value: name,
      label: `${name}${suffix}`,
      isMain,
      isOwn
    });
  };

  pushOption(mainWH, { isMain: true });
  if (normOwn && normOwn !== mainWH) {
    pushOption(normOwn, { isOwn: true });
  }

  const nonVehicles = [];
  const vehicleWhs = [];
  for (const w of list) {
    const name = typeof w === 'string' ? w : w?.name;
    if (!name) continue;
    const isVeh = (typeof w === 'object' && w?.isVehicle) || String(name).startsWith('[차량]');
    if (isVeh) vehicleWhs.push(name);
    else nonVehicles.push(name);
  }

  for (const name of nonVehicles) pushOption(name);
  for (const name of vehicleWhs) pushOption(name);
  if (normCurrent) pushOption(normCurrent);

  return options;
}

export function resolveActiveSummaryWarehouse({
  selectedStaff = '',
  currentUser = null,
  staffList = [],
  warehouses = [],
  vehicles = []
} = {}) {
  const trimmedStaff = String(selectedStaff || '').trim();
  const staffs = Array.isArray(staffList) ? staffList : [];
  if (trimmedStaff && trimmedStaff !== 'all') {
    const matchedStaff = staffs.find(s => String(s?.name || '').trim() === trimmedStaff);
    return resolveUserOwnWarehouse({
      currentUser: matchedStaff || { name: trimmedStaff },
      staffList: staffs,
      warehouses,
      vehicles
    });
  }
  return resolveUserOwnWarehouse({ currentUser, staffList: staffs, warehouses, vehicles });
}

export function getProductWarehouseCurrentStock({
  productName,
  warehouseName,
  products = [],
  inventory = {},
  warehouses = []
} = {}) {
  const targetName = String(productName || '').trim();
  const rawWh = String(warehouseName || '').trim();
  if (!targetName) return 0;

  const list = Array.isArray(products) ? products : [];
  const whs = Array.isArray(warehouses) ? warehouses : [];
  const inv = (inventory && typeof inventory === 'object') ? inventory : {};
  const prod = list.find(p => p && (p.name === targetName || p.abbreviation === targetName));
  const canonicalName = prod?.name || targetName;
  const targetWh = rawWh || getMainWarehouseName(whs);

  const initial = prod ? getProductWarehouseInitialStock(prod, targetWh, whs) : 0;

  let moveVal = 0;
  const whInv = inv[targetWh];
  if (whInv && (whInv[canonicalName] !== undefined || whInv[targetName] !== undefined)) {
    moveVal = Number(whInv[canonicalName] ?? whInv[targetName] ?? 0) || 0;
  } else if (isMainWarehouseName(targetWh, whs)) {
    const legacyWh = inv['본사창고'];
    if (legacyWh && (legacyWh[canonicalName] !== undefined || legacyWh[targetName] !== undefined)) {
      moveVal = Number(legacyWh[canonicalName] ?? legacyWh[targetName] ?? 0) || 0;
    }
  }

  return initial + moveVal;
}

export function computeOrderSummaryDiff(currentStock = 0, orderQty = 0) {
  const stock = Number(currentStock) || 0;
  const order = Number(orderQty) || 0;
  const diff = stock - order;
  return {
    currentStock: stock,
    orderQty: order,
    diff,
    status: diff < 0 ? 'shortage' : (diff > 0 ? 'surplus' : 'zero')
  };
}


export function formatOrderItemsText(items = [], { preferRaw = true } = {}) {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items
    .filter(Boolean)
    .map(item => {
      const name = String(item?.name || '').trim();
      const qty = Number(item?.qty) || 0;
      if (preferRaw && item?.raw) return String(item.raw).trim();
      return name ? `${name}${qty}` : '';
    })
    .filter(Boolean)
    .join(' ');
}

function calcOrderItemsTotal(items = []) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  return items.reduce((sum, item) => {
    if (!item) return sum;
    if (item.total !== undefined && item.total !== null && !Number.isNaN(Number(item.total))) {
      return sum + Number(item.total);
    }
    const qty = Number(item.qty) || 0;
    const price = Number(item.price) || 0;
    return sum + (qty * price);
  }, 0);
}

export function applySalesInvoiceDeliveryToOrders({
  salesOrders = [],
  invoiceData = null,
  savedInvoiceId = null,
  nowIso = new Date().toISOString()
} = {}) {
  const list = Array.isArray(salesOrders) ? salesOrders : [];
  const defaultResult = {
    changed: false,
    isPartialSplit: false,
    nextOrders: list,
    resolvedSalesOrderId: invoiceData?.salesOrderId ?? invoiceData?.orderId ?? null,
    completedOrderId: null,
    remainingOrderId: null
  };

  if (!invoiceData || !Array.isArray(salesOrders)) return defaultResult;

  const isOrderDelivery = Boolean(
    invoiceData.isFromOrder ||
    Array.isArray(invoiceData.checkedOrderItemIndices) ||
    Array.isArray(invoiceData.remainingOrderItems)
  );
  if (!isOrderDelivery) return defaultResult;

  const isDepositOrEmpty = Boolean(
    invoiceData.isDepositOnly ||
    invoiceData.type === 'deposit' ||
    !Array.isArray(invoiceData.items) ||
    invoiceData.items.length === 0
  );
  if (isDepositOrEmpty) return defaultResult;

  const sourceOrderId = invoiceData.salesOrderId ?? invoiceData.orderId;
  if (sourceOrderId === undefined || sourceOrderId === null || sourceOrderId === '') {
    return defaultResult;
  }

  const sourceIdx = list.findIndex(o => o && String(o.id) === String(sourceOrderId));
  if (sourceIdx < 0) return defaultResult;

  const sourceOrder = list[sourceIdx];
  const sourceItems = Array.isArray(sourceOrder.items) ? sourceOrder.items : [];

  let remainingItems = [];
  let deliveredSourceItems = [];

  if (
    sourceItems.length > 0 &&
    Array.isArray(invoiceData.checkedOrderItemIndices) &&
    invoiceData.checkedOrderItemIndices.length > 0
  ) {
    const checkedIdxSet = new Set(
      invoiceData.checkedOrderItemIndices
        .map(v => Number(v))
        .filter(n => Number.isInteger(n) && n >= 0 && n < sourceItems.length)
    );
    if (checkedIdxSet.size > 0) {
      remainingItems = sourceItems.filter((_, idx) => !checkedIdxSet.has(idx));
      deliveredSourceItems = sourceItems.filter((_, idx) => checkedIdxSet.has(idx));
    } else if (Array.isArray(invoiceData.remainingOrderItems)) {
      remainingItems = invoiceData.remainingOrderItems.filter(Boolean);
      deliveredSourceItems = [];
    } else {
      remainingItems = [];
      deliveredSourceItems = sourceItems;
    }
  } else if (Array.isArray(invoiceData.remainingOrderItems)) {
    remainingItems = invoiceData.remainingOrderItems.filter(Boolean);
    deliveredSourceItems = [];
  } else {
    remainingItems = [];
    deliveredSourceItems = sourceItems;
  }

  const deliveredItems = invoiceData.items
    .filter(Boolean)
    .map((item, idx) => {
      const matchedSource =
        deliveredSourceItems[idx] && deliveredSourceItems[idx].name === item.name
          ? deliveredSourceItems[idx]
          : deliveredSourceItems.find(si => si && si.name === item.name) || null;
      const qty = Number(item.qty) || 0;
      const price = Number(item.price !== undefined ? item.price : (matchedSource?.price ?? 0)) || 0;
      const total = Number(item.total !== undefined ? item.total : (qty * price)) || 0;
      return {
        ...item,
        ...(matchedSource?.category !== undefined ? { category: matchedSource.category } : {}),
        ...(matchedSource?.categoryLarge !== undefined ? { categoryLarge: matchedSource.categoryLarge } : {}),
        ...(matchedSource?.categoryMedium !== undefined ? { categoryMedium: matchedSource.categoryMedium } : {}),
        ...(matchedSource?.categorySmall !== undefined ? { categorySmall: matchedSource.categorySmall } : {}),
        outWarehouse: item.outWarehouse ?? matchedSource?.outWarehouse ?? sourceOrder.outWarehouse,
        inWarehouse: item.inWarehouse ?? matchedSource?.inWarehouse ?? invoiceData.warehouse ?? sourceOrder.inWarehouse,
        qty,
        price,
        total,
        loaded: true
      };
    });

  // Full delivery: mark original order completed in place
  if (remainingItems.length === 0) {
    const completedItems = deliveredItems.length > 0
      ? deliveredItems
      : sourceItems.map(it => ({ ...it, loaded: true }));
    const completedQty = getSalesOrderItemQty({ items: completedItems });
    const completedTotal = calcOrderItemsTotal(completedItems);
    const updatedOrder = {
      ...sourceOrder,
      items: completedItems,
      itemsText: formatOrderItemsText(completedItems, { preferRaw: false }),
      totalQty: completedQty,
      totalAmount: completedTotal,
      totalPrice: completedTotal,
      status: '완료',
      isCompleted: true,
      deliveryReverted: false,
      salesInvoiceId: savedInvoiceId ?? sourceOrder.salesInvoiceId ?? null,
      completedAt: nowIso,
      updatedAt: nowIso
    };
    const nextOrders = list.map((o, idx) => (idx === sourceIdx ? updatedOrder : o));
    return {
      changed: true,
      isPartialSplit: false,
      nextOrders,
      resolvedSalesOrderId: sourceOrder.id,
      completedOrderId: sourceOrder.id,
      remainingOrderId: null
    };
  }

  // Partial delivery: keep unchecked items on sourceOrder ('대기') and move checked items to a new completed split order ('완료')
  const existingIds = new Set(list.map(o => String(o?.id)));
  let completedOrderId = (Number(savedInvoiceId) || Date.now()) + 1;
  while (existingIds.has(String(completedOrderId))) {
    completedOrderId += 1;
  }

  const pendingItems = remainingItems.map(item => ({
    ...item,
    loaded: false
  }));
  const pendingQty = getSalesOrderItemQty({ items: pendingItems });
  const pendingTotal = calcOrderItemsTotal(pendingItems);
  const deliveredQty = getSalesOrderItemQty({ items: deliveredItems });
  const deliveredTotal = calcOrderItemsTotal(deliveredItems);

  const updatedPendingOrder = {
    ...sourceOrder,
    items: pendingItems,
    itemsText: formatOrderItemsText(pendingItems, { preferRaw: true }),
    totalQty: pendingQty,
    totalAmount: pendingTotal,
    totalPrice: pendingTotal,
    status: '대기',
    isCompleted: false,
    deliveryReverted: false,
    salesInvoiceId: null,
    round: (Number(sourceOrder.round) || 1) + 1,
    updatedAt: nowIso
  };

  const completedSplitOrder = {
    ...sourceOrder,
    id: completedOrderId,
    parentOrderId: sourceOrder.id,
    isPartialDeliverySplit: true,
    round: Number(sourceOrder.round) || 1,
    date: sourceOrder.date || invoiceData.date,
    invoicedDate: invoiceData.date || sourceOrder.date,
    items: deliveredItems,
    itemsText: formatOrderItemsText(deliveredItems, { preferRaw: false }),
    totalQty: deliveredQty,
    totalAmount: deliveredTotal,
    totalPrice: deliveredTotal,
    status: '완료',
    isCompleted: true,
    deliveryReverted: false,
    salesInvoiceId: savedInvoiceId ?? null,
    completedAt: nowIso,
    createdAt: sourceOrder.createdAt || nowIso,
    updatedAt: nowIso
  };

  const nextOrders = [
    ...list.map((o, idx) => (idx === sourceIdx ? updatedPendingOrder : o)),
    completedSplitOrder
  ];

  return {
    changed: true,
    isPartialSplit: true,
    nextOrders,
    resolvedSalesOrderId: completedOrderId,
    completedOrderId,
    remainingOrderId: sourceOrder.id
  };
}


export function resolveOrderItemCategoryByLevel({
  item,
  products = [],
  categories = [],
  level = 'large'
} = {}) {
  if (!item) return '기타';
  if (item.isUnrecognized || item.category === '미등록상품') return '미등록상품';

  const productList = Array.isArray(products) ? products : [];
  const categoryList = Array.isArray(categories) ? categories : [];

  const prod = productList.find(p =>
    p && (
      (item.productId !== undefined && item.productId !== null && String(p.id) === String(item.productId)) ||
      p.name === item.name ||
      p.abbreviation === item.name
    )
  );

  let large = (prod?.categoryLarge || item.categoryLarge || '').trim();
  let medium = (prod?.categoryMedium || item.categoryMedium || '').trim();
  let small = (prod?.categorySmall || item.categorySmall || '').trim();
  const defaultCat = (prod?.category || item.category || '').trim();

  if (categoryList.length > 0 && defaultCat && (!large || !medium || !small)) {
    const found = categoryList.find(c => c && c.name === defaultCat);
    if (found) {
      if (String(found.level) === '1') {
        if (!large) large = found.name;
      } else if (String(found.level) === '2') {
        if (!medium) medium = found.name;
        const parent = categoryList.find(c => c && String(c.id) === String(found.parentId));
        if (parent && !large) large = parent.name;
      } else if (String(found.level) === '3') {
        if (!small) small = found.name;
        const parent = categoryList.find(c => c && String(c.id) === String(found.parentId));
        if (parent) {
          if (!medium) medium = parent.name;
          const grandParent = categoryList.find(c => c && String(c.id) === String(parent.parentId));
          if (grandParent && !large) large = grandParent.name;
        }
      }
    }
  }

  if (level === 'large') return large || defaultCat || '기타';
  if (level === 'medium') return medium || large || defaultCat || '기타';
  return small || medium || large || defaultCat || '기타';
}

export function filterDisplayedOrdersByCategory({
  orders = [],
  selectedCategory = 'all',
  getOrderItems,
  getItemCategory
} = {}) {
  const list = Array.isArray(orders) ? orders : [];
  if (!selectedCategory || selectedCategory === 'all') return list;
  const resolveItems = typeof getOrderItems === 'function'
    ? getOrderItems
    : (order) => (Array.isArray(order?.items) ? order.items : []);
  const resolveCat = typeof getItemCategory === 'function'
    ? getItemCategory
    : (item) => item?.category || '기타';

  return list.filter(order => {
    const items = resolveItems(order) || [];
    return items.some(it => resolveCat(it) === selectedCategory);
  });
}

export function computeVisibleCategoryTotals({
  displayedOrders = [],
  getOrderItems,
  getItemCategory,
  isItemLoaded
} = {}) {
  const list = Array.isArray(displayedOrders) ? displayedOrders : [];
  const resolveItems = typeof getOrderItems === 'function'
    ? getOrderItems
    : (order) => (Array.isArray(order?.items) ? order.items : []);
  const resolveCat = typeof getItemCategory === 'function'
    ? getItemCategory
    : (item) => item?.category || '기타';
  const resolveLoaded = typeof isItemLoaded === 'function'
    ? isItemLoaded
    : (_order, item) => Boolean(item?.loaded);

  const totals = {};
  list.forEach(order => {
    const items = resolveItems(order) || [];
    items.forEach((item, itemIdx) => {
      if (!item) return;
      const category = resolveCat(item) || '기타';
      const itemName = item.name || item.raw || '품목';
      const qty = Number(item.qty) || 0;
      if (!totals[category]) totals[category] = {};
      if (!totals[category][itemName]) {
        totals[category][itemName] = { qty: 0, totalQty: 0, loadedQty: 0, isAllLoaded: false };
      }
      totals[category][itemName].qty += qty;
      totals[category][itemName].totalQty += qty;
      if (resolveLoaded(order, item, itemIdx)) {
        totals[category][itemName].loadedQty += qty;
      }
    });
  });

  Object.keys(totals).forEach(cat => {
    Object.keys(totals[cat]).forEach(name => {
      const info = totals[cat][name];
      info.isAllLoaded = info.qty > 0 && info.loadedQty >= info.qty;
    });
  });

  return totals;
}

/**
 * Returns true if the given sales order has been delivered / invoiced and
 * must be locked read-only (never matched by partner+date alone so additional
 * orders for the same partner on the same day remain editable '대기' orders).
 */
export function isSalesOrderInvoicedOrCompleted(order, salesInvoices = []) {
  if (!order || typeof order !== 'object') return false;
  if (
    order.status === '완료' ||
    order.status === '배송완료' ||
    order.status === 'completed' ||
    order.isCompleted === true
  ) {
    return true;
  }
  if (
    order.salesInvoiceId !== undefined &&
    order.salesInvoiceId !== null &&
    String(order.salesInvoiceId).trim() !== ''
  ) {
    return true;
  }
  if (order.id !== undefined && order.id !== null && Array.isArray(salesInvoices)) {
    const oid = String(order.id);
    const hasLinkedInvoice = salesInvoices.some((inv) => {
      if (!inv || typeof inv !== 'object') return false;
      const hasItems = Array.isArray(inv.items) && inv.items.length > 0;
      const isDeposit = !hasItems && Boolean(inv.isDepositOnly || inv.type === 'deposit');
      if (isDeposit) return false;
      return (
        (inv.salesOrderId !== undefined && inv.salesOrderId !== null && String(inv.salesOrderId) === oid) ||
        (inv.orderId !== undefined && inv.orderId !== null && String(inv.orderId) === oid)
      );
    });
    if (hasLinkedInvoice) return true;
  }
  return false;
}

/**
 * Allocates a unique numeric ID that does not collide with any existing item in list.
 */
export function allocateUniqueNumericId(existingList = [], seed = Date.now()) {
  const used = new Set(
    (Array.isArray(existingList) ? existingList : [])
      .map((entry) => (entry && entry.id !== undefined && entry.id !== null ? String(entry.id) : null))
      .filter(Boolean)
  );
  let candidate = Number(seed) || Date.now();
  while (used.has(String(candidate))) {
    candidate += 1;
  }
  return candidate;
}

export function isPureDepositSalesInvoice(inv) {
  if (!inv || typeof inv !== 'object') return false;
  const hasItems = Array.isArray(inv.items) && inv.items.length > 0;
  if (hasItems) return false;
  return Boolean(
    inv.isDepositOnly ||
    inv.type === 'deposit' ||
    inv.memo === '입금전표' ||
    Number(inv.receivedAmount) > 0
  );
}

/**
 * Builds the ordered same-day invoice slots for (partner, date) including any
 * active unsaved new-invoice draft (`pendingDraft` or non-empty/from-order `currentInvoice`),
 * and formats the label as `${totalCount} / ${currentNumber}` (전체 건수 / 현재 순번).
 *
 * Examples:
 * - 0 saved, blank current, no pendingDraft -> totalCount: 0, currentNumber: 0, label: '0 / 0'
 * - 1 saved (viewing 1st) -> totalCount: 1, currentNumber: 1, label: '1 / 1'
 * - Click 새전표 on 1/1 -> pendingDraft added (viewing 2nd) -> totalCount: 2, currentNumber: 2, label: '2 / 2'
 * - Click ◀ to 1st while pendingDraft exists -> viewing 1st of 2 -> totalCount: 2, currentNumber: 1, label: '2 / 1'
 * - Click ▶ back to 2nd -> viewing 2nd of 2 -> totalCount: 2, currentNumber: 2, label: '2 / 2'
 */
export function computePartnerDayInvoiceNavigation({
  savedInvoices = [],
  partner = '',
  date = '',
  currentInvoice = null,
  pendingDraft = null
} = {}) {
  const cleanPartner = String(partner || '').trim();
  const cleanDate = String(date || '').trim();
  if (!cleanPartner || !cleanDate) {
    return {
      slots: [],
      slotIndex: -1,
      totalCount: 0,
      currentNumber: 0,
      label: '0 / 0',
      canGoPrev: false,
      canGoNext: false
    };
  }

  const baseSaved = (Array.isArray(savedInvoices) ? savedInvoices : []).filter((inv) => {
    if (!inv || typeof inv !== 'object') return false;
    if (isPureDepositSalesInvoice(inv)) return false;
    return String(inv.partner || '').trim() === cleanPartner && String(inv.date || '').trim() === cleanDate;
  });

  const slots = [...baseSaved];
  const hasId = (id) => id !== undefined && id !== null && slots.some((s) => String(s.id) === String(id));

  const draftMatchesScope =
    pendingDraft &&
    typeof pendingDraft === 'object' &&
    String(pendingDraft.partner || '').trim() === cleanPartner &&
    String(pendingDraft.date || '').trim() === cleanDate &&
    !hasId(pendingDraft.id);

  if (draftMatchesScope) {
    const liveDraft =
      currentInvoice && String(currentInvoice.id) === String(pendingDraft.id)
        ? currentInvoice
        : pendingDraft;
    slots.push(liveDraft);
  } else if (
    currentInvoice &&
    typeof currentInvoice === 'object' &&
    String(currentInvoice.partner || '').trim() === cleanPartner &&
    String(currentInvoice.date || '').trim() === cleanDate &&
    !isPureDepositSalesInvoice(currentInvoice) &&
    !hasId(currentInvoice.id) &&
    (
      (Array.isArray(currentInvoice.items) && currentInvoice.items.length > 0) ||
      Boolean(currentInvoice.isFromOrder)
    )
  ) {
    slots.push(currentInvoice);
  }

  if (slots.length === 0) {
    return {
      slots: [],
      slotIndex: -1,
      totalCount: 0,
      currentNumber: 0,
      label: '0 / 0',
      canGoPrev: false,
      canGoNext: false
    };
  }

  let slotIndex = currentInvoice && currentInvoice.id !== undefined && currentInvoice.id !== null
    ? slots.findIndex((s) => String(s.id) === String(currentInvoice.id))
    : -1;

  if (slotIndex === -1) {
    slotIndex = slots.length - 1;
  }

  const totalCount = slots.length;
  const currentNumber = slotIndex + 1;

  return {
    slots,
    slotIndex,
    totalCount,
    currentNumber,
    label: `${totalCount} / ${currentNumber}`,
    canGoPrev: slotIndex > 0,
    canGoNext: slotIndex >= 0 && slotIndex < totalCount - 1
  };
}

/**
 * Returns true if a salesOrder is active (not deleted or cancelled).
 */
export function isActiveSalesOrder(order) {
  if (!order || typeof order !== 'object') return false;
  if (order.isDeleted === true) return false;
  const status = String(order.status || '').trim().toLowerCase();
  if (status === 'deleted' || status === 'cancelled' || status === 'canceled' || status === '취소') {
    return false;
  }
  return true;
}

/**
 * Normalizes a salesOrder's date to local YYYY-MM-DD string.
 */
export function getNormalizedOrderDate(order) {
  if (!order || typeof order !== 'object') return '';
  const raw = order.date || order.orderDate || order.createdAt || '';
  if (!raw) return '';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
    }
    return '';
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}-${String(raw.getDate()).padStart(2, '0')}`;
  }
  return '';
}

/**
 * Extracts total item quantity from a salesOrder (items array or itemsText fallback).
 */
export function getSalesOrderItemQty(order) {
  if (!order || typeof order !== 'object') return 0;
  if (Array.isArray(order.items) && order.items.length > 0) {
    return order.items.reduce((sum, it) => sum + (Number(it?.qty ?? it?.quantity) || 0), 0);
  }
  if (typeof order.itemsText === 'string' && order.itemsText.trim()) {
    let sum = 0;
    order.itemsText.trim().split(/[\s\n]+/).forEach((tok) => {
      const m = tok.match(/^(.+?)(\d+)$/);
      if (m) sum += parseInt(m[2], 10) || 0;
    });
    return sum;
  }
  return Number(order.totalQty) || 0;
}

/**
 * Extracts total order amount from a salesOrder (prefers live items sum so split orders stay accurate).
 */
export function getSalesOrderTotalAmount(order, products = []) {
  if (!order || typeof order !== 'object') return 0;
  if (Array.isArray(order.items) && order.items.length > 0) {
    const itemsSum = order.items.reduce((sum, item) => {
      const t = Number(item?.total);
      if (!Number.isNaN(t) && t > 0) return sum + t;
      return sum + ((Number(item?.price) || 0) * (Number(item?.qty ?? item?.quantity) || 0));
    }, 0);
    if (itemsSum > 0) return itemsSum;
  }
  if (typeof order.totalPrice === 'number' && !Number.isNaN(order.totalPrice) && order.totalPrice > 0) {
    return order.totalPrice;
  }
  if (typeof order.totalAmount === 'number' && !Number.isNaN(order.totalAmount) && order.totalAmount > 0) {
    return order.totalAmount;
  }
  if (typeof order.itemsText === 'string' && order.itemsText.trim() && Array.isArray(products) && products.length > 0) {
    let sum = 0;
    order.itemsText.trim().split(/[\s\n]+/).forEach((token) => {
      const match = token.match(/^(.+?)(\d+)$/);
      if (match) {
        const nameOrAbbr = match[1];
        const qty = parseInt(match[2], 10) || 0;
        const product = products.find((p) => p && (p.name === nameOrAbbr || p.abbreviation === nameOrAbbr));
        if (product) {
          const price = Number(product.salesPriceSingle || product.salesPrice || product.price || product.purchasePrice || 0);
          sum += qty * price;
        }
      }
    });
    return sum;
  }
  return 0;
}

/**
 * Checks whether a salesOrder belongs to the given staff filter & user restriction.
 * Uses identical matching rules across Dashboard widgets, Calendar, and OrderList.
 */
export function matchesSalesOrderStaff(order, selectedStaff = 'all', options = {}) {
  if (!order || typeof order !== 'object') return false;
  const { currentUser = null, partners = [], isRestricted = false } = options || {};
  const orderManager = String(order.manager || '').trim();
  const orderCreator = String(order.creator || '').trim();
  const orderPartner = String(order.partner || '').trim();

  if (isRestricted && currentUser?.name) {
    const myName = String(currentUser.name).trim();
    const isMine = orderManager === myName || (!orderManager && orderCreator === myName);
    if (isMine) return true;
    if (orderPartner && Array.isArray(partners) && partners.length > 0) {
      const partnerOwned = partners.some(
        (p) => p && String(p.name || '').trim() === orderPartner && String(p.manager || '').trim() === myName
      );
      if (partnerOwned) return true;
    }
    return false;
  }

  const target = String(selectedStaff ?? '').trim();
  if (!target || target === 'all' || target === '전체') return true;
  return orderManager === target || (!orderManager && orderCreator === target);
}

/**
 * Single source of truth for daily salesOrder statistics across Dashboard widgets and OrderList.
 * Guarantees waitingCount + completedCount === totalCount.
 */
export function computeDailyOrderStats({
  salesOrders = [],
  salesInvoices = [],
  dateStr = '',
  selectedStaff = 'all',
  currentUser = null,
  partners = [],
  products = [],
  isRestricted = false
} = {}) {
  const targetDate = String(dateStr || '').trim().slice(0, 10);
  const myPartnerSet =
    isRestricted && currentUser?.name && Array.isArray(partners) && partners.length > 0
      ? new Set(
          partners
            .filter((p) => p && String(p.manager || '').trim() === String(currentUser.name).trim())
            .map((p) => String(p.name || '').trim())
        )
      : null;

  const filtered = (Array.isArray(salesOrders) ? salesOrders : []).filter((o) => {
    if (!isActiveSalesOrder(o)) return false;
    if (targetDate && getNormalizedOrderDate(o) !== targetDate) return false;
    if (isRestricted && currentUser?.name) {
      const myName = String(currentUser.name).trim();
      const oMgr = String(o.manager || '').trim();
      const oCreator = String(o.creator || '').trim();
      const oPartner = String(o.partner || '').trim();
      const isMine = oMgr === myName || (!oMgr && oCreator === myName);
      if (isMine) return true;
      return Boolean(myPartnerSet && oPartner && myPartnerSet.has(oPartner));
    }
    return matchesSalesOrderStaff(o, selectedStaff, { currentUser, partners, isRestricted: false });
  });

  const completedOrders = [];
  const waitingOrders = [];
  let totalQty = 0;
  let completedQty = 0;
  let waitingQty = 0;
  let totalAmount = 0;

  filtered.forEach((o) => {
    const qty = getSalesOrderItemQty(o);
    const amt = getSalesOrderTotalAmount(o, products);
    totalQty += qty;
    totalAmount += amt;
    if (isSalesOrderInvoicedOrCompleted(o, salesInvoices)) {
      completedOrders.push(o);
      completedQty += qty;
    } else {
      waitingOrders.push(o);
      waitingQty += qty;
    }
  });

  return {
    orders: filtered,
    completedOrders,
    waitingOrders,
    totalCount: filtered.length,
    completedCount: completedOrders.length,
    waitingCount: waitingOrders.length,
    totalQty,
    completedQty,
    waitingQty,
    totalAmount
  };
}

/**
 * Checks whether a sales invoice belongs to `currentUser`.
 * Prefers immutable login UID / userId when present on both, otherwise compares issuer name.
 */
export function isInvoiceOwnedByUser(invoice, currentUser) {
  if (!invoice || !currentUser) return true;
  if (invoice.creatorUid && currentUser.authUid) {
    return String(invoice.creatorUid) === String(currentUser.authUid);
  }
  if (invoice.creatorUserId && currentUser.userId) {
    return (
      String(invoice.creatorUserId).trim().toLowerCase() ===
      String(currentUser.userId).trim().toLowerCase()
    );
  }
  const issuerName = String(invoice.creator || invoice.manager || '').trim();
  const userName = String(currentUser.name || '').trim();
  if (!issuerName || !userName) return true;
  return issuerName === userName;
}

/**
 * Returns true ONLY when `invoice` is an already-saved invoice that belongs to a different staff member.
 * Unsaved drafts (new invoices) are never locked so staff can create their own slip (2/2, 3/3, ...).
 */
export function isOtherStaffInvoiceLocked({ invoice, currentUser, savedInvoices = [] } = {}) {
  if (!invoice || !currentUser) return false;
  const invId = invoice.id !== undefined && invoice.id !== null ? String(invoice.id) : '';
  const invDocId = String(invoice._docId || invoice.docId || '').trim();
  const isSaved = (Array.isArray(savedInvoices) ? savedInvoices : []).some((s) => {
    if (!s || typeof s !== 'object') return false;
    if (invId && s.id !== undefined && s.id !== null && String(s.id) === invId) return true;
    const sDocId = String(s._docId || s.docId || '').trim();
    if (invDocId && sDocId && sDocId === invDocId) return true;
    return false;
  });
  if (!isSaved) return false;
  return !isInvoiceOwnedByUser(invoice, currentUser);
}

/**
 * Resolves the issuing staff member's display metadata (creator, manager, warehouse)
 * so navigating across same-day invoices always reflects the actual issuer's warehouse and name.
 */
export function resolveInvoiceIssuerMeta(invoice, { staffList = [], warehouses = [], mainWH = '' } = {}) {
  const creatorLabel = String(invoice?.creator || invoice?.manager || '시스템').trim() || '시스템';
  const manager = String(invoice?.manager || invoice?.creator || '').trim();
  const fallbackMain = mainWH || getMainWarehouseName(warehouses);

  let warehouse = String(invoice?.warehouse || invoice?.outWarehouse || '').trim();
  if (warehouse && isMainWarehouseName(warehouse, warehouses)) {
    warehouse = fallbackMain;
  }
  if (!warehouse) {
    const staffs = Array.isArray(staffList) ? staffList : [];
    const matched = staffs.find(
      (s) =>
        s &&
        (
          (invoice?.creatorUserId && s.userId && String(s.userId).trim().toLowerCase() === String(invoice.creatorUserId).trim().toLowerCase()) ||
          (manager && String(s.name || '').trim() === manager) ||
          (creatorLabel && String(s.name || '').trim() === creatorLabel)
        )
    );
    const staffWH = String(matched?.warehouse || '').trim();
    if (staffWH && staffWH !== '-') {
      warehouse = isMainWarehouseName(staffWH, warehouses) ? fallbackMain : staffWH;
    } else {
      warehouse = fallbackMain;
    }
  }
  return { creatorLabel, manager, warehouse };
}

/**
 * Resolves which invoice should be displayed when browsing dates via ◀/▶ arrows
 * in SalesInvoice without ever mutating or auto-saving the currently open invoice.
 */
export function resolveInvoiceForDateNavigation({
  targetDate = '',
  partner = '',
  savedInvoices = [],
  currentUser = null,
  userWH = '',
  staffList = [],
  warehouses = [],
  mainWH = '',
  fallbackId = Date.now(),
  clientId = '',
  partnerId = ''
} = {}) {
  const cleanDate = String(targetDate || '').trim();
  const cleanPartner = String(partner || '').trim();
  const cleanClientId = String(clientId || '').trim();
  const fallbackMain = mainWH || getMainWarehouseName(warehouses);

  const buildBlank = () => ({
    id: fallbackId,
    date: cleanDate,
    partner: cleanPartner,
    clientId: cleanClientId,
    partnerId: partnerId || undefined,
    manager: currentUser?.name || (Array.isArray(staffList) && staffList[0]?.name) || '',
    warehouse: userWH || fallbackMain,
    items: [],
    receivedAmount: 0,
    payments: { cash: 0, account: 0, card: 0, bill: 0 },
    paymentList: [],
    discount: 0,
    salesOrderId: null,
    orderId: null,
    isFromOrder: false,
    issueSource: 'direct_sales',
    skipAutoTransfer: false,
    autoTransferFrom: null,
    creator: currentUser?.name || '시스템',
    creatorUid: currentUser?.authUid || '',
    creatorUserId: currentUser?.userId || ''
  });

  if (!cleanPartner || !cleanDate) {
    return { mode: 'blank', invoice: buildBlank() };
  }

  const allStack = (Array.isArray(savedInvoices) ? savedInvoices : []).filter((inv) => {
    if (!inv || typeof inv !== 'object') return false;
    if (inv.isDeleted === true || inv.status === 'deleted') return false;
    if (isPureDepositSalesInvoice(inv)) return false;
    if (String(inv.date || '').trim() !== cleanDate) return false;
    if (cleanClientId && inv.clientId && String(inv.clientId) === cleanClientId) return true;
    return String(inv.partner || '').trim() === cleanPartner;
  });

  const ownStack = allStack.filter((inv) => isInvoiceOwnedByUser(inv, currentUser));
  if (ownStack.length > 0) {
    const target = ownStack[ownStack.length - 1];
    const meta = resolveInvoiceIssuerMeta(target, { staffList, warehouses, mainWH: fallbackMain });
    return {
      mode: 'existing',
      invoice: {
        ...target,
        manager: meta.manager || target.manager,
        warehouse: meta.warehouse || target.warehouse,
        creator: meta.creatorLabel || target.creator
      }
    };
  }

  if (allStack.length > 0) {
    const target = allStack[allStack.length - 1];
    const meta = resolveInvoiceIssuerMeta(target, { staffList, warehouses, mainWH: fallbackMain });
    return {
      mode: 'other_staff',
      invoice: {
        ...target,
        manager: meta.manager || target.manager,
        warehouse: meta.warehouse || target.warehouse,
        creator: meta.creatorLabel || target.creator
      }
    };
  }

  return { mode: 'blank', invoice: buildBlank() };
}

/**
 * Computes the exact (staff, status) filter to open OrderList with when clicking
 * a date's 수주 cell on the Dashboard Calendar so the visible orders match what
 * the Calendar cell counted (never opening an empty '대기 (0)' tab when orders
 * exist as '완료' or belong to other staff visible on the Calendar).
 */
export function resolveCalendarOrderListOpenParams({
  date = null,
  salesOrders = [],
  salesInvoices = [],
  currentUser = null,
  partners = [],
  products = [],
  canViewAllStaff = false
} = {}) {
  const dateStr = getNormalizedOrderDate({ date });
  const staff = canViewAllStaff ? 'all' : (currentUser?.name || 'all');
  const stats = computeDailyOrderStats({
    salesOrders,
    salesInvoices,
    dateStr,
    selectedStaff: staff,
    currentUser,
    partners,
    products,
    isRestricted: !canViewAllStaff
  });

  let status = 'waiting';
  if (stats.waitingCount === 0 && stats.completedCount > 0) {
    status = 'completed';
  } else if (stats.waitingCount > 0 && stats.completedCount > 0) {
    status = 'all';
  }

  return {
    dateStr,
    staff,
    status,
    stats
  };
}
