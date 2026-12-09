import { readFileSync } from 'node:fs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut
} from 'firebase/auth';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';
import { doc, setDoc, writeBatch } from 'firebase/firestore';
import { initializeApp as adminInit, deleteApp as adminDelete } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminDb } from 'firebase-admin/firestore';
import * as handlers from '../../functions/index.js';
import {
  buildSanitizedStaffSavePayload,
  isCompanyAdminIdentity
} from '../../src/utils/tenantAdminUtils.js';
import {
  buildSanitizedProductSavePayload,
  upsertProductInList
} from '../../src/utils/productSaveUtils.js';
import { withoutSecrets } from '../../src/auth/sanitize.js';

if (
  process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099'
) {
  throw new Error('Firebase Auth and Firestore emulators are required.');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

const PROJECT_ID = 'demo-linker-auth';
const FIREBASE_APP_NAME = 'rep-flow-client-mobile';
const ADMIN_APP_NAME = 'rep-flow-admin-mobile';
const PROD_RULES_PROJECT = 'demo-linker-prod-rules-mobile';

const adminAppInstance = adminInit({ projectId: PROJECT_ID }, ADMIN_APP_NAME);
const adb = adminDb(adminAppInstance);
const aAuth = adminAuth(adminAppInstance);

const clientApp = initializeApp({ projectId: PROJECT_ID, apiKey: 'demo-key' }, FIREBASE_APP_NAME);
const clientAuth = getAuth(clientApp);
connectAuthEmulator(clientAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
const clientFunctions = getFunctions(clientApp, 'asia-northeast3');

let httpServer;
let prodRulesEnv;

const callFn = (name, data = {}) => httpsCallable(clientFunctions, name)(data).then((r) => r.data);

const expectDenied = (promiseOrFn) => {
  const promise = typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn;
  return assert.rejects(promise, (err) => {
    const code = String(err?.code || '');
    return code === 'functions/permission-denied' || code === 'permission-denied';
  });
};

before(async () => {
  const web = express();
  web.use(express.json({ limit: '2mb' }));
  web.all(`/${PROJECT_ID}/asia-northeast3/:name`, (req, res) => {
    const fn = handlers[req.params.name];
    if (!fn) {
      res.status(404).end();
      return;
    }
    return fn(req, res);
  });
  const port = await new Promise((resolve) => {
    httpServer = web.listen(0, '127.0.0.1', () => resolve(httpServer.address().port));
  });
  connectFunctionsEmulator(clientFunctions, '127.0.0.1', port);

  prodRulesEnv = await initializeTestEnvironment({
    projectId: PROD_RULES_PROJECT,
    firestore: {
      rules: readFileSync(path.join(repoRoot, 'security', 'emergency-deny.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080
    }
  });
});

after(async () => {
  await signOut(clientAuth).catch(() => {});
  await prodRulesEnv?.cleanup().catch(() => {});
  await deleteApp(clientApp).catch(() => {});
  await adminDelete(adminAppInstance).catch(() => {});
  await new Promise((resolve) => (httpServer ? httpServer.close(resolve) : resolve()));
});

test('1. Production firestore.rules rejects direct client SDK writes even for authenticated tenant_admin (Mobile)', async () => {
  const repCred = prodRulesEnv.authenticatedContext('rep_direct_test_m', { email_verified: true });
  const rdb = repCred.firestore();
  const cid = 'comp_direct_blocked_m';

  for (const col of [
    'products',
    'warehouses',
    'partners',
    'specialPrices',
    'salesOrders',
    'purchaseOrders',
    'quotations',
    'salesInvoices',
    'purchaseInvoices',
    'inventoryTransferHistory',
    'schedules'
  ]) {
    await assertFails(
      setDoc(doc(rdb, 'companies', cid, col, 'item_1'), {
        id: 'item_1',
        companyId: cid,
        name: '테스트 항목'
      })
    );
  }

  const batch = writeBatch(rdb);
  batch.set(doc(rdb, 'companies', cid, 'warehouses', 'wh_a'), { name: '테스트 창고 A', companyId: cid });
  batch.set(doc(rdb, 'companies', cid, 'staffList', 'st_1'), { name: '직원', companyId: cid });
  await assertFails(batch.commit());
});

test('2. Mobile representative end-to-end save & reload works across bundles, bridged settings, and unlinked staff email linking', async () => {
  const ts = Date.now();
  const repEmail = `m_rep_flow_${ts}@example.test`;
  const repPass = 'FixturePass123!';
  const userCred = await createUserWithEmailAndPassword(clientAuth, repEmail, repPass);
  await aAuth.updateUser(userCred.user.uid, { emailVerified: true });
  await userCred.user.getIdToken(true);

  const reg = await callFn('registerNewTenantDirect', {
    companyName: '모바일 테스트 상사',
    name: '김대표',
    phone: '010-1234-5678',
    businessNo: '123-45-67890'
  });
  const cid = reg.companyId;
  assert.ok(cid);
  assert.equal(reg.authRole, 'tenant_admin');

  const session = await callFn('authSession', { companyId: cid });
  assert.equal(session.authRole, 'tenant_admin');
  assert.equal(isCompanyAdminIdentity(session, { companyId: cid }), true);

  const prodPayload = buildSanitizedProductSavePayload(
    cid,
    null,
    { name: '테스트 품목 A', spec: '10kg', salesPriceSingle: 12000, purchasePrice: 8000 },
    false,
    withoutSecrets
  );
  const prodList = upsertProductInList(cid, [], prodPayload.finalData, prodPayload.isCreatingNew, (_c, _col, list) => list, withoutSecrets);
  await callFn('tenantWrite', {
    companyId: cid,
    path: `companies/${cid}/bundles/products`,
    operation: 'set',
    data: { list: prodList, version: 1, totalItems: prodList.length }
  });
  const reloadedProds = await callFn('tenantRead', { companyId: cid, path: `companies/${cid}/bundles/products` });
  assert.equal(reloadedProds.data.list[0].name, '테스트 품목 A');

  const whList = [{ id: 201, name: '테스트 창고 A', location: '부산', isMain: false, companyId: cid }];
  await callFn('tenantWrite', {
    companyId: cid,
    path: `companies/${cid}/bundles/warehouses`,
    operation: 'set',
    data: { list: whList, version: 1, totalItems: 1 }
  });
  const reloadedWhs = await callFn('tenantRead', { companyId: cid, path: `companies/${cid}/bundles/warehouses` });
  assert.equal(reloadedWhs.data.list.some((w) => w.name === '테스트 창고 A'), true);
  const rawWhSnap = await adb.collection(`companies/${cid}/warehouses`).get();
  assert.equal(rawWhSnap.docs.some((d) => d.data().name === '테스트 창고 A'), false);

  const partnerList = [
    { id: 301, clientId: 'partner_301', name: '테스트 거래처 A', type: '매출처', companyId: cid, receivables: 0 }
  ];
  await callFn('tenantWrite', {
    companyId: cid,
    path: `companies/${cid}/bundles/partners`,
    operation: 'set',
    data: { list: partnerList, version: 1, totalItems: 1 }
  });
  const reloadedPartners = await callFn('tenantRead', { companyId: cid, path: `companies/${cid}/bundles/partners` });
  assert.equal(reloadedPartners.data.list[0].name, '테스트 거래처 A');

  for (const [col, sample] of [
    ['specialPrices', { id: '301_' + prodPayload.productId, partnerName: '테스트 거래처 A', productName: '테스트 품목 A', price: 11000, companyId: cid }],
    ['quotations', { id: 401, date: '2026-12-09', partner: '테스트 거래처 A', totalAmount: 110000, companyId: cid }],
    ['salesOrders', { id: 501, date: '2026-12-09', partner: '테스트 거래처 A', items: [{ name: '테스트 품목 A', qty: 10 }], companyId: cid }],
    ['purchaseOrders', { id: 601, date: '2026-12-09', partner: '공급사', items: [{ name: '테스트 품목 A', qty: 20 }], companyId: cid }],
    ['salesInvoices', { id: 701, date: '2026-12-09', partner: '테스트 거래처 A', warehouse: '테스트 창고 A', totalAmount: 110000, companyId: cid }],
    ['purchaseInvoices', { id: 801, date: '2026-12-09', partner: '공급사', warehouse: '테스트 창고 A', totalAmount: 160000, companyId: cid }],
    ['inventoryTransferHistory', { id: 901, date: '2026-12-09', from: '테스트 창고 A', to: '매출출고', item: '테스트 품목 A', qty: 10, companyId: cid }],
    ['expenses', { id: 1001, date: '2026-12-09', category: '운반비', amount: 15000, companyId: cid }],
    ['schedules', { id: 1101, date: '2026-12-09', startDate: '2026-12-09', title: '테스트 납품', isPublic: true, companyId: cid }],
    ['schedule_types', { name: '입고예정', color: '#10b981' }]
  ]) {
    await callFn('tenantWrite', {
      companyId: cid,
      path: `companies/${cid}/bundles/${col}`,
      operation: 'set',
      data: { list: [sample], version: 1, totalItems: 1 }
    });
    const readBack = await callFn('tenantRead', { companyId: cid, path: `companies/${cid}/bundles/${col}` });
    assert.equal(readBack.exists, true);
    assert.equal(readBack.data.list.length, 1);
  }

  for (const [key, value] of [
    ['inventory', { value: { '테스트 창고 A': { '테스트 품목 A': 10 } } }],
    ['physicalInventory', { value: { '테스트 창고 A': { '테스트 품목 A': 10 } } }],
    ['cashBookData', { overrides: {}, manualEntries: [], hiddenIds: [] }],
    ['receivablesConfig', { redRatio: 1.5, yellowRatio: 0.5 }],
    ['payablesConfig', { redRatio: 1.5, yellowRatio: 0.5 }]
  ]) {
    await callFn('tenantWrite', {
      companyId: cid,
      path: `companies/${cid}/settings/${key}`,
      operation: 'set',
      data: value
    });
    const readBack = await callFn('tenantRead', { companyId: cid, path: `companies/${cid}/settings/${key}` });
    assert.equal(readBack.exists, true);
  }

  const { finalData: unlinkedCard, targetDocId: docId } = buildSanitizedStaffSavePayload(
    cid,
    null,
    { name: '모바일미연결', jobTitle: '사원', userId: '', accountStatus: 'unlinked', permissions: { orders: true } },
    true,
    withoutSecrets
  );
  await callFn('tenantWrite', {
    companyId: cid,
    path: `companies/${cid}/staffList/${docId}`,
    operation: 'set',
    data: unlinkedCard
  });
  const staffEmail = `m_staff_${ts}@example.test`;
  const invRes = await callFn('createStaffInvitation', {
    companyId: cid,
    staffId: docId,
    staffName: '모바일미연결',
    targetEmail: staffEmail,
    permissions: { orders: true }
  });
  assert.equal(invRes.ok, true);

  const staffCred = await createUserWithEmailAndPassword(clientAuth, staffEmail, repPass);
  await aAuth.updateUser(staffCred.user.uid, { emailVerified: true });
  await staffCred.user.getIdToken(true);
  const accRes = await callFn('acceptInvitation', { invitationId: invRes.invitationId });
  assert.equal(accRes.ok, true);

  await expectDenied(
    callFn('tenantWrite', {
      companyId: cid,
      path: `companies/${cid}/bundles/warehouses`,
      operation: 'set',
      data: { list: [] }
    })
  );
  await expectDenied(
    callFn('tenantWrite', {
      companyId: cid,
      path: `companies/${cid}/bundles/partners`,
      operation: 'set',
      data: { list: [] }
    })
  );

  // Also test unlinked staff direct connection -> connectStaffAccount with permissions
  const { finalData: unlinkedCardB, targetDocId: docIdB } = buildSanitizedStaffSavePayload(
    cid,
    null,
    { name: '모바일직접요청', jobTitle: '기사', userId: '', accountStatus: 'unlinked', permissions: { reports: true } },
    true,
    withoutSecrets
  );
  await signInWithEmailAndPassword(clientAuth, repEmail, repPass);
  await clientAuth.currentUser.getIdToken(true);
  await callFn('tenantWrite', {
    companyId: cid,
    path: `companies/${cid}/staffList/${docIdB}`,
    operation: 'set',
    data: unlinkedCardB
  });

  const staffEmailB = `m_staff_req_${ts}@example.test`;
  const staffCredB = await createUserWithEmailAndPassword(clientAuth, staffEmailB, repPass);
  await aAuth.updateUser(staffCredB.user.uid, { emailVerified: true });
  await staffCredB.user.getIdToken(true);
  const reqRes = await callFn('requestStaffConnection', { representativeEmail: repEmail });
  assert.equal(reqRes.ok, true);
  assert.equal(reqRes.status, 'pending');

  await signInWithEmailAndPassword(clientAuth, repEmail, repPass);
  await clientAuth.currentUser.getIdToken(true);
  const connRes = await callFn('connectStaffAccount', {
    companyId: cid,
    staffId: docIdB,
    applicantUid: staffCredB.user.uid,
    applicantEmail: staffEmailB,
    permissions: { reports: true }
  });
  assert.equal(connRes.ok, true);

  await signInWithEmailAndPassword(clientAuth, staffEmailB, repPass);
  await clientAuth.currentUser.getIdToken(true);
  const recCfg = await callFn('tenantRead', { companyId: cid, path: `companies/${cid}/settings/receivablesConfig` });
  assert.equal(recCfg.exists, true);
  await expectDenied(
    callFn('tenantWrite', {
      companyId: cid,
      path: `companies/${cid}/settings/inventory`,
      operation: 'set',
      data: { value: {} }
    })
  );

  // Also check re-auth to rep still works
  await signInWithEmailAndPassword(clientAuth, repEmail, repPass);
  await clientAuth.currentUser.getIdToken(true);
  const repAgain = await callFn('authSession', { companyId: cid });
  assert.equal(repAgain.authRole, 'tenant_admin');
});

test('3. Static regression & Mobile parity checks: no raw Firestore subcollection writes and save-await contracts preserved', () => {
  const operationalFiles = [
    'src/components/WarehouseRegistration.jsx',
    'src/components/WarehouseManagement.jsx',
    'src/components/PartnerManagement.jsx',
    'src/components/PartnerRegistration.jsx',
    'src/components/PartnerExcelManager.jsx',
    'src/components/StaffRegistration.jsx',
    'src/components/StaffManagement.jsx',
    'src/components/PartnerSpecialPriceManager.jsx',
    'src/components/SalesOrder.jsx',
    'src/components/PurchaseOrder.jsx',
    'src/components/SalesInvoice.jsx',
    'src/components/Quotation.jsx',
    'src/components/AccountManagement.jsx',
    'src/components/InventoryTransferExcelManager.jsx',
    'src/components/PurchaseLedgerExcelManager.jsx',
    'src/components/SalesLedgerExcelManager.jsx',
    'src/components/ScheduleList.jsx',
    'src/components/InventoryReport.jsx',
    'src/components/ReceivablesReport.jsx',
    'src/components/CashBook.jsx'
  ];

  const forbiddenWriteSubcols = /doc\s*\(\s*db\s*,\s*['"]companies['"]\s*,[^,]+,\s*['"](products|categories|warehouses|partners|specialPrices|salesOrders|purchaseOrders|quotations|salesInvoices|purchaseInvoices|inventoryTransferHistory|schedules|expenses|accounts|vehicles)['"]/;
  for (const relPath of operationalFiles) {
    const src = readFileSync(path.join(repoRoot, relPath), 'utf8');
    assert.doesNotMatch(src, /writeBatch\s*\(/, `${relPath} must not call writeBatch(db)`);
    assert.doesNotMatch(src, forbiddenWriteSubcols, `${relPath} must not target raw tenant subcollections directly`);
  }

  const whRegSrc = readFileSync(path.join(repoRoot, 'src/components/WarehouseRegistration.jsx'), 'utf8');
  assert.match(whRegSrc, /await\s+onSave\(/);
  assert.match(whRegSrc, /saved\s*===\s*true|saved\s*!==\s*true/);

  const staffRegSrc = readFileSync(path.join(repoRoot, 'src/components/StaffRegistration.jsx'), 'utf8');
  assert.doesNotMatch(staffRegSrc, /name=["']userId["'][^>]*required/);
  assert.doesNotMatch(staffRegSrc, /name=["']password["'][^>]*required/);
});
