import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

const {
  getMainWarehouseName,
  isMainWarehouseName,
  resolveUserOwnWarehouse,
  resolveOrderTargetWarehouse,
  resolveOrderOutWarehouse,
  resolveOrderItemOutWarehouse,
  shouldTransferStockOnLoad,
  isOwnWarehouseSelected,
  applyOrderWarehouseChange,
  applyOrderInWarehouseChange,
  getWarehouseSelectOptions
} = await import('../../src/utils/orderWarehouseUtils.js');

const sampleWarehouses = [
  { id: 'wh_1', name: '제2창고', isMain: false },
  { id: 'wh_main', name: '본사메인창고', isMain: true },
  { id: 'wh_v1', name: '[차량] 김기사', isVehicle: true, manager: '김기사' },
  { id: 'wh_v2', name: '[차량] 박기사', isVehicle: true, manager: '박기사' }
];

test('1. getMainWarehouseName defaults cleanly to isMain -> 메인 -> first non-vehicle -> 본사창고', () => {
  assert.equal(getMainWarehouseName(sampleWarehouses), '본사메인창고');
  assert.equal(getMainWarehouseName([{ name: '동부창고' }, { name: '강남메인' }]), '강남메인');
  assert.equal(getMainWarehouseName([{ name: '[차량] 김기사', isVehicle: true }, { name: 'A창고' }]), 'A창고');
  assert.equal(getMainWarehouseName([]), '본사창고');
  assert.equal(isMainWarehouseName('본사메인창고', sampleWarehouses), true);
  assert.equal(isMainWarehouseName('제2창고', sampleWarehouses), false);
});

test('2. resolveOrderOutWarehouse defaults to Main WH and honors changed warehouse', () => {
  assert.equal(resolveOrderOutWarehouse({ order: { partner: '거래처A' }, warehouses: sampleWarehouses }), '본사메인창고');
  assert.equal(resolveOrderOutWarehouse({ order: { outWarehouse: '' }, warehouses: sampleWarehouses }), '본사메인창고');
  assert.equal(resolveOrderOutWarehouse({ order: { outWarehouse: '제2창고' }, warehouses: sampleWarehouses }), '제2창고');
  assert.equal(resolveOrderOutWarehouse({ order: { outWarehouse: '[차량] 김기사' }, warehouses: sampleWarehouses }), '[차량] 김기사');
  assert.equal(
    resolveOrderItemOutWarehouse({ order: { outWarehouse: '제2창고' }, item: { name: '품목1' }, warehouses: sampleWarehouses }),
    '제2창고'
  );
});

test('3. applyOrderWarehouseChange updates unloaded items and preserves loaded items original warehouse', () => {
  const order = {
    id: 1001,
    partner: '동명수산',
    outWarehouse: '본사메인창고',
    items: [
      { id: 1, name: '품목A', qty: 5, loaded: true, outWarehouse: '본사메인창고' },
      { id: 2, name: '품목B', qty: 3, loaded: false, outWarehouse: '본사메인창고' }
    ]
  };
  const updated = applyOrderWarehouseChange(order, '제2창고', [], sampleWarehouses);
  assert.equal(updated.outWarehouse, '제2창고');
  assert.equal(updated.items[0].outWarehouse, '본사메인창고', 'already loaded item keeps original source WH');
  assert.equal(updated.items[1].outWarehouse, '제2창고', 'unloaded item switches to new warehouse');

  const fallbackOrder = { id: 1002, partner: '바다마트', itemsText: '사과2' };
  const updatedFallback = applyOrderWarehouseChange(fallbackOrder, '[차량] 김기사', [{ name: '사과', qty: 2, loaded: false }], sampleWarehouses);
  assert.equal(updatedFallback.outWarehouse, '[차량] 김기사');
  assert.equal(updatedFallback.items[0].outWarehouse, '[차량] 김기사');
});

test('4. shouldTransferStockOnLoad detects transfers vs own-warehouse direct sales cleanly', () => {
  assert.equal(shouldTransferStockOnLoad('본사메인창고', '[차량] 김기사', sampleWarehouses), true);
  assert.equal(shouldTransferStockOnLoad('제2창고', '[차량] 김기사', sampleWarehouses), true);
  assert.equal(shouldTransferStockOnLoad('[차량] 김기사', '[차량] 김기사', sampleWarehouses), false);
  assert.equal(shouldTransferStockOnLoad('본사메인창고', '본사메인창고', sampleWarehouses), false);
  assert.equal(isOwnWarehouseSelected({ outWarehouse: '[차량] 김기사', ownWarehouse: '[차량] 김기사', warehouses: sampleWarehouses }), true);
  assert.equal(isOwnWarehouseSelected({ outWarehouse: '제2창고', ownWarehouse: '[차량] 김기사', warehouses: sampleWarehouses }), false);
});

