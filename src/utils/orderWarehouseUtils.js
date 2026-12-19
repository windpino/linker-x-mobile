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
  }

  return getMainWarehouseName(list);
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
