import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getProductNormalPrice,
  resolvePartnerProductPrice,
  resolveAutoItemPrice,
  upsertPartnerSpecialPrices,
  makeDeterministicSpecialPriceId
} from '../../src/utils/specialPriceUtils.js';

const partners = [
  { id: 'partner-a', name: '거래처A' },
  { id: 'partner-b', name: '거래처B' }
];

const products = [
  { id: 'prod-1', name: '사과박스', salesPriceSingle: 10000, innerQty: 10, salesPriceBox: 90000 },
  { id: 'prod-2', name: '배박스', salesPrice: 15000, innerQty: 5, salesPriceBox: 70000 },
  { id: 'prod-3', name: '포도박스', salesPriceSingle: 20000 }
];

test('1. Unmodified normal price is skipped and does not pollute specialPrices', () => {
  const { nextList, changedRecords } = upsertPartnerSpecialPrices({
    specialPrices: [],
    entries: [
      { partner: partners[0], product: products[0], newPrice: 10000 },
      { partner: partners[0], product: products[1], newPrice: '' },
      { partner: partners[0], product: products[2], newPrice: null }
    ],
    partners,
    products,
    companyId: 'comp-1',
    actorName: '테스터',
    sourceName: '매출전표',
    nowIso: '2026-12-08T10:00:00.000Z'
  });

  assert.equal(changedRecords.length, 0);
  assert.equal(nextList.length, 0);
});

test('2. Editing unit price remembers special price strictly for that partner and isolates other partners', () => {
  const { nextList, changedRecords } = upsertPartnerSpecialPrices({
    specialPrices: [],
    entries: [{ partner: partners[0], product: products[0], newPrice: 8800 }],
    partners,
    products,
    companyId: 'comp-1',
    actorName: '홍길동',
    sourceName: '매출전표',
    nowIso: '2026-12-08T10:00:00.000Z'
  });

  assert.equal(changedRecords.length, 1);
  assert.equal(nextList.length, 1);
  assert.equal(changedRecords[0].partnerId, 'partner-a');
  assert.equal(changedRecords[0].partnerName, '거래처A');
  assert.equal(changedRecords[0].specialPrice, 8800);

  const resPartnerA = resolvePartnerProductPrice(products[0], '거래처A', nextList, partners, products);
  assert.equal(resPartnerA.price, 8800);
  assert.equal(resPartnerA.isSpecialPrice, true);
  assert.equal(resPartnerA.normalPrice, 10000);

  const resPartnerB = resolvePartnerProductPrice(products[0], '거래처B', nextList, partners, products);
  assert.equal(resPartnerB.price, 10000);
  assert.equal(resPartnerB.isSpecialPrice, false);
  assert.equal(resPartnerB.record, null);
});

test('3. Box-quantity resolveAutoItemPrice honors partner special price and manual edits instead of box unit override', () => {
  // Normal partner without special price + box quantity (innerQty 10) -> uses boxPrice / qty = 9000
  const normalBox = resolveAutoItemPrice({
    product: products[0],
    partner: partners[1],
    specialPrices: [],
    partners,
    products,
    qty: 10
  });
  assert.equal(normalBox.price, 9000);
  assert.equal(normalBox.isBoxApplied, true);
  assert.equal(normalBox.isSpecialPrice, false);

  // Partner A has remembered special price 8500 -> does NOT get overwritten by boxPrice / 10 (9000)
  const { nextList } = upsertPartnerSpecialPrices({
    specialPrices: [],
    entries: [{ partner: partners[0], product: products[0], newPrice: 8500 }],
    partners,
    products,
    companyId: 'comp-1'
  });

  const spBox = resolveAutoItemPrice({
    product: products[0],
    partner: partners[0],
    specialPrices: nextList,
    partners,
    products,
    qty: 10
  });
  assert.equal(spBox.price, 8500);
  assert.equal(spBox.isSpecialPrice, true);
  assert.equal(spBox.isBoxApplied, false);

  // Manual edit on top of remembered special price or normal price is preserved even at box qty
  const manualBox = resolveAutoItemPrice({
    product: products[0],
    partner: partners[0],
    specialPrices: nextList,
    partners,
    products,
    qty: 10,
    manualPrice: 8200
  });
  assert.equal(manualBox.price, 8200);
  assert.equal(manualBox.isModified, true);
  assert.equal(manualBox.isBoxApplied, false);
});

test('4. Re-editing partner special price updates single record without duplicates (including back to normalPrice)', () => {
  const first = upsertPartnerSpecialPrices({
    specialPrices: [],
    entries: [{ partner: partners[0], product: products[0], newPrice: 8500 }],
    partners,
    products,
    companyId: 'comp-1',
    nowIso: '2026-12-08T10:00:00.000Z'
  });

  const second = upsertPartnerSpecialPrices({
    specialPrices: first.nextList,
    entries: [{ partner: partners[0], product: products[0], newPrice: 7900 }],
    partners,
    products,
    companyId: 'comp-1',
    nowIso: '2026-12-08T10:05:00.000Z'
  });

  assert.equal(second.changedRecords.length, 1);
  assert.equal(second.nextList.length, 1);
  assert.equal(second.nextList[0].id, first.nextList[0].id);
  assert.equal(second.nextList[0].specialPrice, 7900);

  // Re-editing back to normalPrice replaces existing specialPrice record cleanly
  const backToNormal = upsertPartnerSpecialPrices({
    specialPrices: second.nextList,
    entries: [{ partner: partners[0], product: products[0], newPrice: 10000 }],
    partners,
    products,
    companyId: 'comp-1',
    nowIso: '2026-12-08T10:10:00.000Z'
  });

  assert.equal(backToNormal.changedRecords.length, 1);
  assert.equal(backToNormal.nextList.length, 1);
  assert.equal(backToNormal.nextList[0].specialPrice, 10000);
  assert.equal(getProductNormalPrice(products[0]), 10000);
});

test('5. Batch multi-item upsert generates unique deterministic sp_* IDs with zero collisions', () => {
  const { nextList, changedRecords } = upsertPartnerSpecialPrices({
    specialPrices: [],
    entries: [
      { partner: partners[0], product: products[0], newPrice: 9100 },
      { partner: partners[0], product: products[1], newPrice: 14200 },
      { partner: partners[0], product: products[2], newPrice: 18500 },
      { partner: partners[1], product: products[0], newPrice: 9300 }
    ],
    partners,
    products,
    companyId: 'comp-1',
    nowIso: '2026-12-08T11:00:00.000Z'
  });

  assert.equal(changedRecords.length, 4);
  assert.equal(nextList.length, 4);

  const ids = nextList.map(r => r.id);
  assert.equal(new Set(ids).size, 4);
  for (const id of ids) {
    assert.match(id, /^sp_[0-9a-f]{16}$/);
  }

  assert.equal(
    ids[0],
    makeDeterministicSpecialPriceId('comp-1', 'partner-a', '거래처A', 'prod-1', '사과박스')
  );
  assert.notEqual(ids[0], ids[3]);
});
