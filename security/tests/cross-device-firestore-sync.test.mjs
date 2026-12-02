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

function createMemoryFirestoreAdapter() {
  const docs = new Map();
  const clone = (val) => (val === undefined ? undefined : JSON.parse(JSON.stringify(val)));
  const norm = (p) => String(p || '').split('/').filter(Boolean).join('/');

  return {
    _docs: docs,
    async getDocByPath(pathStr) {
      const key = norm(pathStr);
      const id = key.split('/').pop() || '';
      if (!docs.has(key)) {
        return { exists: false, id, data: undefined };
      }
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
      return items.filter(item => item.data && item.data[field] === value);
    },
    async setDocByPath(pathStr, data, merge = false) {
      const key = norm(pathStr);
      if (merge && docs.has(key)) {
        docs.set(key, { ...docs.get(key), ...clone(data) });
      } else {
        docs.set(key, clone(data));
      }
    },
    async updateDocByPath(pathStr, data) {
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

const { callAuth } = await import('../../src/auth/client.js');

test('1. Mobile tenant registration syncs via Firestore when Desktop logs in with empty localStorage', async () => {
  store.clear();
  const firestore = createMemoryFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = firestore;

  // Device A (Mobile): register a new tenant
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_mobile_owner_1',
    email: 'owner@mobilecorp.co.kr',
    emailVerified: true,
    displayName: '모바일대표'
  };

  const regRes = await callAuth('registerNewTenantDirect', {
    companyName: '모바일물류(주)',
    name: '모바일대표',
    businessNo: '123-45-67890',
    phone: '010-1111-2222'
  });
  assert.equal(regRes.status, 'active');
  assert.ok(regRes.companyId);
  assert.equal(regRes.companyName, '모바일물류(주)');

  // Verify Firestore authz and company docs were persisted
  const fsCompany = await firestore.getDocByPath(`companies/${regRes.companyId}`);
  assert.equal(fsCompany.exists, true);
  assert.equal(fsCompany.data.name, '모바일물류(주)');
  const fsAuthz = await firestore.getDocByPath(`authz/uid_mobile_owner_1/companies/${regRes.companyId}`);
  assert.equal(fsAuthz.exists, true);
  assert.equal(fsAuthz.data.role, 'tenant_admin');

  // Device B (Desktop): completely empty localStorage
  store.clear();

  const wsRes = await callAuth('getMyWorkspaces');
  assert.equal(wsRes.workspaces.length, 1);
  assert.equal(wsRes.workspaces[0].companyId, regRes.companyId);
  assert.equal(wsRes.workspaces[0].companyName, '모바일물류(주)');
  assert.equal(wsRes.workspaces[0].isTenantAdmin, true);

  // Wipe localStorage again and verify getMyRegistrationStatus recovers from Firestore directly
  store.clear();
  const statusRes = await callAuth('getMyRegistrationStatus');
  assert.equal(statusRes.status, 'approved');
  assert.equal(statusRes.companyId, regRes.companyId);
  assert.equal(statusRes.companyName, '모바일물류(주)');

  // Wipe localStorage again and verify authSession succeeds
  store.clear();
  const sessionRes = await callAuth('authSession', { companyId: regRes.companyId });
  assert.equal(sessionRes.status, 'active');
  assert.equal(sessionRes.companyId, regRes.companyId);
  assert.equal(sessionRes.companyName, '모바일물류(주)');
  assert.equal(sessionRes.isTenantAdmin, true);

  // Duplicate registration on Desktop must detect existing Firestore tenant and return alreadyExisted
  store.clear();
  const dupRes = await callAuth('registerNewTenantDirect', {
    companyName: '모바일물류(주) 중복',
    name: '모바일대표'
  });
  assert.equal(dupRes.alreadyExisted, true);
  assert.equal(dupRes.companyId, regRes.companyId);
});

test('2. Legacy Firestore company without authz doc recovers for verified owner email and blocks unauthorized users', async () => {
  store.clear();
  const firestore = createMemoryFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = firestore;

  // Seed legacy companies/{cid} and companies/no1dmkr without any authz/{uid}/companies docs
  await firestore.setDocByPath('companies/comp_legacy_mobile', {
    id: 'comp_legacy_mobile',
    name: '레거시거래처',
    companyName: '레거시거래처',
    email: 'legacy@partner.co.kr',
    representativeEmail: 'legacy@partner.co.kr',
    status: 'active',
    createdAt: '2026-11-01T00:00:00.000Z'
  });
  await firestore.setDocByPath('companies/no1dmkr', {
    id: 'no1dmkr',
    name: '동명크릴',
    email: 'attacker@evil.co.kr',
    representativeEmail: 'attacker@evil.co.kr',
    status: 'active'
  });

  // Unverified email must NOT recover by email match
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_legacy_user',
    email: 'legacy@partner.co.kr',
    emailVerified: false
  };
  const unverifiedWs = await callAuth('getMyWorkspaces');
  assert.equal(unverifiedWs.workspaces.length, 0);

  // Verified owner email recovers legacy company and backfills authz/{uid}/companies/{cid}
  store.clear();
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_legacy_user',
    email: 'legacy@partner.co.kr',
    emailVerified: true
  };
  const recoveredWs = await callAuth('getMyWorkspaces');
  assert.equal(recoveredWs.workspaces.length, 1);
  assert.equal(recoveredWs.workspaces[0].companyId, 'comp_legacy_mobile');
  assert.equal(recoveredWs.workspaces[0].companyName, '레거시거래처');

  const backfilled = await firestore.getDocByPath('authz/uid_legacy_user/companies/comp_legacy_mobile');
  assert.equal(backfilled.exists, true);
  assert.equal(backfilled.data.role, 'tenant_admin');

  // Unrelated verified user cannot recover comp_legacy_mobile and attacker cannot hijack no1dmkr
  store.clear();
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_attacker',
    email: 'attacker@evil.co.kr',
    emailVerified: true
  };
  const attackerWs = await callAuth('getMyWorkspaces');
  assert.equal(attackerWs.workspaces.length, 0);
});

