import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

const store = new Map();
function MockStorage() {}
MockStorage.prototype.getItem = function (k) {
  return store.has(String(k)) ? store.get(String(k)) : null;
};
MockStorage.prototype.setItem = function (k, v) {
  store.set(String(k), String(v));
};
MockStorage.prototype.removeItem = function (k) {
  store.delete(String(k));
};
MockStorage.prototype.clear = function () {
  store.clear();
};
MockStorage.prototype.key = function (i) {
  return Array.from(store.keys())[i] || null;
};
Object.defineProperty(MockStorage.prototype, 'length', {
  get() {
    return store.size;
  }
});

globalThis.Storage = MockStorage;
globalThis.window = globalThis;
globalThis.localStorage = new MockStorage();

function assertNoUndefinedOrSecrets(value, pathStr = '$') {
  if (value === undefined) {
    throw new Error(`Unsupported field value: undefined at ${pathStr}`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoUndefinedOrSecrets(item, `${pathStr}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (/password|passwd|^pwd$|token|credential/i.test(k)) {
        throw new Error(`Forbidden secret key ${k} at ${pathStr}`);
      }
      assertNoUndefinedOrSecrets(v, `${pathStr}.${k}`);
    }
  }
}

function createStrictFirestoreAdapter() {
  const docs = new Map();
  const clone = (val) => (val === undefined ? undefined : JSON.parse(JSON.stringify(val)));
  const norm = (p) => String(p || '').split('/').filter(Boolean).join('/');

  return {
    _docs: docs,
    async getDocByPath(pathStr) {
      const key = norm(pathStr);
      const id = key.split('/').pop() || '';
      if (!docs.has(key)) return { exists: false, id, data: undefined };
      return { exists: true, id, data: clone(docs.get(key)) };
    },
    async getCollectionByPath(colPath) {
      const prefix = `${norm(colPath)}/`;
      const depth = prefix.split('/').filter(Boolean).length + 1;
      const results = [];
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(prefix) && k.split('/').filter(Boolean).length === depth) {
          results.push({ id: k.slice(prefix.length), data: clone(v) });
        }
      }
      return results;
    },
    async queryCollectionByField(colPath, field, value) {
      const items = await this.getCollectionByPath(colPath);
      return items.filter((item) => item.data && item.data[field] === value);
    },
    async setDocByPath(pathStr, data, merge = false) {
      assertNoUndefinedOrSecrets(data, pathStr);
      const key = norm(pathStr);
      if (merge && docs.has(key)) {
        docs.set(key, { ...docs.get(key), ...clone(data) });
      } else {
        docs.set(key, clone(data));
      }
    },
    async updateDocByPath(pathStr, data) {
      assertNoUndefinedOrSecrets(data, pathStr);
      const key = norm(pathStr);
      if (!docs.has(key)) {
        const err = new Error(`Document not found: ${key}`);
        err.code = 'not-found';
        throw err;
      }
      docs.set(key, { ...docs.get(key), ...clone(data) });
    },
    async deleteDocByPath(pathStr) {
      docs.delete(norm(pathStr));
    }
  };
}

const { withoutSecrets } = await import('../../src/auth/sanitize.js');
const { callAuth } = await import('../../src/auth/client.js');
const {
  prepareSessionScope,
  clearSessionScope,
  canWriteBundle
} = await import('../../src/auth/sessionScope.js');
const {
  saveBundle,
  setLocalBundle,
  filterBundleListForCompany
} = await import('../../src/utils/bundleSyncManager.js');
const {
  hasProductWritePermission,
  buildSanitizedProductSavePayload,
  upsertProductInList,
  persistProductsCollection,
  persistCategoriesCollection
} = await import('../../src/utils/productSaveUtils.js');

test('1. hasProductWritePermission allows representative, super_admin, and catalog-permitted staff while denying unauthorized staff/partners', () => {
  assert.equal(
    hasProductWritePermission({ authRole: 'tenant_admin', companyId: 'comp_1', role: 'admin', isRepresentative: true }, 'comp_1', canWriteBundle, 'products'),
    true
  );
  assert.equal(
    hasProductWritePermission({ role: 'tenant_admin', companyId: 'comp_1', isCompanyAdmin: true }, 'comp_1', null, 'categories'),
    true
  );
  assert.equal(
    hasProductWritePermission({ role: 'super_admin', companyId: 'comp_1' }, 'comp_1', null, 'products'),
    true
  );
  assert.equal(
    hasProductWritePermission({ role: 'staff', authRole: 'tenant_staff', companyId: 'comp_1' }, 'comp_1', (_cid, _col) => true, 'products'),
    true
  );
  assert.equal(
    hasProductWritePermission({ role: 'staff', authRole: 'tenant_staff', companyId: 'comp_1', permissions: { orders: true } }, 'comp_1', (_cid, _col) => false, 'products'),
    false
  );
  assert.equal(
    hasProductWritePermission({ role: 'partner', authRole: 'partner', companyId: 'comp_1' }, 'comp_1', null, 'products'),
    false
  );
});

test('2. buildSanitizedProductSavePayload and upsertProductInList handle create, edit, forceNew=true, and strip undefined/secrets', () => {
  const created = buildSanitizedProductSavePayload(
    'comp_p1',
    null,
    { name: '신규사과', salesPrice: 12000, tempUndef: undefined, password: 'secret' },
    false,
    withoutSecrets
  );
  assert.equal(created.isCreatingNew, true);
  assert.equal(created.finalData.name, '신규사과');
  assert.equal(created.finalData.companyId, 'comp_p1');
  assert.equal('tempUndef' in created.finalData, false);
  assert.equal('password' in created.finalData, false);

  const listAfterCreate = upsertProductInList('comp_p1', [], created.finalData, created.isCreatingNew, filterBundleListForCompany, withoutSecrets);
  assert.equal(listAfterCreate.length, 1);

  const edited = buildSanitizedProductSavePayload(
    'comp_p1',
    created.finalData,
    { ...created.finalData, name: '수정사과', salesPrice: 15000 },
    false,
    withoutSecrets
  );
  assert.equal(edited.isCreatingNew, false);
  assert.equal(edited.productId, created.productId);
  const listAfterEdit = upsertProductInList('comp_p1', listAfterCreate, edited.finalData, edited.isCreatingNew, filterBundleListForCompany, withoutSecrets);
  assert.equal(listAfterEdit.length, 1);
  assert.equal(listAfterEdit[0].name, '수정사과');

  const origDateNow = Date.now;
  Date.now = () => Number(created.finalData.id) + 100;
  try {
    const cloned = buildSanitizedProductSavePayload(
      'comp_p1',
      listAfterEdit[0],
      { ...listAfterEdit[0], expirationDate: '2027-12-31' },
      true,
      withoutSecrets
    );
    assert.equal(cloned.isCreatingNew, true);
    assert.notEqual(cloned.productId, String(listAfterEdit[0].id));
    const listAfterClone = upsertProductInList('comp_p1', listAfterEdit, cloned.finalData, cloned.isCreatingNew, filterBundleListForCompany, withoutSecrets);
    assert.equal(listAfterClone.length, 2);
  } finally {
    Date.now = origDateNow;
  }
});

test('3. Representative product save updates UI state, writes bundles/products via tenantWrite with zero permission errors, and survives logout/re-login', async () => {
  store.clear();
  clearSessionScope();
  const strictFirestore = createStrictFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = strictFirestore;
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_rep_product_1',
    email: 'owner@prod.co.kr',
    emailVerified: true,
    displayName: '품목대표'
  };

  const reg = await callAuth('registerNewTenantDirect', {
    companyName: '품목테스트상사',
    name: '품목대표'
  });
  const cid = reg.companyId;
  const session = await callAuth('authSession', { companyId: cid });
  await prepareSessionScope(session);

  try {
    let uiProducts = [];
    const setProducts = (next) => {
      uiProducts = next;
    };

    const { finalData, isCreatingNew } = buildSanitizedProductSavePayload(
      cid,
      null,
      { name: '특등급 크릴', abbreviation: '크릴', salesPrice: 35000, extraUndef: undefined },
      false,
      withoutSecrets
    );
    const nextProducts = upsertProductInList(cid, uiProducts, finalData, isCreatingNew, filterBundleListForCompany, withoutSecrets);

    const res = await persistProductsCollection({
      companyId: cid,
      nextProducts,
      setProducts,
      currentUser: session,
      saveBundleFn: saveBundle,
      setLocalBundleFn: setLocalBundle,
      canWriteBundleFn: canWriteBundle,
      prepareSessionScopeFn: prepareSessionScope,
      filterFn: filterBundleListForCompany,
      sanitizer: withoutSecrets
    });

    assert.equal(res.ok, true);
    assert.equal(res.syncedRemotely, true);
    assert.equal(uiProducts.length, 1);
    assert.equal(uiProducts[0].name, '특등급 크릴');

    clearSessionScope({ purgeCache: true });
    const session2 = await callAuth('authSession', { companyId: cid });
    await prepareSessionScope(session2);
    const remoteBundle = await callAuth('tenantRead', {
      companyId: cid,
      path: `companies/${cid}/bundles/products`
    });
    assert.equal(remoteBundle.exists, true);
    assert.equal(remoteBundle.data.list.length, 1);
    assert.equal(remoteBundle.data.list[0].name, '특등급 크릴');
  } finally {
    clearSessionScope();
  }
});

test('4. persistProductsCollection recovers missing sessionScope for active representative and blocks cross-company writes', async () => {
  store.clear();
  clearSessionScope();
  const strictFirestore = createStrictFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = strictFirestore;
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_rep_recover',
    email: 'recover@prod.co.kr',
    emailVerified: true,
    displayName: '복구대표'
  };

  const reg = await callAuth('registerNewTenantDirect', {
    companyName: '복구상사',
    name: '복구대표'
  });
  const cid = reg.companyId;
  const session = await callAuth('authSession', { companyId: cid });
  clearSessionScope({ purgeCache: true });
  localStorage.removeItem('currentUser');

  try {
    let uiProducts = [];
    const res = await persistProductsCollection({
      companyId: cid,
      nextProducts: [{ id: 101, name: '복구품목', companyId: cid }],
      setProducts: (next) => { uiProducts = next; },
      currentUser: session,
      saveBundleFn: saveBundle,
      setLocalBundleFn: setLocalBundle,
      canWriteBundleFn: canWriteBundle,
      prepareSessionScopeFn: prepareSessionScope,
      filterFn: filterBundleListForCompany,
      sanitizer: withoutSecrets
    });
    assert.equal(res.ok, true);
    assert.equal(res.syncedRemotely, true);
    assert.equal(uiProducts.length, 1);

    await assert.rejects(
      () => persistProductsCollection({
        companyId: 'comp_other_tenant',
        nextProducts: [{ id: 102, name: '타사품목', companyId: 'comp_other_tenant' }],
        setProducts: () => {},
        currentUser: session,
        saveBundleFn: saveBundle,
        setLocalBundleFn: setLocalBundle,
        canWriteBundleFn: canWriteBundle,
        prepareSessionScopeFn: prepareSessionScope,
        filterFn: filterBundleListForCompany,
        sanitizer: withoutSecrets
      }),
      /쓰기 권한이 없습니다/
    );
  } finally {
    clearSessionScope();
  }
});

test('5. persistCategoriesCollection persists category additions cleanly via tenantWrite', async () => {
  store.clear();
  clearSessionScope();
  const strictFirestore = createStrictFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = strictFirestore;
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_rep_cat',
    email: 'cat@prod.co.kr',
    emailVerified: true,
    displayName: '카테고리대표'
  };

  const reg = await callAuth('registerNewTenantDirect', {
    companyName: '카테고리상사',
    name: '카테고리대표'
  });
  const cid = reg.companyId;
  const session = await callAuth('authSession', { companyId: cid });
  await prepareSessionScope(session);

  try {
    let uiCats = [];
    const res = await persistCategoriesCollection({
      companyId: cid,
      nextCategories: [{ id: 1, name: '냉동수산', level: 1, parentId: null, order: 0, companyId: cid }],
      setCategories: (next) => { uiCats = next; },
      currentUser: session,
      saveBundleFn: saveBundle,
      setLocalBundleFn: setLocalBundle,
      canWriteBundleFn: canWriteBundle,
      prepareSessionScopeFn: prepareSessionScope,
      filterFn: filterBundleListForCompany,
      sanitizer: withoutSecrets
    });
    assert.equal(res.ok, true);
    assert.equal(res.syncedRemotely, true);
    assert.equal(uiCats.length, 1);

    const catBundle = await callAuth('tenantRead', {
      companyId: cid,
      path: `companies/${cid}/bundles/categories`
    });
    assert.equal(catBundle.exists, true);
    assert.equal(catBundle.data.list[0].name, '냉동수산');
  } finally {
    clearSessionScope();
  }
});

test('6. Static regression scan: zero direct client Firestore subcollection writes to products or categories remain', () => {
  const filesToCheck = [
    'src/components/ProductManagement.jsx',
    'src/components/ProductCategoryModal.jsx',
    'src/components/ProductExcelManager.jsx',
    'src/components/WarehouseInitialStockModal.jsx',
    'src/components/InventoryReport.jsx',
    'src/App.jsx'
  ];

  const directWriteRegex = /doc\s*\(\s*db\s*,\s*['"]companies['"]\s*,[^,]+,\s*['"](products|categories)['"]/;
  const directGetDocsCatsRegex = /getDocs\s*\(\s*collection\s*\(\s*db\s*,\s*['"]companies['"]\s*,[^,]+,\s*['"]categories['"]/;

  for (const relPath of filesToCheck) {
    const src = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
    assert.doesNotMatch(src, directWriteRegex, `${relPath} must not access companies/{cid}/products or categories directly via raw Firestore`);
    assert.doesNotMatch(src, directGetDocsCatsRegex, `${relPath} must not read companies/{cid}/categories directly via raw Firestore`);
  }
});
