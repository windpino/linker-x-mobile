import {
  resolveReportDateRange,
  aggregateCompanySignupReport,
  parseTimestampToMs
} from './companySignupReportCore.js';
import { classifyStorageSubcollection } from '../src/utils/companyStorageUtils.js';

const active = (data) => data?.status === 'active';
const compoundId = (...parts) => parts.map((p) => String(p).replace(/[^A-Za-z0-9_-]/g, '_')).join('__');

function serializeFirestoreValue(v) {
  if (v === null || v === undefined) return v;
  if (typeof v?.toDate === 'function') return v.toDate().toISOString();
  if (Array.isArray(v)) return v.map(serializeFirestoreValue);
  if (typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      out[k] = serializeFirestoreValue(val);
    }
    return out;
  }
  return v;
}

async function requireSuperAdminContext(adminDb, account, decoded, { isPlatformSuperAdmin, RpcError }) {
  const pSnap = await adminDb.doc(`platformAccess/${account.uid}`).get();
  const pData = pSnap.exists ? pSnap.data() : null;
  if (pData && !active(pData)) {
    throw new RpcError(403, 'permission-denied', '본사 운영 권한이 해제되었습니다.');
  }
  if (!isPlatformSuperAdmin(account.uid, pData, decoded, account)) {
    throw new RpcError(403, 'permission-denied', '슈퍼관리자 권한이 필요합니다.');
  }
  return pData;
}

async function requirePlatformOpsOrSuperAdminContext(adminDb, account, decoded, { isPlatformSuperAdmin, RpcError }) {
  const pSnap = await adminDb.doc(`platformAccess/${account.uid}`).get();
  const pData = pSnap.exists ? pSnap.data() : null;
  const isSuper = isPlatformSuperAdmin(account.uid, pData, decoded, account);
  const isOps = active(pData) && ['support', 'subscription', 'developer', 'super_admin', 'platform_admin'].includes(pData.role);
  if (!isSuper && !isOps) {
    throw new RpcError(403, 'permission-denied', '슈퍼관리자 또는 본사 운영 권한이 필요합니다.');
  }
  return { isSuper, isOps, pData };
}