test('3. tenantWrite on Device A syncs partners/products bundles cleanly to Device B via tenantRead and tenantDelete handles chunks safely', async () => {
  store.clear();
  const firestore = createMemoryFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = firestore;

  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_owner_rw',
    email: 'rw@acme.co.kr',
    emailVerified: true,
    displayName: '홍길동'
  };

  const reg = await callAuth('registerNewTenantDirect', {
    companyName: '에이씨엠이(주)',
    name: '홍길동'
  });
  const cid = reg.companyId;

  // Device A writes partners and products bundles
  await callAuth('tenantWrite', {
    companyId: cid,
    path: `companies/${cid}/bundles/partners`,
    operation: 'set',
    data: {
      list: [{ id: 'p_1', name: '테스트거래처A', companyId: cid }],
      isChunked: false,
      version: 2
    },
    merge: false
  });
  await callAuth('tenantWrite', {
    companyId: cid,
    path: `companies/${cid}/bundles/products_chunk_1`,
    operation: 'set',
    data: {
      list: [{ id: 'prod_1', name: '냉동크릴', companyId: cid }],
      version: 1
    },
    merge: false
  });

  // Device B clears localStorage and reads via tenantRead
  store.clear();
  const partnersSnap = await callAuth('tenantRead', {
    companyId: cid,
    path: `companies/${cid}/bundles/partners`
  });
  assert.equal(partnersSnap.exists, true);
  assert.equal(partnersSnap.data.list.length, 1);
  assert.equal(partnersSnap.data.list[0].name, '테스트거래처A');
  assert.equal(partnersSnap.data.list[0].companyId, cid);

  // tenantDelete deletes chunk docs but rejects non-chunk bundle deletion
  const delRes = await callAuth('tenantDelete', {
    companyId: cid,
    path: `companies/${cid}/bundles/products_chunk_1`
  });
  assert.equal(delRes.ok, true);
  const deletedChunk = await callAuth('tenantRead', {
    companyId: cid,
    path: `companies/${cid}/bundles/products_chunk_1`
  });
  assert.equal(deletedChunk.exists, false);

  await assert.rejects(
    () => callAuth('tenantDelete', {
      companyId: cid,
      path: `companies/${cid}/bundles/partners`
    }),
    (err) => err?.code === 'permission-denied'
  );
});

test('4. Cross-tenant tenantRead and tenantWrite are rejected with permission-denied', async () => {
  store.clear();
  const firestore = createMemoryFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = firestore;

  // Tenant A owner registers Company A
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_tenant_a',
    email: 'a@companya.co.kr',
    emailVerified: true
  };
  const compA = await callAuth('registerNewTenantDirect', {
    companyName: '회사A',
    name: '대표A'
  });

  // Tenant B owner registers Company B
  store.clear();
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_tenant_b',
    email: 'b@companyb.co.kr',
    emailVerified: true
  };
  const compB = await callAuth('registerNewTenantDirect', {
    companyName: '회사B',
    name: '대표B'
  });

  // User B attempts to read or write Company A data -> permission-denied
  await assert.rejects(
    () => callAuth('tenantRead', {
      companyId: compA.companyId,
      path: `companies/${compA.companyId}/bundles/partners`
    }),
    (err) => err?.code === 'permission-denied'
  );

  await assert.rejects(
    () => callAuth('tenantWrite', {
      companyId: compA.companyId,
      path: `companies/${compA.companyId}/bundles/partners`,
      operation: 'set',
      data: { list: [{ id: 'evil', companyId: compA.companyId }] }
    }),
    (err) => err?.code === 'permission-denied'
  );

  // User B can still read Company B
  const selfRead = await callAuth('tenantRead', {
    companyId: compB.companyId,
    path: `companies/${compB.companyId}/settings/systemSettings`
  });
  assert.equal(selfRead.exists, true);
});

