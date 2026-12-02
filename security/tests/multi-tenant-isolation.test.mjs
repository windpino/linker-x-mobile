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

const { UNSCOPED_TENANT_KEYS, installStorageGuard } = await import('../../src/auth/storageGuard.js');
installStorageGuard();

const { prepareSessionScope, clearSessionScope } = await import('../../src/auth/sessionScope.js');
const { initDongmyeongSampleData, callAuth } = await import('../../src/auth/client.js');
const { filterBundleListForCompany, setLocalBundle, getLocalBundle } = await import('../../src/utils/bundleSyncManager.js');

test('1. storageGuard blocks unscoped tenant business keys while allowing company-scoped keys', () => {
  store.clear();
  for (const key of ['staffList', 'warehouses', 'companySettings', 'systemSettings']) {
    assert.ok(UNSCOPED_TENANT_KEYS.has(key), `${key} must be in UNSCOPED_TENANT_KEYS`);
    localStorage.setItem(key, JSON.stringify([{ name: '김동영' }]));
    assert.equal(localStorage.getItem(key), null, `unscoped key '${key}' must never persist`);
  }

  localStorage.setItem('staffList_comp_test', JSON.stringify([{ name: '홍길동', companyId: 'comp_test' }]));
  assert.ok(localStorage.getItem('staffList_comp_test'), 'company-scoped key must persist normally');

  // Non-tenant preferences must continue working
  localStorage.setItem('app_theme', 'dark');
  assert.equal(localStorage.getItem('app_theme'), 'dark');
});

test('2. prepareSessionScope purges unscoped and prior no1dmkr caches even when authCacheOwner is null', async () => {
  store.clear();
  // Seed legacy unscoped key directly in underlying store to simulate pre-existing dirty device storage
  store.set('staffList', JSON.stringify([{ userId: 'windpino', name: '김동영' }]));
  store.set('staffList_no1dmkr', JSON.stringify([{ userId: 'windpino', name: '김동영', companyId: 'no1dmkr' }]));
  store.set('companySettings_no1dmkr', JSON.stringify({ id: 'no1dmkr', name: '동명크릴' }));
  store.set('warehouses_default', JSON.stringify([{ id: 'wh_default', name: '기본 창고' }]));
  store.delete('authCacheOwner'); // simulate cold start / post-logout null prevOwner

  await prepareSessionScope({
    authUid: 'uid_new_user_1',
    companyId: 'comp_new_123',
    role: 'admin',
    authRole: 'tenant_admin',
    permissions: { ALL: true }
  });

  assert.equal(localStorage.getItem('staffList'), null, 'unscoped staffList must be purged');
  assert.equal(localStorage.getItem('staffList_no1dmkr'), null, 'prior no1dmkr staffList must be purged');
  assert.equal(localStorage.getItem('companySettings_no1dmkr'), null, 'prior no1dmkr companySettings must be purged');
  assert.equal(localStorage.getItem('warehouses_default'), null, 'legacy _default key must be purged');
});

test('3. Registering a new tenant after Dongmyeong Krill leaves ZERO no1dmkr staff or settings', async () => {
  store.clear();
  initDongmyeongSampleData('uid_dmkr_owner', 'windpino@naver.com', true);
  assert.equal(localStorage.getItem('staffList'), null, 'initDongmyeongSampleData must not write unscoped staffList');
  assert.equal(localStorage.getItem('warehouses'), null, 'initDongmyeongSampleData must not write unscoped warehouses');

  clearSessionScope({ purgeCache: true });

  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_fresh_tenant_999',
    email: 'fresh@newcorp.co.kr',
    displayName: '이새롬',
    emailVerified: true
  };

  const created = await callAuth('registerNewTenantDirect', {
    companyName: '신규테스트물류',
    businessNo: '220-88-12345',
    name: '이새롬',
    phone: '010-9999-8888'
  });

  assert.ok(created.companyId && created.companyId !== 'no1dmkr');
  const session = await callAuth('authSession', { companyId: created.companyId });
  await prepareSessionScope(session);

  const staff = JSON.parse(localStorage.getItem(`staffList_${created.companyId}`) || '[]');
  assert.equal(staff.length, 1);
  assert.equal(staff[0].companyId, created.companyId);
  assert.equal(staff[0].name, '이새롬');
  assert.equal(staff.some(s => s.userId === 'windpino' || s.name === '김동영' || s.companyId === 'no1dmkr'), false);

  const compSettings = JSON.parse(localStorage.getItem(`companySettings_${created.companyId}`) || '{}');
  assert.equal(compSettings.name, '신규테스트물류');
  assert.equal(localStorage.getItem('staffList_no1dmkr'), null);
  assert.equal(localStorage.getItem('staffList'), null);
});

test('4. filterBundleListForCompany blocks no1dmkr records even if companyId was overwritten or omitted', () => {
  const contaminated = [
    { id: 'u_valid', name: '박신규', companyId: 'comp_new', _docId: 'comp_new_park' },
    { id: 'u_legacy_no_cid', name: '김동영', userId: 'windpino' },
    { id: 'u_foreign', name: '김동영', companyId: 'no1dmkr', _docId: 'no1dmkr_windpino' },
    { id: 'u_hijacked_doc', name: '김동영', companyId: 'comp_new', _docId: 'no1dmkr_windpino' },
    { id: 'rep_no1dmkr_windpino', name: '김동영', companyId: 'comp_new', userId: 'windpino', email: 'windpino@naver.com' },
    { id: 'u_windpino_email', name: '김동영', companyId: 'comp_new', userId: 'windpino', linkedEmail: 'windpino@naver.com' }
  ];

  const clean = filterBundleListForCompany('comp_new', 'staffList', contaminated);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].id, 'u_valid');

  setLocalBundle('comp_new', 'staffList', contaminated, 10);
  const storedClean = getLocalBundle('comp_new', 'staffList');
  assert.equal(storedClean.length, 1);
  assert.equal(storedClean[0].id, 'u_valid');
});

test('5. Static regression check: zero forbidden fallbacks, unscoped staffList, or persistentLocalCache in business source', () => {
  const srcDir = path.join(repoRoot, 'src');
  const walk = (dir, out = []) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', '.git', 'build'].includes(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, out);
      else if (/\.(js|jsx|ts|tsx|mjs)$/.test(ent.name)) out.push(full);
    }
    return out;
  };

  const allowNo1Fallback = new Set([
    path.normalize('auth/MembershipAdmin.jsx'),
    path.normalize('components/SuperAdmin.jsx')
  ]);

  for (const file of walk(srcDir)) {
    const rel = path.normalize(path.relative(srcDir, file));
    const content = fs.readFileSync(file, 'utf8');

    assert.equal(/persistentLocalCache/.test(content), false, `${rel} must not use persistentLocalCache`);
    assert.equal(
      /localStorage\.(getItem|setItem)\(\s*['"]staffList['"]/.test(content),
      false,
      `${rel} must not access unscoped 'staffList' in localStorage`
    );
    if (!allowNo1Fallback.has(rel)) {
      assert.equal(
        /\|\|\s*['"]no1dmkr['"]/.test(content),
        false,
        `${rel} must not fall back to 'no1dmkr'`
      );
    }
  }
});
