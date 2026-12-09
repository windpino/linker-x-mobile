import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where
} from 'firebase/firestore';
import { db } from '../firebase.js';
import { canReadCollection, canWriteCollection, hasCapability, publicBusiness } from '../../functions/tenantPolicy.js';

const SAFE_SETTINGS = new Set([
  'systemSettings',
  'staffZones',
  'staffJobTitles',
  'recentActivity',
  'favoriteMenus',
  'dashboardConfig',
  'licenseData',
  'inventory',
  'physicalInventory',
  'cashBookData',
  'receivablesConfig',
  'payablesConfig'
]);

export function getFirestoreAdapter() {
  if (typeof window !== 'undefined' && window.__testFirestoreAdapter) {
    return window.__testFirestoreAdapter;
  }
  if (typeof window !== 'undefined' && window.__mockFirebaseUser) {
    return null;
  }
  if (!db || typeof db !== 'object' || typeof db.type !== 'string') {
    return null;
  }
  const makeRef = (pathStr) => {
    const parts = String(pathStr || '').split('/').filter(Boolean);
    return doc(db, ...parts);
  };
  const makeCol = (pathStr) => {
    const parts = String(pathStr || '').split('/').filter(Boolean);
    return collection(db, ...parts);
  };
  return {
    async getDocByPath(pathStr) {
      const snap = await getDoc(makeRef(pathStr));
      return {
        exists: snap.exists(),
        id: snap.id,
        data: snap.exists() ? snap.data() : undefined
      };
    },
    async getCollectionByPath(pathStr) {
      const snap = await getDocs(makeCol(pathStr));
      return snap.docs.map(d => ({ id: d.id, data: d.data() }));
    },
    async queryCollectionByField(colPath, field, value) {
      const q = query(makeCol(colPath), where(field, '==', value));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, data: d.data() }));
    },
    async setDocByPath(pathStr, data, merge = false) {
      await setDoc(makeRef(pathStr), data, merge ? { merge: true } : {});
    },
    async updateDocByPath(pathStr, data) {
      await updateDoc(makeRef(pathStr), data);
    },
    async deleteDocByPath(pathStr) {
      await deleteDoc(makeRef(pathStr));
    }
  };
}

function isAdminMembership(m) {
  return Boolean(
    m &&
    m.status === 'active' &&
    (m.role === 'tenant_admin' || m.role === 'admin' || m.authRole === 'tenant_admin' || m.isCompanyAdmin === true || m.isMasterAdmin === true)
  );
}

function stripForbiddenRootFields(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const copy = { ...obj };
  delete copy.role;
  delete copy.authRole;
  delete copy.permissions;
  delete copy.isPlatformAdmin;
  delete copy.isPlatformStaff;
  return copy;
}

