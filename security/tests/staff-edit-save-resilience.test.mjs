import test from 'node:test';
import assert from 'node:assert/strict';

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

function assertNoUndefinedOrSecrets(value, path = '$') {
  if (value === undefined) {
    throw new Error(`Unsupported field value: undefined at ${path}`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoUndefinedOrSecrets(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (/password|passwd|^pwd$|token|credential/i.test(k)) {
        throw new Error(`Forbidden secret key ${k} at ${path}`);
      }
      assertNoUndefinedOrSecrets(v, `${path}.${k}`);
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
const { publicBusiness, canReadCollection, canWriteCollection } = await import('../../functions/tenantPolicy.js');
const {
  resolveStaffTargetDocId,
  buildSanitizedStaffSavePayload,
  isStaffSyncFallbackAllowedError
} = await import('../../src/utils/tenantAdminUtils.js');
const { callAuth, isCompanyAccessRevocationError } = await import('../../src/auth/client.js');
const { prepareSessionScope, clearSessionScope } = await import('../../src/auth/sessionScope.js');
const { saveBundle } = await import('../../src/utils/bundleSyncManager.js');

test('1. withoutSecrets and publicBusiness strip undefined values and secret keys while keeping falsy primitives', () => {
  const noisy = {
    name: '김직원',
    password: '',
    token: 'secret-token',
    accountStatus: undefined,
    membershipStatus: undefined,
    resigned: false,
    sequence: 0,
    memo: '',
    linkedUid: null,
    permissions: {
      orders: true,
      reports: false,
      staleFlag: undefined
    },
    items: ['ok', undefined, { label: 'a', passwd: '123', opt: undefined }]
  };

  const sanitized = withoutSecrets(noisy);
  assert.equal('password' in sanitized, false);
  assert.equal('token' in sanitized, false);
  assert.equal('accountStatus' in sanitized, false);
  assert.equal('membershipStatus' in sanitized, false);
  assert.equal('staleFlag' in sanitized.permissions, false);
  assert.equal(sanitized.resigned, false);
  assert.equal(sanitized.sequence, 0);
  assert.equal(sanitized.memo, '');
  assert.equal(sanitized.linkedUid, null);
  assert.deepEqual(sanitized.items, ['ok', { label: 'a' }]);

  const proj = publicBusiness(noisy);
  assertNoUndefinedOrSecrets(proj);
  assert.equal(proj.name, '김직원');
  assert.equal(proj.resigned, false);
  assert.equal(proj.sequence, 0);
  assert.deepEqual(proj.items, ['ok', { label: 'a' }]);
});

test('2. resolveStaffTargetDocId preserves representative UID and string doc IDs without duplicating docs', () => {
  assert.equal(
    resolveStaffTargetDocId('comp_1', { id: 'uid_rep_1', _docId: 'comp_1_owner', linkedUid: 'uid_rep_1', userId: 'owner' }, { userId: 'owner' }, false),
    'comp_1_owner'
  );
  assert.equal(
    resolveStaffTargetDocId('comp_1', { id: 'uid_rep_1', linkedUid: 'uid_rep_1', userId: 'owner' }, { userId: 'owner' }, false),
    'uid_rep_1'
  );
  assert.equal(
    resolveStaffTargetDocId('comp_1', { id: 'comp_1_kim', userId: 'kim' }, { userId: 'kim_renamed' }, false),
    'comp_1_kim'
  );
  assert.equal(
    resolveStaffTargetDocId('comp_1', null, { userId: 'park' }, true),
    'comp_1_park'
  );
});

test('3. buildSanitizedStaffSavePayload preserves edited fields and strips password and undefined fields', () => {
  const editingStaff = {
    id: 'uid_rep_1',
    userId: 'owner',
    name: '김대표',
    linkedUid: 'uid_rep_1',
    accountStatus: 'linked',
    membershipStatus: undefined,
    jobTitle: '대표',
    companyId: 'comp_1'
  };
  const staffData = {
    name: '김대표(수정)',
    userId: 'owner',
    password: '',
    phone: '010-9999-8888',
    zone: undefined
  };

  const { finalData, targetDocId, trimmedUserId } = buildSanitizedStaffSavePayload(
    'comp_1',
    editingStaff,
    staffData,
    false,
    withoutSecrets
  );

  assert.equal(targetDocId, 'uid_rep_1');
  assert.equal(trimmedUserId, 'owner');
  assert.equal(finalData.name, '김대표(수정)');
  assert.equal(finalData.phone, '010-9999-8888');
  assert.equal(finalData.id, 'uid_rep_1');
  assert.equal(finalData._docId, 'uid_rep_1');
  assert.equal(finalData.companyId, 'comp_1');
  assert.equal('password' in finalData, false);
  assert.equal('membershipStatus' in finalData, false);
  assert.equal('zone' in finalData, false);
  assertNoUndefinedOrSecrets(finalData);
});

test('4. saveBundle and tenantWrite succeed with strict Firestore adapter when editing staff with undefined/password noise', async () => {
  store.clear();
  clearSessionScope();
  const strictFirestore = createStrictFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = strictFirestore;
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_owner_strict',
    email: 'owner@strict.co.kr',
    emailVerified: true,
    displayName: '엄격대표'
  };

  const reg = await callAuth('registerNewTenantDirect', {
    companyName: '엄격테스트(주)',
    name: '엄격대표'
  });
  const cid = reg.companyId;
  const session = await callAuth('authSession', { companyId: cid });
  await prepareSessionScope(session);

  try {
    const edited = buildSanitizedStaffSavePayload(
      cid,
      {
        id: 'uid_owner_strict',
        userId: 'owner',
        name: '엄격대표',
        linkedUid: 'uid_owner_strict',
        membershipStatus: undefined,
        password: ''
      },
      {
        userId: 'owner',
        name: '박수정',
        phone: '010-1234-5678',
        password: '',
        optionalNote: undefined
      },
      false,
      withoutSecrets
    );

    const noisyList = [
      { ...edited.finalData, password: '', tempUndef: undefined },
      {
        id: 1700000001,
        userId: 'staff1',
        name: '이사원',
        companyId: cid,
        password: 'stale-pw-must-be-stripped',
        accountStatus: undefined
      }
    ];

    await saveBundle(cid, 'staffList', noisyList);

    const savedBundle = await callAuth('tenantRead', {
      companyId: cid,
      path: `companies/${cid}/bundles/staffList`
    });
    assert.equal(savedBundle.exists, true);
    assert.equal(savedBundle.data.list.length, 2);
    assert.equal(savedBundle.data.list[0].name, '박수정');
    assert.equal(savedBundle.data.list[1].name, '이사원');
    assertNoUndefinedOrSecrets(savedBundle.data.list);

    const localCached = JSON.parse(localStorage.getItem(`staffList_${cid}`));
    assert.equal(localCached.length, 2);
    assert.equal('password' in localCached[0], false);
    assert.equal('password' in localCached[1], false);
  } finally {
    clearSessionScope();
  }
});

test('5. isCompanyAccessRevocationError separates field/bundle denials from real membership revocation', () => {
  assert.equal(
    isCompanyAccessRevocationError('tenantWrite', 'functions/permission-denied', '기존 계정 식별자를 변경할 수 없습니다.'),
    false
  );
  assert.equal(
    isCompanyAccessRevocationError('tenantWrite', 'functions/permission-denied', '해당 번들 권한이 없습니다.'),
    false
  );
  assert.equal(
    isCompanyAccessRevocationError('tenantWrite', 'functions/permission-denied', '허용되지 않은 동기화 항목입니다.'),
    false
  );
  assert.equal(
    isCompanyAccessRevocationError('tenantWrite', 'functions/permission-denied', '승인 상태가 변경됐습니다.'),
    true
  );
  assert.equal(
    isCompanyAccessRevocationError('tenantWrite', 'functions/permission-denied', '승인된 회사 구성원만 접근할 수 있습니다.'),
    true
  );
  assert.equal(
    isCompanyAccessRevocationError('tenantWrite', 'functions/unauthenticated', '로그인이 필요합니다.'),
    true
  );
  assert.equal(
    isCompanyAccessRevocationError('getCompanySeatSummary', 'functions/permission-denied', 'anything'),
    false
  );
});

test('6. callAuth tenantWrite fallback uses matching active sessionScope when dev_memberships is empty and blocks cross-tenant writes', async () => {
  store.clear();
  clearSessionScope();
  const strictFirestore = createStrictFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = strictFirestore;

  const ownerUid = 'uid_server_auth_owner';
  const cid = 'comp_session_scope_1';
  globalThis.window.__mockFirebaseUser = {
    uid: ownerUid,
    email: 'owner@scope.co.kr',
    emailVerified: true
  };

  try {
    await prepareSessionScope({
      authUid: ownerUid,
      companyId: cid,
      role: 'admin',
      authRole: 'tenant_admin',
      status: 'active',
      isCompanyAdmin: true,
      permissions: { ALL: true }
    });
    assert.equal(localStorage.getItem('dev_memberships'), null);

    const writeRes = await callAuth('tenantWrite', {
      companyId: cid,
      path: `companies/${cid}/bundles/staffList`,
      operation: 'set',
      data: {
        list: [{ id: ownerUid, userId: 'owner', name: '변경이름', companyId: cid }],
        version: 2
      }
    });
    assert.equal(writeRes.ok, true);

    await assert.rejects(
      () => callAuth('tenantWrite', {
        companyId: 'comp_other_tenant',
        path: 'companies/comp_other_tenant/bundles/staffList',
        operation: 'set',
        data: { list: [] }
      }),
      (err) => err?.code === 'permission-denied'
    );

    const supportScope = {
      status: 'active',
      isPlatformAdmin: true,
      isPlatformSupportMode: true
    };
    assert.equal(canReadCollection(supportScope, 'staffList'), true);
    assert.equal(canWriteCollection(supportScope, 'staffList'), true);
  } finally {
    clearSessionScope();
  }
});

test('7. isStaffSyncFallbackAllowedError allows transport/rules fallback while blocking policy denials', () => {
  assert.equal(isStaffSyncFallbackAllowedError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }), true);
  assert.equal(isStaffSyncFallbackAllowedError({ code: 'functions/not-found', message: '404 Not Found' }), true);
  assert.equal(isStaffSyncFallbackAllowedError({ code: 'functions/internal', message: 'internal' }), true);
  assert.equal(isStaffSyncFallbackAllowedError(new Error('Unsupported field value: undefined')), true);
  assert.equal(isStaffSyncFallbackAllowedError(new Error('Firestore 연결이 초기화되지 않았습니다.')), true);

  assert.equal(isStaffSyncFallbackAllowedError(new Error('해당 번들 쓰기 권한이 없습니다.')), false);
  assert.equal(isStaffSyncFallbackAllowedError({ code: 'functions/permission-denied', message: '승인 상태가 변경됐습니다.' }), false);
  assert.equal(isStaffSyncFallbackAllowedError({ code: 'functions/permission-denied', message: '승인된 회사 구성원만 접근할 수 있습니다.' }), false);
  assert.equal(isStaffSyncFallbackAllowedError(new Error('해당 회사 데이터에 접근할 권한이 없습니다.')), false);
});
