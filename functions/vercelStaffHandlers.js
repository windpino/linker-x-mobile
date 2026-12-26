import { createHash } from 'node:crypto';

const active = (data) => data?.status === 'active';
const compoundId = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

const CAPABILITY_KEYS = ['orders', 'loading', 'delivery', 'invoices', 'inventory', 'catalog', 'reports'];
const BLOCKED_STAFF_PERM_KEYS = new Set([
  'ALL',
  'isPlatformAdmin',
  'isPlatformSupportMode',
  'isPlatformStaff',
  'isCompanyAdmin',
  'isMasterAdmin',
  'isTenantAdmin',
  'allowMasterEdit',
  'role',
  'authRole'
]);

const KOREAN_TO_CAPABILITY = {
  orders: ['수주', '수주 등록', '수주목록', '견적서', '견적서 관리', '발주', '발주 등록', '일정', '일정추가', '거래처등록', '거래처관리', '거래처등록/관리', '모바일_수주'],
  loading: ['상차목록', '상차', '모바일_상차'],
  delivery: ['배송', '배송순서', '차량관리'],
  invoices: ['매출전표', '매출 전표', '매출전표내역', '매출원장', '매출처 미수금현황', '매입전표', '매입전표 등록', '매입원장', '매입전표 관리', '매입처미지급현황', '입금전표발행', '출금전표발행', '계좌관리', '금전출납부', '경비출금', '특별단가관리', '거래처별 특별단가 관리', '모바일_매출전표발행'],
  inventory: ['실재고 입력', '재고이동', '재고조정 (손실처리)', '재고 불일치 현황', '재고보고서', '일자별 재고현황', '최종 재고', '매입처별 재고현황', '창고별 기초재고 일괄설정', '모바일_재고이동', '반품·손실 통합 접수/이관', '반품손실접수'],
  catalog: ['품목등록', '품목관리', '품목등록/관리', '창고관리', '차량관리', '거래처등록', '거래처관리', '거래처등록/관리', '모바일_상품등록', '모바일_거래처등록'],
  reports: ['매출보고서', '종합매출보고서', '수주보고서', '입출금보고서', '결산보고서', '전표수정/삭제 보고서', '직원 실적 보고서', '미수금 보고서', '미수금관리', '세금신고 지원 보고서', '전표 변경 삭제 현황', '최근 처리 현황', '최근 처리 현황 보고서']
};

function serializeTimestamp(val) {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof val.toDate === 'function') return val.toDate().toISOString();
  if (typeof val._seconds === 'number') return new Date(val._seconds * 1000).toISOString();
  return null;
}

export function normalizeStaffPermissions(rawPerms) {
  const src = rawPerms && typeof rawPerms === 'object' && !Array.isArray(rawPerms) ? rawPerms : {};
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (BLOCKED_STAFF_PERM_KEYS.has(k)) continue;
    if (typeof v === 'boolean') out[k] = v;
  }
  const hasExplicitCaps = CAPABILITY_KEYS.some((k) => src[k] === true);
  if (!hasExplicitCaps) {
    for (const [cap, koKeys] of Object.entries(KOREAN_TO_CAPABILITY)) {
      if (koKeys.some((kk) => src[kk] === true)) {
        out[cap] = true;
      }
    }
  }
  if (!CAPABILITY_KEYS.some((k) => out[k] === true)) {
    out.orders = true;
    out.loading = true;
    out.delivery = true;
    out.inventory = true;
    out.catalog = true;
  }
  return out;
}