test('5. resolveUserOwnWarehouse, resolveOrderTargetWarehouse & getWarehouseSelectOptions produce consistent labels', () => {
  const user = { name: '김기사', warehouse: '[차량] 김기사' };
  const own = resolveUserOwnWarehouse({ currentUser: user, warehouses: sampleWarehouses });
  assert.equal(own, '[차량] 김기사');

  const target = resolveOrderTargetWarehouse({ order: { manager: '김기사' }, currentUser: user, warehouses: sampleWarehouses });
  assert.equal(target, '[차량] 김기사');

  const opts = getWarehouseSelectOptions({ warehouses: sampleWarehouses, ownWarehouse: own, currentValue: '본사메인창고' });
  assert.equal(opts[0].value, '본사메인창고');
  assert.equal(opts[0].label, '본사메인창고 (메인)');
  assert.equal(opts[1].value, '[차량] 김기사');
  assert.equal(opts[1].label, '[차량] 김기사 (본인창고)');
  assert.ok(opts.some(o => o.value === '제2창고' && o.label === '제2창고'));
});

test('6. Regression check: Mobile OrderList, SalesOrder, SalesInvoice and App implement warehouse selector and skipAutoTransfer', () => {
  const mobileOrderList = fs.readFileSync(path.join(repoRoot, 'src/components/OrderList.jsx'), 'utf8');
  const mobileSalesOrder = fs.readFileSync(path.join(repoRoot, 'src/components/SalesOrder.jsx'), 'utf8');
  const mobileSalesInvoice = fs.readFileSync(path.join(repoRoot, 'src/components/SalesInvoice.jsx'), 'utf8');
  const mobileApp = fs.readFileSync(path.join(repoRoot, 'src/App.jsx'), 'utf8');

  assert.match(mobileOrderList, /handleOrderWarehouseChange/, 'Mobile OrderList must handle header warehouse change');
  assert.match(mobileOrderList, /handleWarehouseChange/, 'Mobile OrderList must handle per-item outWarehouse change');
  assert.match(mobileOrderList, /handleItemInWarehouseChange/, 'Mobile OrderList must handle per-item inWarehouse change');
  assert.match(mobileOrderList, /창고 수정/, 'Mobile OrderList must expose loading warehouse edit table');
  assert.match(mobileOrderList, /shouldTransferStockOnLoad/, 'Mobile OrderList must guard transfer via shouldTransferStockOnLoad');
  assert.match(mobileOrderList, /skipAutoTransfer/, 'Mobile OrderList must pass skipAutoTransfer to invoice');
  assert.match(mobileOrderList, /e\.stopPropagation\(\)/, 'Mobile OrderList header select stops collapse propagation');

  assert.match(mobileSalesOrder, /defaultOutWH\s*=\s*mainWH/, 'Mobile SalesOrder must default outWarehouse to mainWH');
  assert.doesNotMatch(mobileSalesOrder, /출고할 창고를 선택하세요/, 'Mobile SalesOrder must not render outgoing warehouse selector');
  assert.match(mobileSalesOrder, /skipAutoTransfer/, 'Mobile SalesOrder passes skipAutoTransfer when own WH selected');

  assert.match(mobileSalesInvoice, /if \(isMainWarehouse\(initialWH,\s*warehouses\)\)/, 'Mobile SalesInvoice preserves explicit non-main editingInvoice.warehouse');
  assert.match(mobileApp, /if \(!from \|\| !to \|\| String\(from\)\.trim\(\) === String\(to\)\.trim\(\)\) return(?:\s+false)?;/, 'Mobile App guards from === to stock moves');
  assert.match(mobileApp, /!invData\.skipAutoTransfer/, 'Mobile App honors skipAutoTransfer on invoice save');
});

test('7. applyOrderInWarehouseChange and item-level inWarehouse override work cleanly', () => {
  const order = {
    id: 2001,
    partner: '대상거래처',
    inWarehouse: '[차량] 김기사',
    items: [
      { id: 1, name: '품목1', qty: 2, loaded: true, inWarehouse: '[차량] 김기사' },
      { id: 2, name: '품목2', qty: 4, loaded: false, inWarehouse: '[차량] 김기사' }
    ]
  };
  const updated = applyOrderInWarehouseChange(order, '[차량] 박기사', [], sampleWarehouses);
  assert.equal(updated.inWarehouse, '[차량] 박기사');
  assert.equal(updated.items[0].inWarehouse, '[차량] 김기사', 'loaded item retains original target WH');
  assert.equal(updated.items[1].inWarehouse, '[차량] 박기사', 'unloaded item switches to new target WH');

  assert.equal(
    resolveOrderTargetWarehouse({ order: { inWarehouse: '[차량] 김기사' }, item: { inWarehouse: '제2창고' }, warehouses: sampleWarehouses }),
    '제2창고'
  );
});