export async function saveTenantBootstrapToFirestore({
  uid,
  email,
  companyId,
  companyData,
  membershipData,
  repStaff,
  defaultWarehouse,
  systemSettings
}) {
  const adapter = getFirestoreAdapter();
  if (!adapter || !uid || !companyId) return { ok: false, skipped: true };

  const cleanEmail = String(email || '').toLowerCase().trim();
  const nowIso = new Date().toISOString();

  const tasks = [
    adapter.setDocByPath(
      `companies/${companyId}`,
      {
        ...companyData,
        id: companyId,
        ownerUid: uid,
        email: cleanEmail,
        representativeEmail: cleanEmail,
        status: 'active',
        updatedAt: nowIso
      },
      true
    ),
    adapter.setDocByPath(
      `authz/${uid}/companies/${companyId}`,
      {
        ...membershipData,
        uid,
        email: cleanEmail,
        companyId,
        status: 'active',
        updatedAt: nowIso
      },
      true
    )
  ];

  if (systemSettings) {
    tasks.push(
      adapter.setDocByPath(
        `companies/${companyId}/settings/systemSettings`,
        { value: systemSettings, companyId, updatedAt: nowIso },
        true
      )
    );
  }

  const syncStatePatch = {};
  if (repStaff) {
    const cleanRep = { ...repStaff, companyId };
    tasks.push(
      adapter.setDocByPath(`companies/${companyId}/staffList/${cleanRep.id}`, cleanRep, true),
      adapter.setDocByPath(
        `companies/${companyId}/bundles/staffList`,
        { list: [cleanRep], isChunked: false, isReset: false, version: 1, updatedAt: nowIso },
        true
      )
    );
    syncStatePatch.staffList = { version: 1, updatedAt: nowIso, isReset: false };
  }

  if (defaultWarehouse) {
    const cleanWh = { ...defaultWarehouse, companyId };
    tasks.push(
      adapter.setDocByPath(`companies/${companyId}/warehouses/wh_default`, cleanWh, true),
      adapter.setDocByPath(
        `companies/${companyId}/bundles/warehouses`,
        { list: [cleanWh], isChunked: false, isReset: false, version: 1, updatedAt: nowIso },
        true
      )
    );
    syncStatePatch.warehouses = { version: 1, updatedAt: nowIso, isReset: false };
  }

  if (Object.keys(syncStatePatch).length > 0) {
    tasks.push(adapter.setDocByPath(`companies/${companyId}/metadata/syncState`, syncStatePatch, true));
  }

  await Promise.allSettled(tasks);
  return { ok: true };
}

export async function saveMembershipToFirestore(uid, companyId, membership) {
  const adapter = getFirestoreAdapter();
  if (!adapter || !uid || !companyId || !membership) return { ok: false, skipped: true };
  await adapter.setDocByPath(
    `authz/${uid}/companies/${companyId}`,
    { ...membership, uid, companyId, updatedAt: new Date().toISOString() },
    true
  );
  return { ok: true };
}