async function requireTenantAdmin(adminDb, account, decoded, rawCid, deps) {
  const { isPlatformSuperAdmin, id, RpcError } = deps;
  const cid = id(rawCid);
  const [mSnap, cSnap, pSnap] = await Promise.all([
    adminDb.doc(`authz/${account.uid}/companies/${cid}`).get(),
    adminDb.doc(`companies/${cid}`).get(),
    adminDb.doc(`platformAccess/${account.uid}`).get()
  ]);
  const m = mSnap.exists ? mSnap.data() : null;
  const c = cSnap.exists ? cSnap.data() : null;
  const isSuper = isPlatformSuperAdmin(account.uid, pSnap.exists ? pSnap.data() : null, decoded, account);
  if (!active(c)) {
    throw new RpcError(404, 'not-found', '활성 상태의 회원사를 찾을 수 없습니다.');
  }
  if (!isSuper && !(active(m) && m.companyId === cid && m.role === 'tenant_admin')) {
    throw new RpcError(403, 'permission-denied', '회사 관리자 권한이 필요합니다.');
  }
  return { cid, member: m, company: c, isSuper };
}

function matchStaffRecord(record, docId, staffIdStr, docIdStr) {
  if (!record || typeof record !== 'object') return false;
  const candidates = [docId, record._docId, record.id, record.userId]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .map((v) => String(v).trim());
  if (docIdStr && candidates.includes(docIdStr)) return true;
  if (staffIdStr && candidates.includes(staffIdStr)) return true;
  return false;
}

async function resolveStaffCard(adminDb, cid, rawStaffId, rawDocId) {
  const staffIdStr = rawStaffId !== undefined && rawStaffId !== null ? String(rawStaffId).trim() : '';
  const docIdStr = rawDocId !== undefined && rawDocId !== null ? String(rawDocId).trim() : '';

  if (docIdStr && !docIdStr.includes('/')) {
    const direct = await adminDb.doc(`companies/${cid}/staffList/${docIdStr}`).get();
    if (direct.exists) {
      return { docId: direct.id, data: direct.data() || {}, fromSubcol: true };
    }
  }
  if (staffIdStr && !staffIdStr.includes('/')) {
    const direct = await adminDb.doc(`companies/${cid}/staffList/${staffIdStr}`).get();
    if (direct.exists) {
      return { docId: direct.id, data: direct.data() || {}, fromSubcol: true };
    }
    const prefixed = await adminDb.doc(`companies/${cid}/staffList/${cid}_${staffIdStr}`).get();
    if (prefixed.exists) {
      return { docId: prefixed.id, data: prefixed.data() || {}, fromSubcol: true };
    }
  }

  const subSnap = await adminDb.collection(`companies/${cid}/staffList`).get();
  if (subSnap && !subSnap.empty) {
    const found = subSnap.docs.find((d) => matchStaffRecord(d.data(), d.id, staffIdStr, docIdStr));
    if (found) {
      return { docId: found.id, data: found.data() || {}, fromSubcol: true };
    }
  }

  const bundleSnap = await adminDb.doc(`companies/${cid}/bundles/staffList`).get();
  const bundleList = bundleSnap.exists && Array.isArray(bundleSnap.data()?.list) ? bundleSnap.data().list : [];
  const bundleFound = bundleList.find((item) => matchStaffRecord(item, item?._docId || item?.id, staffIdStr, docIdStr));
  if (bundleFound) {
    const fallbackDocId = String(docIdStr || bundleFound._docId || (bundleFound.id !== undefined ? bundleFound.id : staffIdStr)).replace(/\//g, '_');
    return { docId: fallbackDocId, data: bundleFound, fromSubcol: false };
  }

  return null;
}

async function syncStaffBundleAndMetadata(adminDb, cid, resolvedDocId, patch, fullRecord, nowIso) {
  const bundleRef = adminDb.doc(`companies/${cid}/bundles/staffList`);
  const bundleSnap = await bundleRef.get();
  const existingData = bundleSnap.exists ? (bundleSnap.data() || {}) : {};
  const list = Array.isArray(existingData.list) ? [...existingData.list] : [];
  const staffIdStr = fullRecord?.id !== undefined && fullRecord?.id !== null ? String(fullRecord.id).trim() : '';
  const idx = list.findIndex((item) => matchStaffRecord(item, item?._docId || item?.id, staffIdStr, resolvedDocId));
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...patch, _docId: list[idx]._docId || resolvedDocId, companyId: cid, updatedAt: nowIso };
  } else if (fullRecord) {
    list.push({ ...fullRecord, ...patch, _docId: resolvedDocId, companyId: cid, updatedAt: nowIso });
  }
  const nextVer = Math.max(Number(existingData.version || 0), Math.floor(Date.now() / 1000)) + 1;
  await bundleRef.set({
    ...existingData,
    list,
    isChunked: false,
    chunkCount: 0,
    totalItems: list.length,
    isReset: false,
    version: nextVer,
    updatedAt: nowIso
  });
  await adminDb.doc(`companies/${cid}/metadata/syncState`).set({
    staffList: { version: nextVer, isReset: false, updatedAt: nowIso }
  }, { merge: true });
}

