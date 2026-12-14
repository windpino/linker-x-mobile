import assert from 'node:assert/strict';
import { applyOrderLoadingChanges } from '../../src/utils/orderLoadingSync.js';

const warehouses = [
  { id: 1, name: '본사창고', isMain: true },
  { id: 2, name: '[차량] 홍길동', isVehicle: true }
];

const products = [
  { id: 1, name: '냉동크릴', spec: '1박스' },
  { id: 2, name: '파우다', spec: '1포' }
];

// 1. Load then unload single item -> exact stock & history restoration
{
  const initialOrders = [
    {
      id: 'ord-1',
      date: '2026-12-14',
      outWarehouse: '본사창고',
      inWarehouse: '[차량] 홍길동',
      items: [
        { name: '냉동크릴', qty: 10, loaded: false, outWarehouse: '본사창고', inWarehouse: '[차량] 홍길동' },
        { name: '파우다', qty: 5, loaded: false, outWarehouse: '본사창고', inWarehouse: '[차량] 홍길동' }
      ]
    }
  ];
  const initialInv = { '본사창고': { '냉동크릴': 100, '파우다': 50 }, '[차량] 홍길동': { '냉동크릴': 0 } };
  const initialHistory = [];

  // Load item 0
  const afterLoad = applyOrderLoadingChanges({
    salesOrders: initialOrders,
    inventory: initialInv,
    inventoryTransferHistory: initialHistory,
    changes: [{
      orderId: 'ord-1',
      itemIdx: 0,
      targetLoaded: true,
      outWarehouse: '본사창고',
      inWarehouse: '[차량] 홍길동',
      itemName: '냉동크릴',
      qty: 10,
      orderDate: '2026-12-14'
    }],
    products,
    warehouses,
    companyId: 'co-1',
    operator: '홍길동'
  });

  // Immutability check on original inventory
  assert.equal(initialInv['본사창고']['냉동크릴'], 100);
  assert.equal(afterLoad.salesOrders[0].items[0].loaded, true);
  assert.equal(afterLoad.salesOrders[0].items[0].transferredOnLoad, true);
  assert.equal(afterLoad.inventory['본사창고']['냉동크릴'], 90);
  assert.equal(afterLoad.inventory['[차량] 홍길동']['냉동크릴'], 10);
  assert.equal(afterLoad.inventoryTransferHistory.length, 1);
  assert.equal(afterLoad.inventoryTransferHistory[0].orderItemKey, 'ord-1:0');

  // Duplicate load call (idempotency check -> must NOT deduct again)
  const afterDupLoad = applyOrderLoadingChanges({
    salesOrders: afterLoad.salesOrders,
    inventory: afterLoad.inventory,
    inventoryTransferHistory: afterLoad.inventoryTransferHistory,
    changes: [{
      orderId: 'ord-1',
      itemIdx: 0,
      targetLoaded: true,
      outWarehouse: '본사창고',
      inWarehouse: '[차량] 홍길동',
      itemName: '냉동크릴',
      qty: 10,
      orderDate: '2026-12-14'
    }],
    products,
    warehouses,
    companyId: 'co-1',
    operator: '홍길동'
  });
  assert.equal(afterDupLoad.changedOrders, false);
  assert.equal(afterDupLoad.changedInventory, false);
  assert.equal(afterDupLoad.inventory['본사창고']['냉동크릴'], 90);
  assert.equal(afterDupLoad.inventoryTransferHistory.length, 1);

  // Unload item 0 -> exact restoration to 100 / 0 and 0 history entries
  const afterUnload = applyOrderLoadingChanges({
    salesOrders: afterLoad.salesOrders,
    inventory: afterLoad.inventory,
    inventoryTransferHistory: afterLoad.inventoryTransferHistory,
    changes: [{
      orderId: 'ord-1',
      itemIdx: 0,
      targetLoaded: false,
      outWarehouse: '본사창고',
      inWarehouse: '[차량] 홍길동',
      itemName: '냉동크릴',
      qty: 10,
      orderDate: '2026-12-14'
    }],
    products,
    warehouses,
    companyId: 'co-1',
    operator: '홍길동'
  });

  assert.equal(afterUnload.salesOrders[0].items[0].loaded, false);
  assert.equal(afterUnload.salesOrders[0].items[0].transferredOnLoad, false);
  assert.equal(afterUnload.inventory['본사창고']['냉동크릴'], 100);
  assert.equal(afterUnload.inventory['[차량] 홍길동']['냉동크릴'], 0);
  assert.equal(afterUnload.inventoryTransferHistory.length, 0);

  // Duplicate unload call (idempotency check -> must NOT add +10 again)
  const afterDupUnload = applyOrderLoadingChanges({
    salesOrders: afterUnload.salesOrders,
    inventory: afterUnload.inventory,
    inventoryTransferHistory: afterUnload.inventoryTransferHistory,
    changes: [{
      orderId: 'ord-1',
      itemIdx: 0,
      targetLoaded: false,
      outWarehouse: '본사창고',
      inWarehouse: '[차량] 홍길동',
      itemName: '냉동크릴',
      qty: 10,
      orderDate: '2026-12-14'
    }],
    products,
    warehouses,
    companyId: 'co-1',
    operator: '홍길동'
  });
  assert.equal(afterDupUnload.changedInventory, false);
  assert.equal(afterDupUnload.inventory['본사창고']['냉동크릴'], 100);
}