export async function syncUserWorkspacesFromFirestore(currentUser, deletedIds = []) {
  const adapter = getFirestoreAdapter();
  if (!adapter || !currentUser?.uid) {
    return { memberships: [], companies: [] };
  }

  const uid = currentUser.uid;
  const rawEmail = String(currentUser.email || '').trim();
  const cleanEmail = rawEmail.toLowerCase();
  const deletedSet = new Set(Array.isArray(deletedIds) ? deletedIds : []);

  const membershipMap = new Map();
  const companyMap = new Map();

  // A. Direct membership records in authz/{uid}/companies
  try {
    const authzDocs = await adapter.getCollectionByPath(`authz/${uid}/companies`);
    for (const d of authzDocs || []) {
      const m = d.data || {};
      const cid = m.companyId || d.id;
      if (!cid || m.status !== 'active' || deletedSet.has(cid)) continue;

      let comp = null;
      try {
        const compSnap = await adapter.getDocByPath(`companies/${cid}`);
        if (compSnap?.exists) {
          comp = { id: cid, ...compSnap.data };
        }
      } catch {}

      if (comp && comp.status === 'deleted') continue;
      membershipMap.set(cid, { ...m, uid, companyId: cid });
      if (comp) companyMap.set(cid, comp);
    }
  } catch (err) {
    console.warn('[firestoreAuthStore] authz read warning:', err?.message || err);
  }

  // B. Backward-compatible recovery for tenants registered before authz/{uid}/companies existed
  try {
    const queryResults = [];
    const seenQueryCids = new Set();
    const runQuery = async (field, val) => {
      if (!val) return;
      try {
        const rows = await adapter.queryCollectionByField('companies', field, val);
        for (const r of rows || []) {
          const comp = { id: r.id, ...(r.data || {}) };
          if (comp.id && !seenQueryCids.has(comp.id)) {
            seenQueryCids.add(comp.id);
            queryResults.push(comp);
          }
        }
      } catch {}
    };

    await runQuery('ownerUid', uid);
    if (currentUser.emailVerified === true && cleanEmail) {
      await runQuery('email', cleanEmail);
      await runQuery('representativeEmail', cleanEmail);
      if (rawEmail && rawEmail !== cleanEmail) {
        await runQuery('email', rawEmail);
      }
    }

    const repUserId = cleanEmail && cleanEmail.includes('@') ? cleanEmail.split('@')[0] : uid.slice(0, 8);
    const fullPerms = {
      ALL: true,
      orders: true,
      loading: true,
      delivery: true,
      invoices: true,
      inventory: true,
      catalog: true,
      reports: true
    };

    for (const comp of queryResults) {
      const cid = comp.id;
      if (!cid || cid === 'linker_x_hq' || comp.status === 'deleted' || deletedSet.has(cid)) continue;
      if (cid === 'no1dmkr' && cleanEmail !== 'windpino@naver.com') continue;
      if (comp.ownerUid && comp.ownerUid !== uid) continue;

      companyMap.set(cid, comp);
      if (!membershipMap.has(cid)) {
        const recoveredMem = {
          uid,
          email: cleanEmail,
          companyId: cid,
          companyName: comp.name || comp.companyName || cid,
          legacyId: uid,
          userId: repUserId,
          role: 'tenant_admin',
          status: 'active',
          permissions: fullPerms,
          approvedBy: uid,
          approvedAt: comp.createdAt || new Date().toISOString()
        };
        membershipMap.set(cid, recoveredMem);
        adapter.setDocByPath(`authz/${uid}/companies/${cid}`, recoveredMem, true).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[firestoreAuthStore] company recovery warning:', err?.message || err);
  }

  // C. Hydrate localStorage dev_memberships and dev_companies scoped to synced records
  if (typeof localStorage !== 'undefined') {
    try {
      const storedMemberships = JSON.parse(localStorage.getItem('dev_memberships') || '{}');
      let memChanged = false;
      for (const [cid, mem] of membershipMap.entries()) {
        const key = `${uid}_${cid}`;
        const existing = storedMemberships[key];
        if (!existing || existing.status !== mem.status || existing.role !== mem.role) {
          storedMemberships[key] = { ...(existing || {}), ...mem };
          memChanged = true;
        }
      }
      if (memChanged || membershipMap.size > 0) {
        localStorage.setItem('dev_memberships', JSON.stringify(storedMemberships));
      }
    } catch {}

    try {
      if (companyMap.size > 0) {
        const storedCompanies = JSON.parse(localStorage.getItem('dev_companies') || '[]');
        let compChanged = false;
        for (const [cid, comp] of companyMap.entries()) {
          const idx = storedCompanies.findIndex(c => c.id === cid);
          if (idx >= 0) {
            storedCompanies[idx] = { ...storedCompanies[idx], ...comp };
            compChanged = true;
          } else {
            storedCompanies.push(comp);
            compChanged = true;
          }
        }
        if (compChanged) {
          localStorage.setItem('dev_companies', JSON.stringify(storedCompanies));
        }
      }
    } catch {}
  }

  return {
    memberships: Array.from(membershipMap.values()),
    companies: Array.from(companyMap.values())
  };
}

export async function saveInvitationToFirestore(inv) {
  const adapter = getFirestoreAdapter();
  if (!adapter || !inv?.id) return { ok: false, skipped: true };
  await adapter.setDocByPath(`invitations/${inv.id}`, inv, true);
  return { ok: true };
}

export async function loadPendingInvitationsFromFirestore(email) {
  const adapter = getFirestoreAdapter();
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!adapter || !cleanEmail) return [];
  try {
    const rows = await adapter.queryCollectionByField('invitations', 'targetEmail', cleanEmail);
    return (rows || [])
      .map(r => ({ id: r.id, ...(r.data || {}) }))
      .filter(inv => inv.status === 'pending');
  } catch {
    return [];
  }
}

export async function saveStaffConnectionToFirestore(reqObj) {
  const adapter = getFirestoreAdapter();
  if (!adapter || !reqObj?.id) return { ok: false, skipped: true };
  await adapter.setDocByPath(`staffConnections/${reqObj.id}`, reqObj, true);
  return { ok: true };
}

export async function loadPendingStaffConnectionsFromFirestore(companyId) {
  const adapter = getFirestoreAdapter();
  if (!adapter || !companyId) return [];
  try {
    const rows = await adapter.queryCollectionByField('staffConnections', 'companyId', companyId);
    return (rows || [])
      .map(r => ({ id: r.id, ...(r.data || {}) }))
      .filter(r => r.status === 'pending');
  } catch {
    return [];
  }
}

export async function findCompanyByRepresentativeEmailInFirestore(repEmail) {
  const adapter = getFirestoreAdapter();
  const cleanEmail = String(repEmail || '').toLowerCase().trim();
  if (!adapter || !cleanEmail) return null;
  try {
    const byRep = await adapter.queryCollectionByField('companies', 'representativeEmail', cleanEmail);
    const activeRep = (byRep || []).map(r => ({ id: r.id, ...(r.data || {}) })).find(c => c.status !== 'deleted');
    if (activeRep) return activeRep;

    const byEmail = await adapter.queryCollectionByField('companies', 'email', cleanEmail);
    const activeEmail = (byEmail || []).map(r => ({ id: r.id, ...(r.data || {}) })).find(c => c.status !== 'deleted');
    return activeEmail || null;
  } catch {
    return null;
  }
}

function assertAuthorizedTenantRequest({ currentUser, companyId, pathStr, membership }) {
  if (!currentUser?.uid) {
    const err = new Error('로그인이 필요합니다.');
    err.code = 'unauthenticated';
    throw err;
  }
  const cid = String(companyId || '').trim();
  if (!cid || cid === 'default' || cid === 'default_company') {
    const err = new Error('유효한 회사 식별자가 필요합니다.');
    err.code = 'invalid-argument';
    throw err;
  }
  const parts = String(pathStr || '').split('/').filter(Boolean);
  if (parts[0] !== 'companies' || parts[1] !== cid || parts.length < 2 || parts.length > 4) {
    const err = new Error('잘못된 회사 데이터 경로입니다.');
    err.code = 'permission-denied';
    throw err;
  }
  if (!membership || membership.status !== 'active' || String(membership.companyId) !== cid) {
    const err = new Error('해당 회사 데이터에 접근할 권한이 없습니다.');
    err.code = 'permission-denied';
    throw err;
  }
  return { cid, parts };
}

function filterListForCompanyStrict(cid, rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList.filter(item => {
    if (!item || typeof item !== 'object') return false;
    const docIdStr = String(item._docId || '');
    const itemIdStr = String(item.id || '');
    if (cid !== 'no1dmkr') {
      if (docIdStr.startsWith('no1dmkr_') || docIdStr.startsWith('rep_no1dmkr_') || itemIdStr.startsWith('rep_no1dmkr_')) {
        return false;
      }
    }
    if (!item.companyId) return cid === 'no1dmkr';
    return String(item.companyId) === cid;
  });
}

export async function executeTenantFirestoreRead({ currentUser, companyId, path, membership }) {
  const adapter = getFirestoreAdapter();
  if (!adapter) {
    const err = new Error('Firestore 연결이 초기화되지 않았습니다.');
    err.code = 'unavailable';
    throw err;
  }

  const { cid, parts } = assertAuthorizedTenantRequest({ currentUser, companyId, pathStr: path, membership });
  const col = parts[2];
  const key = parts[3];

  if (parts.length === 3) {
    if (!['staffList', 'partners'].includes(col) || !canReadCollection(membership, col)) {
      const err = new Error('해당 목록을 조회할 권한이 없습니다.');
      err.code = 'permission-denied';
      throw err;
    }
    const rows = await adapter.getCollectionByPath(parts.join('/'));
    const docs = rows
      .filter(r => {
        const d = r.data || {};
        if (cid !== 'no1dmkr' && String(r.id).startsWith('no1dmkr_')) return false;
        if (!d.companyId) return cid === 'no1dmkr';
        return String(d.companyId) === cid;
      })
      .map(r => ({
        id: r.id,
        data: publicBusiness({ ...r.data, _docId: r.id, companyId: cid })
      }));
    return { docs };
  }

  if (parts.length === 4) {
    if (col === 'bundles') {
      if (!key) throw new Error('번들 키가 필요합니다.');
      const baseCol = key.replace(/_chunk_\d+$/, '');
      if (!canReadCollection(membership, baseCol)) {
        const err = new Error('해당 번들 조회 권한이 없습니다.');
        err.code = 'permission-denied';
        throw err;
      }
    } else if (col === 'metadata' && key === 'syncState') {
      // Active tenant members may read syncState metadata
    } else if (col === 'settings' && SAFE_SETTINGS.has(key)) {
      if (
        ['inventory', 'physicalInventory'].includes(key) &&
        !hasCapability(membership, ['inventory', 'invoices', 'orders', 'loading', 'delivery', 'reports'])
      ) {
        const err = new Error('재고 설정 조회 권한이 없습니다.');
        err.code = 'permission-denied';
        throw err;
      } else if (
        ['cashBookData', 'receivablesConfig', 'payablesConfig'].includes(key) &&
        !hasCapability(membership, ['invoices', 'reports'])
      ) {
        const err = new Error('회계 설정 조회 권한이 없습니다.');
        err.code = 'permission-denied';
        throw err;
      }
    } else {
      const err = new Error('허용되지 않은 문서 경로입니다.');
      err.code = 'permission-denied';
      throw err;
    }
  }

  const snap = await adapter.getDocByPath(parts.join('/'));
  if (!snap?.exists) {
    return { exists: false, id: parts[parts.length - 1] };
  }

  let data = publicBusiness(snap.data);
  if (col === 'bundles') {
    const list = snap.data?.list || snap.data?.items;
    if (Array.isArray(list)) {
      const cleanList = filterListForCompanyStrict(cid, list).map(publicBusiness);
      data = { ...data, list: cleanList };
      if (Array.isArray(snap.data?.items)) {
        data.items = cleanList;
      }
    }
  } else if (col === 'metadata' && key === 'syncState' && data && typeof data === 'object') {
    data = Object.fromEntries(
      Object.entries(data).filter(([k]) => !k.includes('_') && (k === 'lastResetAt' || canReadCollection(membership, k)))
    );
  }

  return { exists: true, id: snap.id || parts[parts.length - 1], data };
}

export async function executeTenantFirestoreWrite({ currentUser, companyId, path, operation, data, merge, membership }) {
  const adapter = getFirestoreAdapter();
  if (!adapter) {
    const err = new Error('Firestore 연결이 초기화되지 않았습니다.');
    err.code = 'unavailable';
    throw err;
  }

  const { cid, parts } = assertAuthorizedTenantRequest({ currentUser, companyId, pathStr: path, membership });
  if (parts.length % 2 !== 0) {
    const err = new Error('문서 경로가 필요합니다.');
    err.code = 'invalid-argument';
    throw err;
  }
  if (!data || Array.isArray(data) || typeof data !== 'object') {
    const err = new Error('문서 객체가 필요합니다.');
    err.code = 'invalid-argument';
    throw err;
  }
  if (!['set', 'update'].includes(operation)) {
    const err = new Error('지원되지 않는 쓰기 작업입니다.');
    err.code = 'invalid-argument';
    throw err;
  }

  const col = parts[2];
  const key = parts[3];
  let safe = publicBusiness(data);

  if (parts.length === 2) {
    if (!isAdminMembership(membership)) {
      const err = new Error('회사 정보 변경은 회사 관리자만 가능합니다.');
      err.code = 'permission-denied';
      throw err;
    }
    safe = stripForbiddenRootFields(safe);
    safe.id = cid;
  } else if (col === 'bundles') {
    if (!key) throw new Error('번들 키가 필요합니다.');
    const baseCol = key.replace(/_chunk_\d+$/, '');
    if (!canWriteCollection(membership, baseCol)) {
      const err = new Error('해당 번들 쓰기 권한이 없습니다.');
      err.code = 'permission-denied';
      throw err;
    }
    if (Array.isArray(safe.list)) {
      safe.list = filterListForCompanyStrict(cid, safe.list).map(item => ({ ...item, companyId: cid }));
    }
    if (Array.isArray(safe.items)) {
      safe.items = filterListForCompanyStrict(cid, safe.items).map(item => ({ ...item, companyId: cid }));
    }
  } else if (col === 'metadata' && key === 'syncState') {
    if (Object.keys(safe).some(k => k !== 'lastResetAt' && !canWriteCollection(membership, k))) {
      const err = new Error('허용되지 않은 동기화 항목입니다.');
      err.code = 'permission-denied';
      throw err;
    }
  } else if (col === 'settings' && SAFE_SETTINGS.has(key)) {
    if (['inventory', 'physicalInventory'].includes(key)) {
      if (!hasCapability(membership, ['inventory', 'invoices', 'orders', 'loading', 'delivery'])) {
        const err = new Error('재고 설정 변경 권한이 없습니다.');
        err.code = 'permission-denied';
        throw err;
      }
    } else if (['cashBookData', 'receivablesConfig', 'payablesConfig'].includes(key)) {
      if (!hasCapability(membership, ['invoices', 'reports'])) {
        const err = new Error('회계 설정 변경 권한이 없습니다.');
        err.code = 'permission-denied';
        throw err;
      }
    } else if (!isAdminMembership(membership)) {
      const err = new Error('설정 변경 권한이 없습니다.');
      err.code = 'permission-denied';
      throw err;
    }
  } else if (['staffList', 'partners'].includes(col)) {
    if (!canWriteCollection(membership, col)) {
      const err = new Error('해당 목록 수정 권한이 없습니다.');
      err.code = 'permission-denied';
      throw err;
    }
    safe = { ...safe, companyId: cid };
  } else {
    const err = new Error('허용되지 않은 경로입니다.');
    err.code = 'permission-denied';
    throw err;
  }

  const fullPath = parts.join('/');
  if (operation === 'update') {
    await adapter.updateDocByPath(fullPath, safe);
  } else {
    await adapter.setDocByPath(fullPath, safe, merge === true);
  }
  return { ok: true };
}

export async function executeTenantFirestoreDelete({ currentUser, companyId, path, membership }) {
  const adapter = getFirestoreAdapter();
  if (!adapter) {
    const err = new Error('Firestore 연결이 초기화되지 않았습니다.');
    err.code = 'unavailable';
    throw err;
  }

  const { parts } = assertAuthorizedTenantRequest({ currentUser, companyId, pathStr: path, membership });
  if (parts.length !== 4 || parts[2] !== 'bundles' || !/_chunk_\d+$/.test(parts[3])) {
    const err = new Error('보호된 계정·번들 삭제는 승인된 서버 작업이 필요합니다.');
    err.code = 'permission-denied';
    throw err;
  }

  const baseCol = parts[3].replace(/_chunk_\d+$/, '');
  if (!canWriteCollection(membership, baseCol)) {
    const err = new Error('해당 번들 삭제 권한이 없습니다.');
    err.code = 'permission-denied';
    throw err;
  }

  await adapter.deleteDocByPath(parts.join('/'));
  return { ok: true };
}