async function findActiveCompanyByRepresentativeEmail(adminDb, adminAuth, repEmail) {
  const lower = String(repEmail || '').toLowerCase().trim();
  const matchCompany = (docSnap) => {
    const d = docSnap.data() || {};
    if (!active(d)) return false;
    const fields = [d.representativeEmail, d.email, d.ceoEmail, d.adminEmail, d.adminId];
    return fields.some((f) => typeof f === 'string' && f.toLowerCase().trim() === lower);
  };

  // Pass 1: Scan active companies matching representative/admin email fields
  const compsSnap = await adminDb.collection('companies').get();
  if (compsSnap && !compsSnap.empty) {
    const matched = compsSnap.docs.find(matchCompany);
    if (matched) return { id: matched.id, ...matched.data() };
  }

  // Pass 2: Fallback via Firebase Auth user lookup -> ownerUid or tenant_admin membership
  if (adminAuth && typeof adminAuth.getUserByEmail === 'function') {
    try {
      const repUser = await adminAuth.getUserByEmail(lower);
      if (repUser?.uid) {
        if (compsSnap && !compsSnap.empty) {
          const owned = compsSnap.docs.find((d) => {
            const c = d.data() || {};
            return active(c) && String(c.ownerUid || '') === String(repUser.uid);
          });
          if (owned) return { id: owned.id, ...owned.data() };
        }
        const memSnap = await adminDb.collection(`authz/${repUser.uid}/companies`).get();
        if (memSnap && !memSnap.empty) {
          for (const mDoc of memSnap.docs) {
            const m = mDoc.data() || {};
            if (active(m) && m.role === 'tenant_admin' && m.companyId && m.companyId !== 'linker_x_hq') {
              const cDoc = await adminDb.doc(`companies/${m.companyId}`).get();
              if (cDoc.exists && active(cDoc.data())) {
                return { id: cDoc.id, ...cDoc.data() };
              }
            }
          }
        }
      }
    } catch {
      // User not found in Auth — return null cleanly below
    }
  }

  return null;
}

export async function handleRequestStaffConnection(adminDb, adminAuth, account, decoded, data, deps) {
  const { RpcError } = deps;
  const repEmail = String(data?.representativeEmail || '').toLowerCase().trim();
  if (!repEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(repEmail)) {
    throw new RpcError(400, 'invalid-argument', '연결할 회사의 대표 이메일을 정확히 입력해 주세요.');
  }

  const targetCompany = await findActiveCompanyByRepresentativeEmail(adminDb, adminAuth, repEmail);
  if (!targetCompany) {
    throw new RpcError(
      404,
      'not-found',
      `해당 대표 이메일(${repEmail})로 등록된 회원사를 찾을 수 없습니다. 회사 관리자에게 대표 이메일을 확인해 주세요.`
    );
  }

  const cid = targetCompany.id;
  const memDoc = await adminDb.doc(`authz/${account.uid}/companies/${cid}`).get();
  if (memDoc.exists && active(memDoc.data())) {
    return {
      ok: true,
      companyId: cid,
      companyName: targetCompany.name || cid,
      status: 'connected',
      alreadyLinked: true
    };
  }

  const nowIso = new Date().toISOString();
  const applicantEmail = String(account.email || '').toLowerCase().trim();
  const applicantName = String(account.displayName || applicantEmail.split('@')[0] || '신청자').trim();
  const reqPayload = {
    id: account.uid,
    uid: account.uid,
    applicantEmail,
    applicantName,
    representativeEmail: repEmail,
    companyId: cid,
    companyName: targetCompany.name || cid,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso
  };

  await Promise.all([
    adminDb.doc(`companies/${cid}/staffConnectionRequests/${account.uid}`).set(reqPayload),
    adminDb.doc(`authz/${account.uid}/pendingConnections/${cid}`).set(reqPayload)
  ]);

  return {
    ok: true,
    companyId: cid,
    companyName: targetCompany.name || cid,
    status: 'pending'
  };
}