export async function handleRegisterNewTenantDirect(adminDb, account, _decoded, data, deps) {
  const { RpcError, fullAdminPerms, FieldValue } = deps;
  const uid = account.uid;
  const email = account.email || '';
  const profile = {
    name: String(data?.name || '').trim().slice(0, 100),
    phone: String(data?.phone || '').trim().slice(0, 50),
    companyName: String(data?.companyName || '').trim().slice(0, 100),
    businessNo: String(data?.businessNo || '').trim().slice(0, 50)
  };
  if (!profile.companyName) throw new RpcError(400, 'invalid-argument', '회사명을 입력해 주세요.');
  if (!profile.name) throw new RpcError(400, 'invalid-argument', '담당자(대표자) 성명을 입력해 주세요.');

  const existingMembers = await adminDb.collection(`authz/${uid}/companies`).where('role', '==', 'tenant_admin').limit(1).get();
  if (!existingMembers.empty) {
    const mem = existingMembers.docs[0].data();
    const existingCompSnap = await adminDb.doc(`companies/${mem.companyId}`).get();
    const existingComp = existingCompSnap.data();
    if (active(existingComp)) {
      return {
        status: 'active',
        companyId: mem.companyId,
        companyName: existingComp.name,
        role: 'admin',
        authRole: 'tenant_admin',
        isTenantAdmin: true,
        alreadyExisted: true
      };
    }
  }

  const cid = `comp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const companyRef = adminDb.doc(`companies/${cid}`);
  const now = new Date();
  const trialStartDate = now.toISOString();
  const trialEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const trialEndDate = trialEnd.toISOString().split('T')[0];

  await adminDb.runTransaction(async (tx) => {
    tx.set(companyRef, {
      id: cid,
      name: profile.companyName,
      companyName: profile.companyName,
      businessNo: profile.businessNo,
      bizNum: profile.businessNo,
      ceo: profile.name,
      managerContact: profile.phone,
      phone: profile.phone,
      email,
      ownerUid: uid,
      representativeEmail: String(email).toLowerCase().trim(),
      status: 'active',
      plan: '무료 체험판 (30일)',
      trialStartDate,
      trialEndDate,
      expiryDate: trialEndDate,
      createdAt: FieldValue.serverTimestamp()
    });

    tx.set(adminDb.doc(`companies/${cid}/settings/systemSettings`), {
      value: {
        company: {
          name: profile.companyName,
          bizNum: profile.businessNo,
          businessNo: profile.businessNo,
          ceo: profile.name,
          tel: profile.phone,
          phone: profile.phone,
          email,
          address: '',
          type: ''
        },
        display: {
          showMenuIcons: true,
          purchaseThemeColor: '#3b82f6',
          salesThemeColor: '#3b82f6',
          orderThemeColor: '#3b82f6'
        },
        salesInvoice: {
          warnNoStock: true,
          saveMode: 'auto'
        }
      },
      companyId: cid,
      updatedAt: FieldValue.serverTimestamp()
    });

    const repUserId = email && email.includes('@') ? email.split('@')[0] : (uid.slice(0, 8) || 'admin');
    tx.set(adminDb.doc(`companies/${cid}/staffList/${uid}`), {
      id: uid,
      userId: repUserId,
      name: profile.name,
      phone: profile.phone,
      email,
      role: 'admin',
      jobTitle: '대표',
      department: '경영진',
      zone: '본사',
      warehouse: '기본 창고',
      isRepresentative: true,
      isCompanyAdmin: true,
      isMasterAdmin: true,
      accountStatus: 'linked',
      linkedUid: uid,
      linkedEmail: email,
      linkedAt: trialStartDate,
      sequence: 1,
      permissions: fullAdminPerms,
      companyId: cid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    tx.set(adminDb.doc(`authz/${uid}/companies/${cid}`), {
      uid,
      companyId: cid,
      companyName: profile.companyName,
      legacyId: uid,
      userId: repUserId,
      role: 'tenant_admin',
      status: 'active',
      permissions: fullAdminPerms,
      approvedAt: FieldValue.serverTimestamp()
    });

    tx.set(adminDb.doc(`identityBindings/${compoundId(cid, 'staffList', uid, 'primary')}`), {
      uid,
      companyId: cid,
      legacyId: uid
    });

    tx.set(adminDb.doc(`companies/${cid}/warehouses/wh_default`), {
      id: 'wh_default',
      name: '기본 창고',
      code: 'WH01',
      isMain: true,
      companyId: cid,
      manager: profile.name,
      phone: profile.phone,
      location: '본사',
      order: 1,
      sequence: 1,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    tx.set(adminDb.doc(`companies/${cid}/billing/seatLedger`), {
      companyId: cid,
      planType: 'wholesale',
      baseSeats: 5,
      extraSeatUnitPrice: 10000,
      purchasedExtraSeats: 0,
      countOwnerInSeats: false,
      activeStaffUids: [],
      activeAdminUids: [uid],
      mobilePaidUids: [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
  });

  return {
    status: 'active',
    companyId: cid,
    companyName: profile.companyName,
    role: 'admin',
    authRole: 'tenant_admin',
    isTenantAdmin: true,
    trialStartDate,
    trialEndDate
  };
}

export async function handleGetMyRegistrationStatus(adminDb, account) {
  const uid = account.uid;
  const membershipsSnap = await adminDb.collection(`authz/${uid}/companies`).where('status', '==', 'active').limit(10).get();
  if (!membershipsSnap.empty) {
    const activeMembers = membershipsSnap.docs.map((d) => d.data());
    const adminMem = activeMembers.find((m) => m.role === 'tenant_admin');
    const target = adminMem || activeMembers[0];
    if (target) {
      const compDoc = await adminDb.doc(`companies/${target.companyId}`).get();
      if (active(compDoc.data())) {
        const cdata = compDoc.data() || {};
        const trialEndDate = cdata.trialEndDate || null;
        let trialDaysRemaining = 30;
        if (trialEndDate) {
          const diffMs = new Date(trialEndDate).getTime() - new Date().setHours(0, 0, 0, 0);
          trialDaysRemaining = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
        }
        return {
          status: 'approved',
          companyId: target.companyId,
          companyName: cdata.name || target.companyId,
          role: target.role,
          isTenantAdmin: target.role === 'tenant_admin',
          trialStartDate: cdata.trialStartDate || null,
          trialEndDate,
          trialDaysRemaining
        };
      }
    }
  }

  const requestsSnap = await adminDb.collection('signupRequests').where('uid', '==', uid).limit(10).get();
  if (!requestsSnap.empty) {
    const requests = requestsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    requests.sort((a, b) => (parseTimestampToMs(b.createdAt) || 0) - (parseTimestampToMs(a.createdAt) || 0));
    const latest = requests[0];
    if (latest.status === 'pending') {
      return {
        status: 'pending',
        companyId: latest.companyId,
        companyName: latest.profile?.companyName || latest.companyId,
        role: latest.role,
        profile: latest.profile,
        createdAt: serializeFirestoreValue(latest.createdAt)
      };
    }
    if (latest.status === 'approved') {
      const memDoc = await adminDb.doc(`authz/${uid}/companies/${latest.companyId}`).get();
      const mem = memDoc.data();
      if (active(mem)) {
        return {
          status: 'approved',
          companyId: latest.companyId,
          companyName: latest.profile?.companyName || latest.companyId,
          role: mem.role,
          isTenantAdmin: mem.role === 'tenant_admin'
        };
      }
    }
    if (latest.status === 'rejected') {
      return {
        status: 'rejected',
        companyId: latest.companyId,
        companyName: latest.profile?.companyName || latest.companyId,
        reason: latest.reason || '관리자에 의해 반려되었습니다.'
      };
    }
  }

  return { status: 'none' };
}

export async function handleListMembershipRequests(adminDb, account, decoded, data, deps) {
  const { isPlatformSuperAdmin, id, RpcError } = deps;
  const pSnap = await adminDb.doc(`platformAccess/${account.uid}`).get();
  const platform = isPlatformSuperAdmin(account.uid, pSnap.exists ? pSnap.data() : null, decoded, account);
  const rawCid = data?.companyId;

  const mapRows = (records) => records.docs.map((d) => {
    const r = d.data() || {};
    return {
      id: d.id,
      uid: r.uid,
      companyId: r.companyId,
      legacyId: r.legacyId,
      role: r.role,
      status: r.status,
      profile: r.profile,
      contactId: r.contactId || 'primary',
      createdAt: serializeFirestoreValue(r.createdAt)
    };
  });

  if (platform && (!rawCid || rawCid === 'linker_x_hq' || rawCid === 'all')) {
    const records = await adminDb.collection('signupRequests').limit(100).get();
    return mapRows(records);
  }

  const cid = id(rawCid);
  const [mSnap, cSnap] = await Promise.all([
    adminDb.doc(`authz/${account.uid}/companies/${cid}`).get(),
    adminDb.doc(`companies/${cid}`).get()
  ]);
  const m = mSnap.data();
  const c = cSnap.data();
  if (!platform && !(active(m) && m.companyId === cid && m.role === 'tenant_admin' && active(c))) {
    throw new RpcError(403, 'permission-denied', '관리자 권한이 필요합니다.');
  }
  const records = await adminDb.collection('signupRequests').where('companyId', '==', cid).limit(100).get();
  return mapRows(records);
}

export async function handleApproveMembership(adminDb, adminAuth, account, decoded, data, deps) {
  const { isPlatformSuperAdmin, id, RpcError, fullAdminPerms, FieldValue } = deps;
  const reqCid = id(data?.companyId);
  const targetUid = id(data?.uid);
  const target = await adminAuth.getUser(targetUid);
  if (target.disabled || !target.emailVerified) {
    throw new RpcError(400, 'failed-precondition', '대상 계정 이메일 인증이 필요합니다.');
  }
  if (account.uid === targetUid) {
    throw new RpcError(403, 'permission-denied', '자기 소속을 승인할 수 없습니다.');
  }
  if (data?.confirmLegacyLink !== true) {
    throw new RpcError(400, 'failed-precondition', '기존 문서 연결을 명시적으로 확인해야 합니다.');
  }

  let finalCid = reqCid;
  if (data?.createCompany === true && reqCid === 'pending') {
    finalCid = `comp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  } else if (data?.targetCompanyId && data?.createCompany !== true) {
    finalCid = id(data.targetCompanyId);
  }

  await adminDb.runTransaction(async (tx) => {
    const pSnap = await tx.get(adminDb.doc(`platformAccess/${account.uid}`));
    const adminSnap = await tx.get(adminDb.doc(`authz/${account.uid}/companies/${finalCid}`));
    const companyRef = adminDb.doc(`companies/${finalCid}`);
    const companySnap = await tx.get(companyRef);
    const rref = adminDb.doc(`signupRequests/${compoundId(targetUid, reqCid)}`);
    const rSnap = await tx.get(rref);
    const reqData = rSnap.data();

    if (!reqData || reqData.status !== 'pending' || reqData.uid !== targetUid || reqData.companyId !== reqCid) {
      throw new RpcError(400, 'failed-precondition', '대기 신청이 없습니다.');
    }

    const platform = isPlatformSuperAdmin(account.uid, pSnap.exists ? pSnap.data() : null, decoded, account);
    const adminMem = adminSnap.data();
    const compData = companySnap.exists ? companySnap.data() : null;
    if (!platform && !(active(adminMem) && adminMem.companyId === finalCid && adminMem.role === 'tenant_admin' && active(compData))) {
      throw new RpcError(403, 'permission-denied', '관리자 승인이 필요합니다.');
    }
    if (reqData.role === 'tenant_admin' && !platform) {
      throw new RpcError(403, 'permission-denied', '대표 권한은 플랫폼 관리자만 승인합니다.');
    }

    const legacyId = id(reqData.legacyId || targetUid);
    const kind = reqData.role === 'partner' ? 'partners' : 'staffList';
    const profileRef = adminDb.doc(`companies/${finalCid}/${kind}/${legacyId}`);
    const profileSnap = await tx.get(profileRef);
    const bindingRef = adminDb.doc(`identityBindings/${compoundId(finalCid, kind, legacyId, reqData.role === 'partner' ? reqData.contactId : 'primary')}`);
    const bindingSnap = await tx.get(bindingRef);

    if (bindingSnap.exists && bindingSnap.data()?.uid !== targetUid) {
      throw new RpcError(409, 'already-exists', '이미 다른 UID에 연결된 업무 계정입니다.');
    }
    if (!companySnap.exists && !(platform && reqData.role === 'tenant_admin' && data?.createCompany === true)) {
      throw new RpcError(400, 'failed-precondition', '회사 확인이 필요합니다.');
    }

    let trialStartDate = compData?.trialStartDate || null;
    let trialEndDate = compData?.trialEndDate || null;
    if (!trialStartDate) {
      const now = new Date();
      trialStartDate = now.toISOString();
      const end = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      trialEndDate = end.toISOString().split('T')[0];
    }

    if (!companySnap.exists) {
      tx.create(companyRef, {
        id: finalCid,
        name: reqData.profile?.companyName || data?.companyName || finalCid,
        companyName: reqData.profile?.companyName || data?.companyName || finalCid,
        businessNo: reqData.profile?.businessNo || '',
        bizNum: reqData.profile?.businessNo || '',
        ceo: reqData.profile?.name || '',
        managerContact: reqData.profile?.phone || '',
        phone: reqData.profile?.phone || '',
        email: reqData.email || '',
        ...(reqData.role === 'tenant_admin' ? { ownerUid: targetUid, representativeEmail: String(reqData.email || '').toLowerCase().trim() } : {}),
        status: 'active',
        plan: '무료 체험판 (30일)',
        trialStartDate,
        trialEndDate,
        expiryDate: trialEndDate,
        createdAt: FieldValue.serverTimestamp()
      });

      tx.set(adminDb.doc(`companies/${finalCid}/settings/systemSettings`), {
        value: {
          company: {
            name: reqData.profile?.companyName || data?.companyName || finalCid,
            bizNum: reqData.profile?.businessNo || '',
            businessNo: reqData.profile?.businessNo || '',
            ceo: reqData.profile?.name || '',
            tel: reqData.profile?.phone || '',
            phone: reqData.profile?.phone || '',
            email: reqData.email || '',
            address: '',
            type: ''
          },
          display: {
            showMenuIcons: true,
            purchaseThemeColor: '#3b82f6',
            salesThemeColor: '#3b82f6',
            orderThemeColor: '#3b82f6'
          },
          salesInvoice: {
            warnNoStock: true,
            saveMode: 'auto'
          }
        },
        companyId: finalCid,
        updatedAt: FieldValue.serverTimestamp()
      });
    } else {
      const compUpdates = {};
      if (!compData?.trialStartDate) {
        compUpdates.trialStartDate = trialStartDate;
        compUpdates.trialEndDate = trialEndDate;
      }
      if (reqData.role === 'tenant_admin') {
        if (!compData?.ownerUid) compUpdates.ownerUid = targetUid;
        if (!compData?.representativeEmail && reqData.email) compUpdates.representativeEmail = String(reqData.email).toLowerCase().trim();
        if (!compData?.email && reqData.email) compUpdates.email = reqData.email;
      }
      if (Object.keys(compUpdates).length > 0) {
        tx.update(companyRef, compUpdates);
      }
    }

    const repUserId = reqData.email && reqData.email.includes('@') ? reqData.email.split('@')[0] : legacyId;
    if (!profileSnap.exists) {
      tx.create(profileRef, {
        id: legacyId,
        userId: repUserId,
        name: reqData.profile?.name || '',
        phone: reqData.profile?.phone || '',
        email: reqData.email || '',
        companyId: finalCid,
        role: reqData.role === 'partner' ? 'partner' : reqData.role === 'tenant_admin' ? 'admin' : 'staff',
        jobTitle: reqData.role === 'tenant_admin' ? '대표' : '사원',
        department: reqData.role === 'tenant_admin' ? '경영진' : '영업부',
        zone: '본사',
        warehouse: '기본 창고',
        isRepresentative: reqData.role === 'tenant_admin',
        isCompanyAdmin: reqData.role === 'tenant_admin',
        isMasterAdmin: reqData.role === 'tenant_admin',
        ...(reqData.role === 'tenant_admin' ? { permissions: fullAdminPerms } : {}),
        accountStatus: 'linked',
        linkedUid: targetUid,
        linkedEmail: reqData.email || '',
        linkedAt: trialStartDate,
        sequence: 1,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    } else if (reqData.role === 'tenant_admin') {
      tx.set(profileRef, {
        role: 'admin',
        jobTitle: ['대표', '대표자', '대표이사'].includes(profileSnap.data()?.jobTitle) ? profileSnap.data().jobTitle : '대표',
        isRepresentative: true,
        isCompanyAdmin: true,
        isMasterAdmin: true,
        permissions: fullAdminPerms,
        accountStatus: 'linked',
        linkedUid: targetUid,
        linkedEmail: reqData.email || profileSnap.data()?.linkedEmail || '',
        email: profileSnap.data()?.email || reqData.email || '',
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
    }

    if (reqData.role === 'tenant_admin' && !companySnap.exists) {
      tx.set(adminDb.doc(`companies/${finalCid}/warehouses/wh_default`), {
        id: 'wh_default',
        name: '기본 창고',
        code: 'WH01',
        isMain: true,
        companyId: finalCid,
        manager: reqData.profile?.name || '',
        phone: reqData.profile?.phone || '',
        location: '본사',
        order: 1,
        sequence: 1,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    }

    const permissions = reqData.role === 'tenant_admin' ? { ...fullAdminPerms } : {};
    const allowed = ['orders', 'loading', 'delivery', 'invoices', 'inventory', 'catalog', 'reports'];
    if (reqData.role === 'tenant_staff') {
      for (const key of allowed) {
        if (data?.permissions?.[key] === true) permissions[key] = true;
      }
    }
    const membership = {
      uid: targetUid,
      companyId: finalCid,
      legacyId,
      userId: profileSnap.exists ? (profileSnap.data().userId || legacyId) : legacyId,
      role: reqData.role,
      status: 'active',
      permissions,
      approvedBy: account.uid,
      approvedAt: FieldValue.serverTimestamp()
    };
    if (reqData.role === 'partner') {
      membership.partnerId = legacyId;
      membership.contactId = reqData.contactId;
    }
    tx.set(adminDb.doc(`authz/${targetUid}/companies/${finalCid}`), membership);
    tx.set(bindingRef, { uid: targetUid, companyId: finalCid, legacyId });
    tx.update(rref, { status: 'approved', companyId: finalCid, approvedBy: account.uid, approvedAt: FieldValue.serverTimestamp() });
    tx.create(adminDb.collection('authAudit').doc(), {
      actor: account.uid,
      target: targetUid,
      companyId: finalCid,
      action: 'approveMembership',
      at: FieldValue.serverTimestamp()
    });
  });

  return { status: 'approved', companyId: finalCid };
}

export async function handleListPlatformCompanies(adminDb, account, decoded, deps) {
  await requirePlatformOpsOrSuperAdminContext(adminDb, account, decoded, deps);
  const snap = await adminDb.collection('companies').get();
  const companies = snap.docs
    .map((d) => ({
      id: d.id,
      ...serializeFirestoreValue(d.data() || {})
    }))
    .filter((c) => c.status !== 'deleted');
  return {
    ok: true,
    companies,
    totalCount: companies.length
  };
}

export async function handleUpdatePlatformCompany(adminDb, account, decoded, data, deps) {
  const { id, RpcError, FieldValue } = deps;
  await requireSuperAdminContext(adminDb, account, decoded, deps);
  const cid = id(data?.companyId || data?.id);
  const payload = data || {};
  const nowIso = new Date().toISOString();

  const companyRef = adminDb.doc(`companies/${cid}`);
  const licenseRef = adminDb.doc(`companies/${cid}/settings/licenseData`);
  let updatedDoc = null;

  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(companyRef);
    if (!snap.exists) {
      throw new RpcError(404, 'not-found', '해당 회원사 문서를 찾을 수 없습니다.');
    }
    const existing = snap.data() || {};
    const patch = { updatedAt: nowIso };
    const licensePatch = {};

    if (payload.name !== undefined || payload.companyName !== undefined) {
      const nextName = String(payload.name ?? payload.companyName ?? existing.name ?? '').trim().slice(0, 120);
      if (!nextName) throw new RpcError(400, 'invalid-argument', '회원사명을 입력해 주세요.');
      patch.name = nextName;
      patch.companyName = nextName;
    }
    if (payload.ceo !== undefined) patch.ceo = String(payload.ceo || '').trim().slice(0, 100);
    if (payload.businessNo !== undefined || payload.bizNum !== undefined) {
      const bno = String(payload.businessNo ?? payload.bizNum ?? '').trim().slice(0, 50);
      patch.businessNo = bno;
      patch.bizNum = bno;
    }
    if (payload.businessContactEmail !== undefined) {
      patch.businessContactEmail = String(payload.businessContactEmail || '').trim().slice(0, 160);
    }
    if (payload.email !== undefined) {
      patch.email = String(payload.email || '').trim().slice(0, 160);
    }
    if (payload.representativeEmail !== undefined) {
      patch.representativeEmail = String(payload.representativeEmail || '').trim().toLowerCase().slice(0, 160);
    }
    if (payload.contact !== undefined || payload.managerContact !== undefined) {
      const nextContact = String(payload.managerContact ?? payload.contact ?? '').trim().slice(0, 60);
      patch.contact = nextContact;
      patch.managerContact = nextContact;
    }
    if (payload.category !== undefined) {
      patch.category = String(payload.category || '회원사').trim().slice(0, 60);
    }
    if (payload.memo !== undefined) {
      patch.memo = String(payload.memo || '').trim().slice(0, 1000);
    }
    if (payload.status !== undefined) {
      const nextStatus = String(payload.status || '').trim();
      if (!['active', 'suspended', 'pending', 'expired'].includes(nextStatus)) {
        throw new RpcError(400, 'invalid-argument', '올바른 회원사 상태가 아닙니다.');
      }
      patch.status = nextStatus;
    }
    if (payload.expiryDate !== undefined && String(payload.expiryDate).trim()) {
      patch.expiryDate = String(payload.expiryDate).trim().slice(0, 30);
      licensePatch.expiryDate = patch.expiryDate;
    }
    if (payload.plan !== undefined && String(payload.plan).trim()) {
      patch.plan = String(payload.plan).trim().slice(0, 120);
      licensePatch.plan = patch.plan;
    }
    if (payload.monthlyFee !== undefined && payload.monthlyFee !== null && Number.isFinite(Number(payload.monthlyFee))) {
      patch.monthlyFee = Number(payload.monthlyFee);
    }

    tx.set(companyRef, patch, { merge: true });
    if (Object.keys(licensePatch).length > 0) {
      tx.set(licenseRef, { value: licensePatch, companyId: cid, updatedAt: nowIso }, { merge: true });
    }
    tx.create(adminDb.collection('authAudit').doc(), {
      actor: account.uid,
      companyId: cid,
      action: 'updatePlatformCompany',
      fields: Object.keys(patch),
      atIso: nowIso,
      at: FieldValue.serverTimestamp()
    });
    updatedDoc = { id: cid, ...existing, ...patch };
  });

  return {
    ok: true,
    company: serializeFirestoreValue(updatedDoc)
  };
}

export async function handleCreatePlatformCompany(adminDb, account, decoded, data, deps) {
  const { id, RpcError, FieldValue } = deps;
  await requireSuperAdminContext(adminDb, account, decoded, deps);
  const payload = data || {};
  const cid = id(String(payload.companyId || payload.id || '').trim());
  const companyName = String(payload.name || payload.companyName || '').trim().slice(0, 120);
  if (!companyName) {
    throw new RpcError(400, 'invalid-argument', '회원사명을 입력해 주세요.');
  }

  const nowIso = new Date().toISOString();
  const trialStartDate = String(payload.trialStartDate || nowIso.split('T')[0]).slice(0, 30);
  const defaultExpiry = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const expiryDate = String(payload.expiryDate || defaultExpiry).trim().slice(0, 30);
  const contact = String(payload.managerContact || payload.contact || '').trim().slice(0, 60);
  const email = String(payload.email || payload.businessContactEmail || '').trim().slice(0, 160);
  const adminUserId = (email || cid || 'admin').trim().toLowerCase();
  const plan = String(payload.plan || '무료 체험판 (2개월)').trim().slice(0, 120);
  const category = String(payload.category || '회원사').trim().slice(0, 60);

  const companyRef = adminDb.doc(`companies/${cid}`);
  const companyDocData = {
    id: cid,
    name: companyName,
    companyName,
    ceo: String(payload.ceo || '').trim().slice(0, 100),
    businessNo: String(payload.businessNo || payload.bizNum || '').trim().slice(0, 50),
    bizNum: String(payload.businessNo || payload.bizNum || '').trim().slice(0, 50),
    email,
    businessContactEmail: String(payload.businessContactEmail || email || '').trim().slice(0, 160),
    adminId: adminUserId,
    loginId: adminUserId,
    contact,
    managerContact: contact,
    category,
    status: String(payload.status || 'active').trim(),
    plan,
    monthlyFee: Number.isFinite(Number(payload.monthlyFee)) ? Number(payload.monthlyFee) : 0,
    trialStartDate,
    expiryDate,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: account.uid
  };

  await adminDb.runTransaction(async (tx) => {
    const existing = await tx.get(companyRef);
    if (existing.exists) {
      throw new RpcError(409, 'already-exists', '이미 존재하는 회원사 ID입니다.');
    }
    tx.set(companyRef, companyDocData);
    tx.set(adminDb.doc(`companies/${cid}/settings/licenseData`), {
      value: {
        trialStartDate,
        expiryDate,
        plan,
        isLockedOnExpiry: false,
        lastPaymentDate: null
      },
      companyId: cid,
      updatedAt: nowIso
    });
    tx.set(adminDb.doc(`companies/${cid}/settings/systemSettings`), {
      value: {
        company: {
          name: companyName,
          bizNum: companyDocData.businessNo,
          businessNo: companyDocData.businessNo,
          ceo: companyDocData.ceo,
          tel: contact,
          phone: contact,
          email,
          address: '',
          type: ''
        },
        display: {
          showMenuIcons: true,
          purchaseThemeColor: '#3b82f6',
          salesThemeColor: '#3b82f6',
          orderThemeColor: '#3b82f6'
        },
        salesInvoice: {
          warnNoStock: true,
          saveMode: 'auto'
        }
      },
      companyId: cid,
      updatedAt: nowIso
    });
    tx.set(adminDb.doc(`companies/${cid}/warehouses/wh_default`), {
      id: 'wh_default',
      name: '기본 창고',
      code: 'WH01',
      isMain: true,
      companyId: cid,
      manager: companyDocData.ceo || '관리자',
      phone: contact,
      location: '본사',
      order: 1,
      sequence: 1,
      createdAt: nowIso,
      updatedAt: nowIso
    });
    tx.set(adminDb.doc(`companies/${cid}/billing/seatLedger`), {
      companyId: cid,
      planType: 'wholesale',
      baseSeats: 5,
      extraSeatUnitPrice: 10000,
      purchasedExtraSeats: 0,
      countOwnerInSeats: false,
      activeStaffUids: [],
      activeAdminUids: [],
      mobilePaidUids: [],
      createdAt: nowIso,
      updatedAt: nowIso
    });
    tx.create(adminDb.collection('authAudit').doc(), {
      actor: account.uid,
      companyId: cid,
      action: 'createPlatformCompany',
      atIso: nowIso,
      at: FieldValue.serverTimestamp()
    });
  });

  return {
    ok: true,
    company: serializeFirestoreValue(companyDocData)
  };
}

export async function handleDeleteCompanyPermanently(adminDb, account, decoded, data, deps) {
  const { id, RpcError, FieldValue } = deps;
  await requireSuperAdminContext(adminDb, account, decoded, deps);
  const cid = id(data?.companyId);
  if (String(data?.confirmCompanyId || '') !== cid) {
    throw new RpcError(400, 'failed-precondition', '삭제할 회원사 ID를 정확히 입력해 확인해야 합니다.');
  }

  const companyRef = adminDb.doc(`companies/${cid}`);
  const deleted = { rootReferences: 0, memberships: 0, companyDocs: 0 };

  const deleteRefsInBatches = async (refs, counter) => {
    for (let i = 0; i < refs.length; i += 400) {
      const chunk = refs.slice(i, i + 400);
      if (chunk.length === 0) continue;
      const batch = adminDb.batch();
      for (const ref of chunk) batch.delete(ref);
      await batch.commit();
      if (counter) deleted[counter] += chunk.length;
    }
  };

  const deleteQueryInBatches = async (makeQuery, counter, { ignoreIndexError = false } = {}) => {
    try {
      while (true) {
        const snap = await makeQuery().limit(400).get();
        if (snap.empty) return;
        const batch = adminDb.batch();
        for (const row of snap.docs) batch.delete(row.ref);
        await batch.commit();
        if (counter) deleted[counter] += snap.size;
      }
    } catch (err) {
      const code = String(err?.code ?? '');
      const msg = String(err?.message || '');
      const isMissingIndexOrPrecondition =
        code === '9' ||
        code === 'failed-precondition' ||
        msg.includes('FAILED_PRECONDITION') ||
        msg.includes('requires an index') ||
        msg.includes('COLLECTION_GROUP');
      if (ignoreIndexError && isMissingIndexOrPrecondition) {
        console.warn('[deleteCompanyPermanently] skipping collectionGroup query (no index):', msg);
        return;
      }
      throw err;
    }
  };

  // 1. Delete root references concurrently (best-effort per optional collection so one missing collection never blocks deletion)
  const rootReferences = [
    ['cs_history', 'companyId'],
    ['agency_inquiries', 'approvedCompanyId'],
    ['users', 'companyId'],
    ['identityBindings', 'companyId'],
    ['signupRequests', 'companyId'],
    ['invitations', 'companyId'],
    ['authAudit', 'companyId']
  ];
  await Promise.all(
    rootReferences.map(([collectionName, field]) =>
      deleteQueryInBatches(
        () => adminDb.collection(collectionName).where(field, '==', cid),
        'rootReferences',
        { ignoreIndexError: true }
      ).catch((err) => {
        console.warn(`[deleteCompanyPermanently] root reference cleanup skipped (${collectionName}):`, err?.message || err);
      })
    )
  );

  // 2. Clean legacy user doc and legacy company settings collection
  try {
    const legacyUserRef = adminDb.doc(`users/uid_${cid}`);
    if ((await legacyUserRef.get()).exists) {
      await legacyUserRef.delete();
      deleted.rootReferences += 1;
    }
  } catch (err) {
    console.warn('[deleteCompanyPermanently] legacy user doc cleanup skipped:', err?.message || err);
  }
  await deleteQueryInBatches(
    () => adminDb.collection(`settings_${cid}`),
    'rootReferences',
    { ignoreIndexError: true }
  ).catch((err) => {
    console.warn(`[deleteCompanyPermanently] settings_${cid} cleanup skipped:`, err?.message || err);
  });

  // 3. Direct index-free membership deletion: authz/{uid}/companies/{cid}
  try {
    const authzCol = adminDb.collection('authz');
    if (typeof authzCol.listDocuments === 'function') {
      const authzUserRefs = await authzCol.listDocuments();
      const existingMembershipRefs = [];
      for (let i = 0; i < authzUserRefs.length; i += 100) {
        const chunk = authzUserRefs.slice(i, i + 100);
        const candidateRefs = chunk.map((uRef) => uRef.collection('companies').doc(cid));
        if (candidateRefs.length === 0) continue;
        if (typeof adminDb.getAll === 'function') {
          const snaps = await adminDb.getAll(...candidateRefs);
          for (const snap of snaps) {
            if (snap && snap.exists) existingMembershipRefs.push(snap.ref);
          }
        } else {
          const snaps = await Promise.all(candidateRefs.map((ref) => ref.get()));
          for (const snap of snaps) {
            if (snap && snap.exists) existingMembershipRefs.push(snap.ref);
          }
        }
      }
      await deleteRefsInBatches(existingMembershipRefs, 'memberships');
    }
  } catch (err) {
    console.warn('[deleteCompanyPermanently] direct authz membership cleanup warning:', err?.message || err);
  }

  // Also attempt collectionGroup query as best-effort (never fail if the index is not deployed)
  await deleteQueryInBatches(
    () => adminDb.collectionGroup('companies').where('companyId', '==', cid),
    'memberships',
    { ignoreIndexError: true }
  );

  // 4. Delete companies/{cid} and all nested subcollections
  const deleteDocRecursivelyFallback = async (docRef) => {
    if (typeof docRef.listCollections === 'function') {
      const subCols = await docRef.listCollections();
      for (const subCol of subCols) {
        const subDocRefs = typeof subCol.listDocuments === 'function'
          ? await subCol.listDocuments()
          : (await subCol.get()).docs.map((d) => d.ref);
        for (const subDocRef of subDocRefs) {
          await deleteDocRecursivelyFallback(subDocRef);
        }
      }
    }
    const snap = await docRef.get();
    if (snap && snap.exists) {
      await docRef.delete();
      deleted.companyDocs += 1;
    }
  };

  if (typeof adminDb.recursiveDelete === 'function') {
    await adminDb.recursiveDelete(companyRef);
  } else {
    await deleteDocRecursivelyFallback(companyRef);
  }

  // 5. Final safety check: ensure root company doc is truly gone
  const remaining = await companyRef.get();
  if (remaining && remaining.exists) {
    await companyRef.delete();
    deleted.companyDocs += 1;
  }

  await adminDb.collection('deletionAudit').add({
    actor: account.uid,
    companyId: cid,
    action: 'deleteCompanyPermanently',
    deleted,
    at: FieldValue.serverTimestamp()
  });

  return { ok: true, companyId: cid, deleted };
}

function mergeSnapshots(snaps) {
  const byId = new Map();
  for (const snap of snaps) {
    if (!snap || snap.empty) continue;
    for (const d of snap.docs) {
      if (!byId.has(d.id)) {
        byId.set(d.id, { id: d.id, ...(d.data() || {}) });
      }
    }
  }
  return Array.from(byId.values());
}

async function queryCollectionByTimestampAndString({
  colRef,
  field,
  selectFields,
  startUtcMs,
  endUtcMs,
  startDate,
  endDate,
  Timestamp
}) {
  const startTs = Timestamp.fromMillis(startUtcMs);
  const endTs = Timestamp.fromMillis(endUtcMs);
  const strStart = new Date(startUtcMs).toISOString();
  const strEnd = new Date(endUtcMs).toISOString();
  const dateStart = startDate;
  const dateEnd = `${endDate}\uf8ff`;

  const tsQuery = colRef
    .where(field, '>=', startTs)
    .where(field, '<=', endTs)
    .select(...selectFields)
    .get();

  const strQuery = colRef
    .where(field, '>=', dateStart)
    .where(field, '<=', strEnd > dateEnd ? strEnd : dateEnd)
    .select(...selectFields)
    .get();

  const [tsSnap, strSnap] = await Promise.all([tsQuery, strQuery]);
  if (strStart && strSnap && !strSnap.empty) {
    // Keep all string-matched docs; aggregateCompanySignupReport parses exact ms
  }
  return [tsSnap, strSnap];
}

async function queryUndatedAndMissingCount({ colRef, field, selectFields }) {
  const nullSnap = await colRef.where(field, '==', null).select(...selectFields).limit(500).get();
  const totalSnap = await colRef.count().get();
  const totalCount = totalSnap.data()?.count || 0;
  let missingFieldCount = nullSnap.size;
  if (totalCount > 0 && nullSnap.size === 0) {
    const sampleSnap = await colRef.orderBy(field, 'asc').count().get();
    const withFieldCount = sampleSnap.data()?.count || 0;
    missingFieldCount = Math.max(0, totalCount - withFieldCount);
  }
  return { snaps: [nullSnap], missingFieldCount };
}

export async function handleGetCompanySignupReport(adminDb, account, decoded, data, deps) {
  const { RpcError, Timestamp } = deps;
  await requirePlatformOpsOrSuperAdminContext(adminDb, account, decoded, deps);

  let range;
  try {
    range = resolveReportDateRange({
      preset: data?.preset || '30d',
      startDate: data?.startDate,
      endDate: data?.endDate,
      granularity: data?.granularity || 'auto'
    });
  } catch (err) {
    throw new RpcError(400, 'invalid-argument', err?.message || '조회 기간 파라미터가 올바르지 않습니다.');
  }

  const companySelectFields = [
    'id', 'status', 'createdAt', 'isDemo', 'isTest', 'demo', 'type', 'environment', 'signupSource', 'signupChannel'
  ];
  const requestSelectFields = [
    'companyId', 'role', 'status', 'mode', 'requestType', 'createCompany', 'isExistingCompany',
    'createdAt', 'approvedAt', 'isDemo', 'isTest', 'profile'
  ];

  const companiesCol = adminDb.collection('companies');
  const requestsCol = adminDb.collection('signupRequests');

  const [
    companyPeriodSnaps,
    companyUndatedResult,
    requestCreatedPeriodSnaps,
    requestApprovedPeriodSnaps,
    requestPendingSnap,
    requestUndatedResult
  ] = await Promise.all([
    queryCollectionByTimestampAndString({
      colRef: companiesCol,
      field: 'createdAt',
      selectFields: companySelectFields,
      startUtcMs: range.startUtcMs,
      endUtcMs: range.endUtcMs,
      startDate: range.startDate,
      endDate: range.endDate,
      Timestamp
    }),
    queryUndatedAndMissingCount({
      colRef: companiesCol,
      field: 'createdAt',
      selectFields: companySelectFields
    }),
    queryCollectionByTimestampAndString({
      colRef: requestsCol,
      field: 'createdAt',
      selectFields: requestSelectFields,
      startUtcMs: range.startUtcMs,
      endUtcMs: range.endUtcMs,
      startDate: range.startDate,
      endDate: range.endDate,
      Timestamp
    }),
    queryCollectionByTimestampAndString({
      colRef: requestsCol,
      field: 'approvedAt',
      selectFields: requestSelectFields,
      startUtcMs: range.startUtcMs,
      endUtcMs: range.endUtcMs,
      startDate: range.startDate,
      endDate: range.endDate,
      Timestamp
    }),
    requestsCol.where('status', '==', 'pending').select(...requestSelectFields).limit(500).get(),
    queryUndatedAndMissingCount({
      colRef: requestsCol,
      field: 'createdAt',
      selectFields: requestSelectFields
    })
  ]);

  const companies = mergeSnapshots([...companyPeriodSnaps, ...companyUndatedResult.snaps]);
  const signupRequests = mergeSnapshots([
    ...requestCreatedPeriodSnaps,
    ...requestApprovedPeriodSnaps,
    requestPendingSnap,
    ...requestUndatedResult.snaps
  ]);

  const existingCompanyCreatedAtMap = new Map();
  const existingCompanyMetaMap = new Map();
  for (const c of companies) {
    existingCompanyCreatedAtMap.set(c.id, parseTimestampToMs(c.createdAt));
    existingCompanyMetaMap.set(c.id, c);
  }

  const missingCompanyIds = new Set();
  for (const r of signupRequests) {
    const cid = String(r.companyId || '').trim();
    if (cid && cid.toLowerCase() !== 'pending' && !existingCompanyMetaMap.has(cid)) {
      missingCompanyIds.add(cid);
    }
  }

  if (missingCompanyIds.size > 0) {
    const refs = Array.from(missingCompanyIds).map((cid) => companiesCol.doc(cid));
    for (let i = 0; i < refs.length; i += 100) {
      const chunk = refs.slice(i, i + 100);
      const docs = await adminDb.getAll(...chunk, {
        fieldMask: ['createdAt', 'isDemo', 'isTest', 'demo', 'type', 'environment']
      });
      for (const snap of docs) {
        if (snap.exists) {
          const d = snap.data() || {};
          existingCompanyCreatedAtMap.set(snap.id, parseTimestampToMs(d.createdAt));
          existingCompanyMetaMap.set(snap.id, d);
        }
      }
    }
  }

  return aggregateCompanySignupReport({
    companies,
    signupRequests,
    existingCompanyCreatedAtMap,
    existingCompanyMetaMap,
    range,
    missingCompanyCreatedAtFieldCount: companyUndatedResult.missingFieldCount,
    missingRequestCreatedAtFieldCount: requestUndatedResult.missingFieldCount,
    queriedAtMs: Date.now()
  });
}

export async function handleGetSystemConfig(adminDb) {
  const snap = await adminDb.doc('settings/system_config').get();
  const data = snap.exists ? (snap.data() || {}) : {};
  return {
    ok: true,
    config: {
      useMissRing: data.useMissRing === true,
      useMissRingDevMode: data.useMissRingDevMode === true,
      updatedAt: serializeFirestoreValue(data.updatedAt || null)
    }
  };
}

export async function handleUpdateSystemConfig(adminDb, account, decoded, data, deps) {
  await requireSuperAdminContext(adminDb, account, decoded, deps);
  const payload = data || {};
  const nowIso = new Date().toISOString();
  const ref = adminDb.doc('settings/system_config');
  const existing = await ref.get();
  const cur = existing.exists ? (existing.data() || {}) : {};
  const patch = {
    updatedAt: nowIso,
    updatedBy: account.uid
  };
  if (payload.useMissRing !== undefined) {
    patch.useMissRing = payload.useMissRing === true;
  }
  if (payload.useMissRingDevMode !== undefined) {
    patch.useMissRingDevMode = payload.useMissRingDevMode === true;
  }
  await ref.set(patch, { merge: true });
  const merged = { ...cur, ...patch };
  return {
    ok: true,
    config: {
      useMissRing: merged.useMissRing === true,
      useMissRingDevMode: merged.useMissRingDevMode === true,
      updatedAt: nowIso
    }
  };
}

async function measureCompanyStorage(companyDoc, measuredAt) {
  const companyId = companyDoc.id;
  const rootSerialized = serializeFirestoreValue(companyDoc.data() || {});
  let totalBytes = Buffer.byteLength(JSON.stringify(rootSerialized), 'utf8');
  let docCount = 1;
  let itemCount = 0;
  let truncated = false;

  const buckets = {
    bundles: 0,
    serverBackups: 0,
    settingsAndOps: 0,
    other: 0
  };
  const detailMap = new Map();

  let subcols = [];
  if (typeof companyDoc.ref?.listCollections === 'function') {
    subcols = await companyDoc.ref.listCollections();
  }

  const snaps = await Promise.all(
    subcols.map(async (subRef) => ({
      subName: subRef.id,
      snap: await subRef.limit(2000).get()
    }))
  );

  for (const { subName, snap } of snaps) {
    if (snap.size >= 2000) truncated = true;
    for (const docSnap of snap.docs) {
      const raw = docSnap.data() || {};
      const serialized = serializeFirestoreValue(raw);
      const bytes = Buffer.byteLength(JSON.stringify(serialized), 'utf8');
      totalBytes += bytes;
      docCount += 1;

      const { bucket, detailKey, label } = classifyStorageSubcollection(subName, docSnap.id);
      buckets[bucket] = (buckets[bucket] || 0) + bytes;
      const prev = detailMap.get(detailKey) || { key: detailKey, label, bytes: 0 };
      prev.bytes += bytes;
      detailMap.set(detailKey, prev);

      if (subName === 'bundles') {
        if (Array.isArray(raw.list)) {
          itemCount += raw.list.length;
        } else if (Array.isArray(raw.items)) {
          itemCount += raw.items.length;
        }
      }
    }
  }

  const topCollections = Array.from(detailMap.values())
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 5);

  return {
    companyId,
    totalBytes,
    docCount,
    itemCount,
    buckets,
    topCollections,
    truncated,
    measuredAt
  };
}

export async function handleGetPlatformCompaniesStorage(adminDb, account, decoded, data, deps) {
  await requirePlatformOpsOrSuperAdminContext(adminDb, account, decoded, deps);
  const requestedIds = Array.isArray(data?.companyIds) && data.companyIds.length > 0
    ? new Set(data.companyIds.map((v) => String(v || '').trim()).filter(Boolean))
    : null;

  const companiesSnap = await adminDb.collection('companies').get();
  const targetDocs = companiesSnap.docs.filter((d) => {
    const raw = d.data() || {};
    if (raw.status === 'deleted') return false;
    if (requestedIds && !requestedIds.has(d.id)) return false;
    return true;
  });

  const measuredAt = new Date().toISOString();
  const results = [];
  const CONCURRENCY = 4;
  for (let i = 0; i < targetDocs.length; i += CONCURRENCY) {
    const batch = targetDocs.slice(i, i + CONCURRENCY);
    const batchResults = await Promise.all(
      batch.map((cDoc) => measureCompanyStorage(cDoc, measuredAt))
    );
    results.push(...batchResults);
  }

  const byCompanyId = {};
  let totalBytes = 0;
  let totalDocs = 0;
  let totalItems = 0;
  for (const row of results) {
    byCompanyId[row.companyId] = row;
    totalBytes += row.totalBytes;
    totalDocs += row.docCount;
    totalItems += row.itemCount;
  }

  return {
    ok: true,
    measuredAt,
    totalBytes,
    totalDocs,
    totalItems,
    companies: results,
    byCompanyId
  };
}