// 2. Batch toggle across multiple orders in one atomic call
{
  const orders = [
    {
      id: 'ord-A',
      date: '2026-12-14',
      items: [{ name: '냉동크릴', qty: 3, loaded: false }]
    },
    {
      id: 'ord-B',
      date: '2026-12-14',
      items: [{ name: '냉동크릴', qty: 7, loaded: false }]
    }
  ];
  const inv = { '본사창고': { '냉동크릴': 50 }, '[차량] 홍길동': { '냉동크릴': 2 } };

  const batchLoad = applyOrderLoadingChanges({
    salesOrders: orders,
    inventory: inv,
    inventoryTransferHistory: [],
    changes: [
      { orderId: 'ord-A', itemIdx: 0, targetLoaded: true, outWarehouse: '본사창고', inWarehouse: '[차량] 홍길동', itemName: '냉동크릴', qty: 3 },
      { orderId: 'ord-B', itemIdx: 0, targetLoaded: true, outWarehouse: '본사창고', inWarehouse: '[차량] 홍길동', itemName: '냉동크릴', qty: 7 }
    ],
    products,
    warehouses,
    companyId: 'co-1',
    operator: '홍길동'
  });

  assert.equal(batchLoad.salesOrders[0].items[0].loaded, true);
  assert.equal(batchLoad.salesOrders[1].items[0].loaded, true);
  assert.equal(batchLoad.inventory['본사창고']['냉동크릴'], 40);
  assert.equal(batchLoad.inventory['[차량] 홍길동']['냉동크릴'], 12);
  assert.equal(batchLoad.inventoryTransferHistory.length, 2);

  // Batch unload both -> exact restoration
  const batchUnload = applyOrderLoadingChanges({
    salesOrders: batchLoad.salesOrders,
    inventory: batchLoad.inventory,
    inventoryTransferHistory: batchLoad.inventoryTransferHistory,
    changes: [
      { orderId: 'ord-A', itemIdx: 0, targetLoaded: false, outWarehouse: '본사창고', inWarehouse: '[차량] 홍길동', itemName: '냉동크릴', qty: 3 },
      { orderId: 'ord-B', itemIdx: 0, targetLoaded: false, outWarehouse: '본사창고', inWarehouse: '[차량] 홍길동', itemName: '냉동크릴', qty: 7 }
    ],
    products,
    warehouses,
    companyId: 'co-1',
    operator: '홍길동'
  });

  assert.equal(batchUnload.salesOrders[0].items[0].loaded, false);
  assert.equal(batchUnload.salesOrders[1].items[0].loaded, false);
  assert.equal(batchUnload.inventory['본사창고']['냉동크릴'], 50);
  assert.equal(batchUnload.inventory['[차량] 홍길동']['냉동크릴'], 2);
  assert.equal(batchUnload.inventoryTransferHistory.length, 0);
}

// 3. Own-warehouse (same out & in warehouse) -> loaded toggles without stock movement
{
  const orders = [
    { id: 'ord-own', date: '2026-12-14', items: [{ name: '냉동크릴', qty: 4, loaded: false }] }
  ];
  const inv = { '[차량] 홍길동': { '냉동크릴': 20 } };

  const loaded = applyOrderLoadingChanges({
    salesOrders: orders,
    inventory: inv,
    inventoryTransferHistory: [],
    changes: [
      { orderId: 'ord-own', itemIdx: 0, targetLoaded: true, outWarehouse: '[차량] 홍길동', inWarehouse: '[차량] 홍길동', itemName: '냉동크릴', qty: 4 }
    ],
    products,
    warehouses,
    companyId: 'co-1',
    operator: '홍길동'
  });

  assert.equal(loaded.salesOrders[0].items[0].loaded, true);
  assert.equal(loaded.salesOrders[0].items[0].transferredOnLoad, false);
  assert.equal(loaded.changedInventory, false);
  assert.equal(loaded.inventory['[차량] 홍길동']['냉동크릴'], 20);
  assert.equal(loaded.inventoryTransferHistory.length, 0);
}

console.log('order-loading-sync.test.mjs: all assertions passed');