export async function handleListStaffConnectionRequests(adminDb, account, decoded, data, deps) {
  const { cid } = await requireTenantAdmin(adminDb, account, decoded, data?.companyId, deps);
  const snap = await adminDb.collection(`companies/${cid}/staffConnectionRequests`).limit(100).get();
  if (!snap || snap.empty) return [];
  const rows = [];
  for (const d of snap.docs) {
    const r = d.data() || {};
    if (r.status !== 'pending') continue;
    rows.push({
      ...r,
      id: d.id,
      uid: r.uid || d.id,
      createdAt: serializeTimestamp(r.createdAt) || '',
      updatedAt: serializeTimestamp(r.updatedAt) || serializeTimestamp(r.createdAt) || ''
    });
  }
  rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return rows;
}

export async function handleConnectStaffAccount(adminDb, account, decoded, data, deps) {
  const { id, RpcError, fullAdminPerms } = deps;
  const { cid, company } = await requireTenantAdmin(adminDb, account, decoded, data?.companyId, deps);
  const applicantUid = id(data?.applicantUid);
  const applicantEmail = String(data?.applicantEmail || '').toLowerCase().trim();
  const rawStaffId = data?.staffId;
  const rawDocId = data?.docId;

  const resolved = await resolveStaffCard(adminDb, cid, rawStaffId, rawDocId);
  if (!resolved) {
    throw new RpcError(404, 'not-found', '연결할 직원 카드를 찾을 수 없습니다.');
  }

  const { docId: resolvedDocId, data: staffData } = resolved;
  if (staffData.linkedUid && String(staffData.linkedUid) !== applicantUid && !staffData.resigned && staffData.accountStatus !== 'revoked') {
    throw new RpcError(
      409,
      'already-exists',
      `이미 다른 계정(${staffData.linkedEmail || staffData.linkedUid})에 연결된 직원 카드입니다. 다른 직원을 선택하거나 새로 등록해 주세요.`
    );
  }

  const nowIso = new Date().toISOString();
  const cleanPerms = normalizeStaffPermissions(
    (data?.permissions && typeof data.permissions === 'object') ? data.permissions : staffData.permissions
  );
  const staffPatch = {
    accountStatus: 'linked',
    membershipStatus: 'active',
    resigned: false,
    linkedUid: applicantUid,
    linkedEmail: applicantEmail,
    linkedAt: nowIso,
    updatedAt: nowIso,
    companyId: cid
  };
  const updatedStaffDoc = {
    ...staffData,
    ...staffPatch,
    id: staffData.id !== undefined && staffData.id !== null ? staffData.id : resolvedDocId,
    _docId: resolvedDocId
  };

  const memPayload = {
    uid: applicantUid,
    email: applicantEmail,
    companyId: cid,
    companyName: company.name || cid,
    legacyId: resolvedDocId,
    userId: staffData.userId || resolvedDocId,
    role: 'tenant_staff',
    status: 'active',
    permissions: cleanPerms,
    assignment: {
      warehouseId: staffData.warehouseId || null,
      warehouseName: staffData.warehouse || '',
      zone: staffData.zone || ''
    },
    approvedBy: account.uid,
    approvedAt: nowIso,
    updatedAt: nowIso
  };

  const ops = [
    adminDb.doc(`companies/${cid}/staffList/${resolvedDocId}`).set(updatedStaffDoc, { merge: true }),
    adminDb.doc(`authz/${applicantUid}/companies/${cid}`).set(memPayload),
    adminDb.doc(`identityBindings/${compoundId(cid, 'staffList', resolvedDocId, 'primary')}`).set({
      uid: applicantUid,
      companyId: cid,
      legacyId: resolvedDocId
    }),
    adminDb.doc(`companies/${cid}/staffConnectionRequests/${applicantUid}`).set({
      status: 'approved',
      connectedStaffId: resolvedDocId,
      approvedBy: account.uid,
      approvedAt: nowIso,
      updatedAt: nowIso
    }, { merge: true }),
    adminDb.doc(`authz/${applicantUid}/pendingConnections/${cid}`).delete().catch(() => {}),
    syncStaffBundleAndMetadata(adminDb, cid, resolvedDocId, staffPatch, updatedStaffDoc, nowIso)
  ];

  // Update seatLedger if it exists
  const ledgerRef = adminDb.doc(`companies/${cid}/billing/seatLedger`);
  ops.push((async () => {
    const lSnap = await ledgerRef.get();
    if (!lSnap.exists) return;
    const ledger = lSnap.data() || {};
    const activeStaffUids = new Set(Array.isArray(ledger.activeStaffUids) ? ledger.activeStaffUids.map(String) : []);
    activeStaffUids.add(applicantUid);
    await ledgerRef.set({
      ...ledger,
      companyId: cid,
      activeStaffUids: Array.from(activeStaffUids),
      updatedAt: nowIso
    }, { merge: true });
  })());

  await Promise.all(ops);

  // Guard against unused import warning on fullAdminPerms
  void fullAdminPerms;

  return { ok: true, companyId: cid, staffId: resolvedDocId, applicantEmail };
}

