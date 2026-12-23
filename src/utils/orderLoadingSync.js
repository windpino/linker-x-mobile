import { shouldTransferStockOnLoad, isSalesOrderInvoicedOrCompleted } from './orderWarehouseUtils.js';

function getLocalDateStr(now) {
  const d = now instanceof Date ? now : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Pure, atomic state transition for toggling one or more sales-order items'
 * loading (상차/상차취소) state together with exact warehouse inventory deltas
 * and auto-transfer history entries.
 *
 * Guarantees:
 * - Idempotent per item: if `item.loaded === targetLoaded`, no duplicate stock
 *   deduction/restoration or history entry is produced.
 * - Never mutates input `salesOrders`, `inventory`, or `inventoryTransferHistory`.
 * - Reverts using the exact recorded warehouses/history record when unloading.
 */
export function applyOrderLoadingChanges({
  salesOrders = [],
  inventory = {},
  inventoryTransferHistory = [],
  changes = [],
  products = [],
  warehouses = [],
  companyId = '',
  operator = '시스템',
  skipStockTransfer = false,
  now = new Date()
}) {
  const nextOrders = Array.isArray(salesOrders) ? [...salesOrders] : [];
  const nextInventory = { ...(inventory || {}) };
  const clonedWarehouses = new Set();
  const nextHistory = Array.isArray(inventoryTransferHistory) ? [...inventoryTransferHistory] : [];

  const ensureClonedWarehouse = (whName) => {
    if (!clonedWarehouses.has(whName)) {
      nextInventory[whName] = { ...(nextInventory[whName] || {}) };
      clonedWarehouses.add(whName);
    }
  };

  const nowDate = now instanceof Date ? now : new Date();
  const nowIso = nowDate.toISOString();
  const defaultMoveDate = getLocalDateStr(nowDate);
  const moveTime = nowDate.toLocaleTimeString('ko-KR', { hour12: false });

  let changedOrders = false;
  let changedInventory = false;
  let changedHistory = false;
  const appliedChanges = [];
  const logEntries = [];
  let historySeq = 0;

  for (const change of changes || []) {
    if (!change || change.orderId === undefined || change.orderId === null) continue;
    const itemIdx = Number(change.itemIdx);
    if (!Number.isInteger(itemIdx) || itemIdx < 0) continue;

    const orderIdx = nextOrders.findIndex(o => o && String(o.id) === String(change.orderId));
    if (orderIdx < 0) continue;

    const order = nextOrders[orderIdx];
    if (isSalesOrderInvoicedOrCompleted(order)) continue;
    const baseItems = (order.items && Array.isArray(order.items) && order.items.length > 0)
      ? [...order.items]
      : (Array.isArray(change.parsedItems) ? change.parsedItems.map(it => ({ ...it })) : []);

    const existingItem = baseItems[itemIdx];
    if (!existingItem) continue;

    const currentlyLoaded = Boolean(existingItem.loaded);
    const targetLoaded = Boolean(change.targetLoaded);
    if (currentlyLoaded === targetLoaded) {
      continue;
    }

    const outWarehouse = targetLoaded
      ? String(change.outWarehouse || existingItem.outWarehouse || order.outWarehouse || '').trim()
      : String(existingItem.outWarehouse || change.outWarehouse || order.outWarehouse || '').trim();
    const inWarehouse = targetLoaded
      ? String(change.inWarehouse || existingItem.inWarehouse || order.inWarehouse || '').trim()
      : String(existingItem.inWarehouse || change.inWarehouse || order.inWarehouse || '').trim();

    const noStockMove = Boolean(skipStockTransfer || change.skipStockTransfer);
    const needsTransfer = noStockMove ? false : shouldTransferStockOnLoad(outWarehouse, inWarehouse, warehouses);
    const wasTransferred = noStockMove
      ? false
      : (existingItem.transferredOnLoad !== undefined ? Boolean(existingItem.transferredOnLoad) : needsTransfer);

    const itemName = existingItem.name || change.itemName || '';
    const qtyNum = Number(existingItem.qty ?? change.qty ?? 0);
    const orderItemKey = `${String(order.id)}:${itemIdx}`;

    baseItems[itemIdx] = {
      ...existingItem,
      loaded: targetLoaded,
      outWarehouse,
      inWarehouse,
      transferredOnLoad: noStockMove ? false : (targetLoaded ? needsTransfer : false)
    };

    nextOrders[orderIdx] = {
      ...order,
      items: baseItems,
      updatedAt: nowIso
    };
    changedOrders = true;

    let transferred = false;

    if (!noStockMove && targetLoaded) {
      if (needsTransfer && itemName && qtyNum !== 0) {
        ensureClonedWarehouse(outWarehouse);
        ensureClonedWarehouse(inWarehouse);
        nextInventory[outWarehouse][itemName] = Number(nextInventory[outWarehouse][itemName] || 0) - qtyNum;
        nextInventory[inWarehouse][itemName] = Number(nextInventory[inWarehouse][itemName] || 0) + qtyNum;
        changedInventory = true;
        transferred = true;

        const product = (products || []).find(p => p && (p.name === itemName || p.abbreviation === itemName));
        const historyId = nowDate.getTime() + (++historySeq) * 0.001 + Math.random() * 0.0001;
        const moveDate = change.orderDate || order.date || defaultMoveDate;
        const newEntry = {
          id: historyId,
          date: moveDate,
          from: outWarehouse,
          to: inWarehouse,
          item: itemName,
          spec: product?.spec || '',
          qty: qtyNum,
          processedAt: moveTime,
          operator: operator || '시스템',
          memo: '상차(자동이동)',
          salesOrderId: String(order.id),
          salesOrderItemIdx: itemIdx,
          orderItemKey,
          companyId
        };
        nextHistory.unshift(newEntry);
        changedHistory = true;

        logEntries.push({
          category: '이동',
          subCategory: '재고이동',
          type: '이동',
          title: `재고이동 (${outWarehouse} ➔ ${inWarehouse})`,
          detail: `품목: ${itemName} (${qtyNum}개${product?.spec ? `, 규격: ${product.spec}` : ''}) | 구분: 상차(자동이동)`,
          user: operator || '시스템',
          targetId: String(historyId),
          date: moveDate,
          time: moveTime
        });
      }
    } else if (!noStockMove && wasTransferred && itemName && qtyNum !== 0) {
      // Find the matching auto-transfer record (most recent first since entries are unshifted)
      let matchIdx = nextHistory.findIndex(
        h => h && h.memo === '상차(자동이동)' && h.orderItemKey === orderItemKey
      );
      if (matchIdx < 0) {
        matchIdx = nextHistory.findIndex(
          h => h &&
            h.memo === '상차(자동이동)' &&
            String(h.salesOrderId) === String(order.id) &&
            h.item === itemName &&
            Number(h.qty) === qtyNum
        );
      }
      if (matchIdx < 0) {
        matchIdx = nextHistory.findIndex(
          h => h &&
            h.memo === '상차(자동이동)' &&
            h.from === outWarehouse &&
            h.to === inWarehouse &&
            h.item === itemName &&
            Number(h.qty) === qtyNum
        );
      }

      const matched = matchIdx >= 0 ? nextHistory[matchIdx] : null;
      const revertFrom = matched?.from || outWarehouse;
      const revertTo = matched?.to || inWarehouse;

      if (revertFrom && revertTo && String(revertFrom).trim() !== String(revertTo).trim()) {
        ensureClonedWarehouse(revertFrom);
        ensureClonedWarehouse(revertTo);
        nextInventory[revertFrom][itemName] = Number(nextInventory[revertFrom][itemName] || 0) + qtyNum;
        nextInventory[revertTo][itemName] = Number(nextInventory[revertTo][itemName] || 0) - qtyNum;
        changedInventory = true;
        transferred = true;
      }

      if (matchIdx >= 0) {
        nextHistory.splice(matchIdx, 1);
        changedHistory = true;
      }
    }

    appliedChanges.push({
      orderId: order.id,
      itemIdx,
      loaded: targetLoaded,
      outWarehouse,
      inWarehouse,
      itemName,
      qty: qtyNum,
      transferred
    });
  }

  return {
    salesOrders: nextOrders,
    inventory: nextInventory,
    inventoryTransferHistory: nextHistory,
    changedOrders,
    changedInventory,
    changedHistory,
    appliedChanges,
    logEntries
  };
}

/**
 * Coalesces bursts of synchronous optimistic state mutations into a single
 * debounced persistence flush (bounded by `maxWaitMs`), and guarantees at most
 * one follow-up flush when new clicks arrive while an earlier flush is in flight.
 */
export function createCoalescedFlushController({
  debounceMs = 150,
  maxWaitMs = 500,
  onFlush
} = {}) {
  let timerId = null;
  let firstScheduledAt = 0;
  let inFlightPromise = null;
  let pendingAfterFlight = false;
  let disposed = false;
  let waitingResolvers = [];

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const runFlush = () => {
    clearTimer();
    firstScheduledAt = 0;
    pendingAfterFlight = false;

    const cycleResolvers = waitingResolvers;
    waitingResolvers = [];

    const p = Promise.resolve()
      .then(() => (typeof onFlush === 'function' ? onFlush() : { ok: true }))
      .then((res) => {
        for (const r of cycleResolvers) r.resolve(res);
        return res;
      })
      .catch((err) => {
        const res = { ok: false, error: err };
        for (const r of cycleResolvers) r.resolve(res);
        return res;
      })
      .finally(() => {
        inFlightPromise = null;
        if (!disposed && pendingAfterFlight) {
          pendingAfterFlight = false;
          runFlush();
        }
      });

    inFlightPromise = p;
    return p;
  };

  const schedule = () => {
    if (disposed) return Promise.resolve({ ok: true });
    return new Promise((resolve) => {
      waitingResolvers.push({ resolve });
      if (inFlightPromise) {
        pendingAfterFlight = true;
        return;
      }

      const now = Date.now();
      if (!firstScheduledAt) {
        firstScheduledAt = now;
      }
      const elapsed = now - firstScheduledAt;
      const remainingMaxWait = Math.max(0, maxWaitMs - elapsed);
      const delay = Math.min(debounceMs, remainingMaxWait);

      clearTimer();
      if (delay <= 0) {
        runFlush();
      } else {
        timerId = setTimeout(runFlush, delay);
      }
    });
  };

  const flushNow = () => {
    if (disposed) return Promise.resolve({ ok: true });
    clearTimer();
    firstScheduledAt = 0;
    if (inFlightPromise) {
      if (waitingResolvers.length > 0 || pendingAfterFlight) {
        pendingAfterFlight = true;
        return new Promise((resolve) => {
          waitingResolvers.push({ resolve });
        });
      }
      return inFlightPromise;
    }
    return runFlush();
  };

  const isPending = () => timerId !== null || inFlightPromise !== null || pendingAfterFlight || waitingResolvers.length > 0;

  const dispose = () => {
    disposed = true;
    clearTimer();
    firstScheduledAt = 0;
    pendingAfterFlight = false;
    const leftover = waitingResolvers;
    waitingResolvers = [];
    for (const r of leftover) r.resolve({ ok: true });
  };

  return { schedule, flushNow, isPending, dispose };
}