test('5. Staff and partner invitations created on Device A can be fetched and accepted on Device B with empty localStorage', async () => {
  store.clear();
  const firestore = createMemoryFirestoreAdapter();
  globalThis.window.__testFirestoreAdapter = firestore;

  // Device A: Admin creates company, partner invitation, and staff invitation
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_admin_inv',
    email: 'admin@invcorp.co.kr',
    emailVerified: true,
    displayName: '관리자'
  };
  const reg = await callAuth('registerNewTenantDirect', {
    companyName: '초대테스트(주)',
    name: '관리자'
  });
  const cid = reg.companyId;

  const partnerInv = await callAuth('createPartnerInvitation', {
    companyId: cid,
    companyName: '초대테스트(주)',
    partnerId: 'partner_101',
    partnerName: '바이어상사',
    targetEmail: 'buyer@partner.co.kr'
  });
  assert.equal(partnerInv.ok, true);

  // Save a staffList card in localStorage on Device A so staff invite + accept updates it
  localStorage.setItem(`staffList_${cid}`, JSON.stringify([
    { id: 'staff_202', userId: 'staff_202', name: '김직원', companyId: cid }
  ]));
  const staffInv = await callAuth('createStaffInvitation', {
    companyId: cid,
    companyName: '초대테스트(주)',
    staffId: 'staff_202',
    staffName: '김직원',
    targetEmail: 'staff@invcorp.co.kr',
    permissions: { orders: true, inventory: true }
  });
  assert.equal(staffInv.ok, true);

  // Device B (Partner account, clean localStorage)
  store.clear();
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_partner_user',
    email: 'buyer@partner.co.kr',
    emailVerified: true,
    displayName: '바이어담당'
  };
  const partnerWsBefore = await callAuth('getMyWorkspaces');
  assert.equal(partnerWsBefore.workspaces.length, 0);
  assert.equal(partnerWsBefore.pendingInvitations.length, 1);
  assert.equal(partnerWsBefore.pendingInvitations[0].id, partnerInv.invitationId);

  const acceptPartnerRes = await callAuth('acceptInvitation', {
    invitationId: partnerInv.invitationId
  });
  assert.equal(acceptPartnerRes.ok, true);
  assert.equal(acceptPartnerRes.companyId, cid);
  assert.equal(acceptPartnerRes.role, 'partner');

  // After wiping localStorage again, partner session still succeeds from Firestore
  store.clear();
  const partnerWsAfter = await callAuth('getMyWorkspaces');
  assert.equal(partnerWsAfter.workspaces.length, 1);
  assert.equal(partnerWsAfter.workspaces[0].role, 'partner');
  const partnerSession = await callAuth('authSession', { companyId: cid });
  assert.equal(partnerSession.role, 'partner');
  assert.equal(partnerSession.status, 'active');

  // Device C (Staff account, clean localStorage)
  store.clear();
  globalThis.window.__mockFirebaseUser = {
    uid: 'uid_staff_user',
    email: 'staff@invcorp.co.kr',
    emailVerified: true,
    displayName: '김직원'
  };
  const staffWsBefore = await callAuth('getMyWorkspaces');
  assert.equal(staffWsBefore.pendingInvitations.length, 1);
  assert.equal(staffWsBefore.pendingInvitations[0].id, staffInv.invitationId);

  // Clear localStorage right before acceptInvitation to ensure remote fetch in acceptInvitation works too
  store.clear();
  const acceptStaffRes = await callAuth('acceptInvitation', {
    invitationId: staffInv.invitationId
  });
  assert.equal(acceptStaffRes.ok, true);
  assert.equal(acceptStaffRes.companyId, cid);
  assert.equal(acceptStaffRes.role, 'tenant_staff');

  store.clear();
  const staffSession = await callAuth('authSession', { companyId: cid });
  assert.equal(staffSession.status, 'active');
  assert.equal(staffSession.role, 'staff');
});