export async function handleCreateStaffInvitation(adminDb, account, decoded, data, deps) {
  const { RpcError } = deps;
  const { cid, company } = await requireTenantAdmin(adminDb, account, decoded, data?.companyId, deps);
  const targetEmail = String(data?.targetEmail || '').toLowerCase().trim();
  if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
    throw new RpcError(400, 'invalid-argument', '유효한 직원 이메일 주소를 입력해 주세요.');
  }

  const nowIso = new Date().toISOString();
  const invId = `inv_staff_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const rawStaffId = data?.staffId !== undefined && data?.staffId !== null ? String(data.staffId).trim() : `staff_${Date.now()}`;
  const cleanPerms = normalizeStaffPermissions(data?.permissions);
  const invDoc = {
    id: invId,
    type: 'staff',
    companyId: cid,
    companyName: data?.companyName || company.name || cid,
    targetEmail,
    staffName: String(data?.staffName || targetEmail.split('@')[0]).trim(),
    staffId: rawStaffId,
    phone: String(data?.phone || '').trim(),
    permissions: cleanPerms,
    role: 'tenant_staff',
    invitedBy: account.uid,
    invitedByName: account.displayName || account.email || '관리자',
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso
  };

  await adminDb.doc(`invitations/${invId}`).set(invDoc);

  const resolved = await resolveStaffCard(adminDb, cid, rawStaffId, data?.docId);
  if (resolved) {
    const patch = {
      accountStatus: 'invited',
      invitationEmail: targetEmail,
      invitedAt: nowIso,
      updatedAt: nowIso,
      companyId: cid
    };
    const updatedDoc = { ...resolved.data, ...patch, _docId: resolved.docId };
    await Promise.all([
      adminDb.doc(`companies/${cid}/staffList/${resolved.docId}`).set(updatedDoc, { merge: true }),
      syncStaffBundleAndMetadata(adminDb, cid, resolved.docId, patch, updatedDoc, nowIso)
    ]);
  }

  return { ok: true, invitationId: invId, targetEmail };
}

export async function handleAcceptInvitation(adminDb, account, decoded, data, deps) {
  const { id, RpcError } = deps;
  void decoded;
  const invId = id(data?.invitationId);
  const invRef = adminDb.doc(`invitations/${invId}`);
  const invSnap = await invRef.get();
  if (!invSnap.exists) {
    throw new RpcError(404, 'not-found', '초대장을 찾을 수 없습니다.');
  }
  const inv = invSnap.data() || {};
  if (inv.status !== 'pending') {
    throw new RpcError(400, 'failed-precondition', '이미 처리되었거나 만료된 초대입니다.');
  }
  const myEmail = String(account.email || '').toLowerCase().trim();
  if (String(inv.targetEmail || '').toLowerCase().trim() !== myEmail) {
    throw new RpcError(403, 'permission-denied', '초대 대상 이메일 계정으로 로그인해야 수락할 수 있습니다.');
  }

  const cid = inv.companyId;
  const cSnap = await adminDb.doc(`companies/${cid}`).get();
  if (!cSnap.exists || !active(cSnap.data())) {
    throw new RpcError(400, 'failed-precondition', '현재 이용할 수 없는 회원사입니다.');
  }
  const company = cSnap.data() || {};
  const nowIso = new Date().toISOString();
  const isPartner = inv.type === 'partner';
  const role = isPartner ? 'partner' : 'tenant_staff';

  if (isPartner) {
    const partnerId = String(inv.partnerId || '').trim();
    await Promise.all([
      adminDb.doc(`authz/${account.uid}/companies/${cid}`).set({
        uid: account.uid,
        email: myEmail,
        companyId: cid,
        companyName: company.name || cid,
        role: 'partner',
        partnerId,
        legacyId: partnerId,
        status: 'active',
        approvedBy: inv.invitedBy || '',
        approvedAt: nowIso,
        updatedAt: nowIso
      }),
      invRef.set({ status: 'accepted', acceptedBy: account.uid, acceptedAt: nowIso, updatedAt: nowIso }, { merge: true })
    ]);
    return { ok: true, companyId: cid, role };
  }

  const resolved = await resolveStaffCard(adminDb, cid, inv.staffId, inv.docId);
  const resolvedDocId = resolved ? resolved.docId : String(inv.staffId || account.uid).replace(/\//g, '_');
  const existingStaff = resolved ? resolved.data : {};
  if (existingStaff.linkedUid && String(existingStaff.linkedUid) !== account.uid && !existingStaff.resigned) {
    throw new RpcError(409, 'already-exists', '이미 다른 계정에 연결된 직원 카드입니다.');
  }

  const cleanPerms = normalizeStaffPermissions(inv.permissions || existingStaff.permissions);
  const staffPatch = {
    accountStatus: 'linked',
    membershipStatus: 'active',
    resigned: false,
    linkedUid: account.uid,
    linkedEmail: myEmail,
    linkedAt: nowIso,
    updatedAt: nowIso,
    companyId: cid
  };
  const updatedStaffDoc = {
    ...existingStaff,
    ...staffPatch,
    id: existingStaff.id !== undefined ? existingStaff.id : resolvedDocId,
    name: existingStaff.name || inv.staffName || account.displayName || myEmail.split('@')[0],
    userId: existingStaff.userId || myEmail.split('@')[0],
    email: existingStaff.email || myEmail,
    role: 'staff',
    jobTitle: existingStaff.jobTitle || '사원',
    _docId: resolvedDocId
  };

  await Promise.all([
    adminDb.doc(`companies/${cid}/staffList/${resolvedDocId}`).set(updatedStaffDoc, { merge: true }),
    adminDb.doc(`authz/${account.uid}/companies/${cid}`).set({
      uid: account.uid,
      email: myEmail,
      companyId: cid,
      companyName: company.name || cid,
      legacyId: resolvedDocId,
      userId: updatedStaffDoc.userId,
      role: 'tenant_staff',
      status: 'active',
      permissions: cleanPerms,
      approvedBy: inv.invitedBy || '',
      approvedAt: nowIso,
      updatedAt: nowIso
    }),
    adminDb.doc(`identityBindings/${compoundId(cid, 'staffList', resolvedDocId, 'primary')}`).set({
      uid: account.uid,
      companyId: cid,
      legacyId: resolvedDocId
    }),
    invRef.set({ status: 'accepted', acceptedBy: account.uid, acceptedAt: nowIso, updatedAt: nowIso }, { merge: true }),
    syncStaffBundleAndMetadata(adminDb, cid, resolvedDocId, staffPatch, updatedStaffDoc, nowIso)
  ]);

  return { ok: true, companyId: cid, role };
}

export async function handleUpdateMembership(adminDb, account, decoded, data, deps) {
  const { id, RpcError, fullAdminPerms } = deps;
  const { cid, company, isSuper } = await requireTenantAdmin(adminDb, account, decoded, data?.companyId, deps);
  const targetUid = id(data?.uid);
  if (account.uid === targetUid) {
    throw new RpcError(403, 'permission-denied', '자기 권한은 변경할 수 없습니다.');
  }
  const targetStatus = String(data?.status || 'active');
  if (!['active', 'revoked', 'resigned'].includes(targetStatus)) {
    throw new RpcError(400, 'invalid-argument', '유효하지 않은 소속 상태입니다.');
  }
  const requestedRole = data?.targetRole;
  if (requestedRole !== undefined && !['tenant_admin', 'tenant_staff'].includes(requestedRole)) {
    throw new RpcError(400, 'invalid-argument', '유효하지 않은 권한 등급입니다.');
  }

  const targetMemRef = adminDb.doc(`authz/${targetUid}/companies/${cid}`);
  const targetMemSnap = await targetMemRef.get();
  if (!targetMemSnap.exists) {
    throw new RpcError(404, 'not-found', '대상 직원의 회사 소속 정보를 찾을 수 없습니다.');
  }
  const target = targetMemSnap.data() || {};
  if (target.companyId !== cid) {
    throw new RpcError(400, 'invalid-argument', '대상 소속 회사가 일치하지 않습니다.');
  }
  if (!isSuper && company.ownerUid && String(company.ownerUid) === String(targetUid) && (targetStatus !== 'active' || requestedRole === 'tenant_staff')) {
    throw new RpcError(403, 'permission-denied', '최초 가입 대표 관리자의 권한은 변경할 수 없습니다.');
  }

  const nextRole = (requestedRole && target.role !== 'partner') ? requestedRole : target.role;
  const nextPerms = nextRole === 'tenant_admin'
    ? { ...fullAdminPerms }
    : normalizeStaffPermissions(data?.permissions || target.permissions);
  const nowIso = new Date().toISOString();

  await targetMemRef.update({
    role: nextRole,
    permissions: nextPerms,
    status: targetStatus,
    updatedBy: account.uid,
    updatedAt: nowIso
  });

  if (target.role !== 'partner' && target.legacyId) {
    const patch = {
      role: nextRole === 'tenant_admin' ? 'admin' : 'staff',
      authRole: nextRole,
      isCompanyAdmin: nextRole === 'tenant_admin',
      isMasterAdmin: nextRole === 'tenant_admin',
      membershipStatus: targetStatus,
      resigned: targetStatus === 'resigned',
      permissions: nextRole === 'tenant_admin' ? { ...fullAdminPerms } : nextPerms,
      updatedAt: nowIso
    };
    const staffRef = adminDb.doc(`companies/${cid}/staffList/${target.legacyId}`);
    const sSnap = await staffRef.get();
    const sData = sSnap.exists ? (sSnap.data() || {}) : { id: target.legacyId, _docId: target.legacyId };
    await Promise.all([
      staffRef.set(patch, { merge: true }),
      syncStaffBundleAndMetadata(adminDb, cid, target.legacyId, patch, { ...sData, ...patch }, nowIso)
    ]);
  }

  const ledgerRef = adminDb.doc(`companies/${cid}/billing/seatLedger`);
  const lSnap = await ledgerRef.get();
  if (lSnap.exists && (nextRole === 'tenant_admin' || nextRole === 'tenant_staff')) {
    const ledger = lSnap.data() || {};
    const adminSet = new Set(Array.isArray(ledger.activeAdminUids) ? ledger.activeAdminUids.map(String) : []);
    const staffSet = new Set(Array.isArray(ledger.activeStaffUids) ? ledger.activeStaffUids.map(String) : []);
    adminSet.delete(targetUid);
    staffSet.delete(targetUid);
    if (targetStatus === 'active') {
      if (nextRole === 'tenant_admin') adminSet.add(targetUid);
      else staffSet.add(targetUid);
    }
    await ledgerRef.set({
      ...ledger,
      companyId: cid,
      activeAdminUids: Array.from(adminSet),
      activeStaffUids: Array.from(staffSet),
      updatedAt: nowIso
    }, { merge: true });
  }

  return { ok: true, role: nextRole, status: targetStatus };
}

export async function handleRevokeStaffAccess(adminDb, account, decoded, data, deps) {
  const { RpcError } = deps;
  const { cid, company, isSuper } = await requireTenantAdmin(adminDb, account, decoded, data?.companyId, deps);
  const resolved = await resolveStaffCard(adminDb, cid, data?.staffId, data?.docId);
  const uidToRevoke = data?.uid ? String(data.uid).trim() : (resolved?.data?.linkedUid ? String(resolved.data.linkedUid).trim() : '');

  if (!isSuper && company.ownerUid && uidToRevoke && String(company.ownerUid) === uidToRevoke) {
    throw new RpcError(403, 'permission-denied', '최초 가입 대표 관리자는 퇴사 처리할 수 없습니다.');
  }
  if (!resolved && !uidToRevoke) {
    throw new RpcError(404, 'not-found', '퇴사 처리할 직원을 찾을 수 없습니다.');
  }

  const nowIso = new Date().toISOString();
  const ops = [];

  if (uidToRevoke) {
    ops.push(adminDb.doc(`authz/${uidToRevoke}/companies/${cid}`).set({
      status: 'resigned',
      revokedBy: account.uid,
      revokedAt: nowIso,
      updatedAt: nowIso
    }, { merge: true }));

    const ledgerRef = adminDb.doc(`companies/${cid}/billing/seatLedger`);
    ops.push((async () => {
      const lSnap = await ledgerRef.get();
      if (!lSnap.exists) return;
      const ledger = lSnap.data() || {};
      const adminList = (Array.isArray(ledger.activeAdminUids) ? ledger.activeAdminUids : []).filter((u) => String(u) !== uidToRevoke);
      const staffList = (Array.isArray(ledger.activeStaffUids) ? ledger.activeStaffUids : []).filter((u) => String(u) !== uidToRevoke);
      await ledgerRef.set({
        ...ledger,
        companyId: cid,
        activeAdminUids: adminList,
        activeStaffUids: staffList,
        updatedAt: nowIso
      }, { merge: true });
    })());
  }

  if (resolved) {
    const patch = {
      accountStatus: 'revoked',
      membershipStatus: 'resigned',
      resigned: true,
      resignedAt: nowIso,
      updatedAt: nowIso,
      companyId: cid
    };
    const updatedDoc = { ...resolved.data, ...patch, _docId: resolved.docId };
    ops.push(adminDb.doc(`companies/${cid}/staffList/${resolved.docId}`).set(updatedDoc, { merge: true }));
    ops.push(syncStaffBundleAndMetadata(adminDb, cid, resolved.docId, patch, updatedDoc, nowIso));
  }

  await Promise.all(ops);
  return { ok: true, atIso: nowIso };
}
