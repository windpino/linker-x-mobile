/**
 * Shared pure utilities for tenant initial-signup representative designation
 * and company-wide tenant admin access recognition across PC, Mobile, and Functions.
 */

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function isRepresentativeTitle(title) {
  const clean = String(title || '').trim();
  return clean === '대표' || clean === '대표자' || clean === '대표이사';
}

export function isAdminTitle(title) {
  const clean = String(title || '').trim();
  return isRepresentativeTitle(clean) || clean === '관리자';
}

export const FULL_TENANT_ADMIN_PERMISSIONS = {
  ALL: true,
  // Server capabilities
  orders: true,
  loading: true,
  delivery: true,
  invoices: true,
  inventory: true,
  catalog: true,
  reports: true,
  // Client module keys
  sales: true,
  purchase: true,
  product: true,
  warehouse: true,
  partner: true,
  account: true,
  schedule: true,
  report: true,
  staff: true,
  settings: true,
  license: true,
  // Desktop & Mobile canonical menu keys
  '직원관리': true,
  '직원등록': true,
  '창고관리': true,
  '차량관리': true,
  '거래처등록': true,
  '거래처관리': true,
  '거래처등록/관리': true,
  '품목등록': true,
  '품목관리': true,
  '품목등록/관리': true,
  '특별단가관리': true,
  '거래처별 특별단가 관리': true,
  '실재고 입력': true,
  '재고이동': true,
  '재고조정 (손실처리)': true,
  '재고 불일치 현황': true,
  '재고보고서': true,
  '일자별 재고현황': true,
  '최종 재고': true,
  '매입처별 재고현황': true,
  '창고별 기초재고 일괄설정': true,
  '매출전표': true,
  '매출 전표': true,
  '매출전표내역': true,
  '매출원장': true,
  '매출처 미수금현황': true,
  '수주': true,
  '수주 등록': true,
  '수주목록': true,
  '견적서': true,
  '견적서 관리': true,
  '매입전표': true,
  '매입전표 등록': true,
  '매입원장': true,
  '매입전표 관리': true,
  '매입처미지급현황': true,
  '발주': true,
  '발주 등록': true,
  '입금전표발행': true,
  '출금전표발행': true,
  '계좌관리': true,
  '입출금보고서': true,
  '결산보고서': true,
  '일자별 입출금 현황': true,
  '계좌별 입출금 현황': true,
  '금전출납부': true,
  '경비출금': true,
  '일정': true,
  '일정추가': true,
  '매출보고서': true,
  '종합매출보고서': true,
  '수주보고서': true,
  '전표수정/삭제 보고서': true,
  '직원 실적 보고서': true,
  '미수금 보고서': true,
  '미수금관리': true,
  '세금신고 지원 보고서': true,
  '전표 변경 삭제 현황': true,
  '최근 처리 현황': true,
  '최근 처리 현황 보고서': true,
  '최근 처리 이력 삭제 권한': true,
  '데이터 전체 저장/불러오기/삭제': true,
  '거래처 엑셀파일로 저장/불러오기/삭제': true,
  '품목 엑셀파일로 저장/불러오기/삭제': true,
  '재고이동 내역 저장/불러오기/삭제': true,
  '매출처원장 저장/불러오기/삭제': true,
  '매입처원장 저장/불러오기/삭제': true,
  '구글스프레드시트 연동': true,
  '거래처몰': true,
  '환경설정': true,
  '회사/시스템 환경설정': true,
  '정품등록': true,
  // Mobile core menus
  '모바일_수주': true,
  '모바일_상차': true,
  '모바일_재고이동': true,
  '모바일_매출전표발행': true,
  '모바일_상품등록': true,
  '모바일_거래처등록': true,
  // Extra admin capabilities
  '상품금액노출': true,
  '발주_상품금액노출': true,
  '타창고주문확인': true,
  '과거일자 전표발행': true,
  '과거일자 입금전표발행': true,
  '대시보드 달력 매입매출표기': true,
  '달력 매입매출표기': true,
  viewAllInventoryMovements: true,
  allowSpecialPriceSave: true,
  allowAllEditDelete: true,
  viewOtherWarehouseOrders: true,
  viewRecentActivity: true,
  deleteRecentActivity: true,
  allowPastDateSlip: true,
  allowPastDateDeposit: true,
  viewCalendarSalesPurchases: true,
  showPurchasePrice: true
};

export function isInitialSignupRepresentative(staffOrUser, companyInfo = null) {
  if (!staffOrUser || typeof staffOrUser !== 'object') return false;
  if (staffOrUser.role === 'partner' || staffOrUser.authRole === 'partner') return false;
  if (staffOrUser.isRepresentative === true) return true;

  const ownerUid = String(companyInfo?.ownerUid || '').trim();
  if (ownerUid) {
    const candidateUids = [
      staffOrUser.linkedUid,
      staffOrUser.authUid,
      staffOrUser.uid,
      staffOrUser.id
    ]
      .filter(Boolean)
      .map(v => String(v).trim());
    if (candidateUids.includes(ownerUid)) return true;
  }

  const repEmail = normalizeEmail(companyInfo?.representativeEmail || companyInfo?.email);
  if (repEmail) {
    const candidateEmails = [
      staffOrUser.linkedEmail,
      staffOrUser.email,
      staffOrUser.invitationEmail,
      staffOrUser.userId
    ]
      .map(normalizeEmail)
      .filter(Boolean);
    if (candidateEmails.includes(repEmail)) return true;
  }

  return false;
}

export function isCompanyAdminIdentity(staffOrUser, companyInfo = null) {
  if (!staffOrUser || typeof staffOrUser !== 'object') return false;
  if (staffOrUser.role === 'partner' || staffOrUser.authRole === 'partner') return false;

  if (staffOrUser.authRole === 'platform_admin' || staffOrUser.role === 'super_admin' || staffOrUser.isPlatformAdmin === true) {
    return Boolean(staffOrUser.isPlatformSupportMode);
  }

  // Strictly enforce server-assigned tenant_staff boundary
  if (staffOrUser.authRole === 'tenant_staff') {
    return false;
  }

  if (isInitialSignupRepresentative(staffOrUser, companyInfo)) return true;

  if (
    staffOrUser.authRole === 'tenant_admin' ||
    staffOrUser.isTenantAdmin === true ||
    staffOrUser.isCompanyAdmin === true ||
    staffOrUser.isMasterAdmin === true ||
    staffOrUser.isAdmin === true ||
    ['admin', 'tenant_admin', 'owner', 'representative', 'ceo', 'company'].includes(staffOrUser.role) ||
    staffOrUser.permissions?.ALL === true ||
    isAdminTitle(staffOrUser.jobTitle)
  ) {
    return true;
  }

  const uidLow = String(staffOrUser.userId || '').trim().toLowerCase();
  const cidLow = String(staffOrUser.companyId || companyInfo?.companyId || companyInfo?.id || '').trim().toLowerCase();

  if (uidLow === 'admin' || uidLow === 'sadmin' || uidLow === 'madmin') return true;
  if (cidLow && uidLow && uidLow === cidLow) return true;

  return false;
}

export function normalizeStaffWithRepresentative(staffList = [], companyInfo = null, currentUser = null) {
  const sourceList = Array.isArray(staffList) ? staffList.filter(Boolean) : [];
  const cid = String(companyInfo?.companyId || companyInfo?.id || currentUser?.companyId || '').trim();
  const hasExplicitRepOnList = sourceList.some(
    s => !(s.resigned === true || s.accountStatus === 'revoked' || s.membershipStatus === 'resigned') && s.isRepresentative === true
  );
  const currentUserCanFallbackRep = Boolean(
    currentUser &&
    currentUser.authRole !== 'tenant_staff' &&
    currentUser.role !== 'partner' &&
    currentUser.authRole !== 'partner' &&
    currentUser.authRole !== 'platform_admin' &&
    currentUser.isPlatformAdmin !== true &&
    (
      currentUser.isRepresentative === true ||
      currentUser.authRole === 'tenant_admin' ||
      currentUser.isTenantAdmin === true ||
      currentUser.isCompanyAdmin === true ||
      currentUser.role === 'admin'
    )
  );
  const allowCurrentUserRepFallback = currentUserCanFallbackRep && (currentUser.isRepresentative === true || !hasExplicitRepOnList);
  const repEmail = normalizeEmail(
    companyInfo?.representativeEmail ||
    companyInfo?.email ||
    (allowCurrentUserRepFallback ? (currentUser.representativeEmail || currentUser.email) : '')
  );
  const ownerUid = String(
    companyInfo?.ownerUid ||
    (allowCurrentUserRepFallback ? (currentUser.authUid || currentUser.uid || '') : '')
  ).trim();
  const effectiveCompanyInfo = {
    ...(companyInfo || {}),
    companyId: cid,
    ownerUid,
    representativeEmail: repEmail
  };

  let changed = false;
  let foundRep = false;

  const nextList = sourceList.map(s => {
    const isResigned = s.resigned === true || s.accountStatus === 'revoked' || s.membershipStatus === 'resigned';
    if (isResigned) return s;

    const isRep = isInitialSignupRepresentative(s, effectiveCompanyInfo);
    if (isRep) {
      foundRep = true;
      const nextJobTitle = isRepresentativeTitle(s.jobTitle) ? s.jobTitle : '대표';
      const nextEmail = s.email || repEmail || '';
      const nextLinkedEmail = s.linkedEmail || repEmail || s.email || '';
      const nextLinkedUid = s.linkedUid || ownerUid || '';
      const nextPerms = { ...FULL_TENANT_ADMIN_PERMISSIONS, ...(s.permissions || {}) };
      const needsUpdate =
        s.isRepresentative !== true ||
        s.isCompanyAdmin !== true ||
        s.isMasterAdmin !== true ||
        s.role !== 'admin' ||
        s.authRole !== 'tenant_admin' ||
        s.jobTitle !== nextJobTitle ||
        (repEmail && s.email !== nextEmail) ||
        (repEmail && s.linkedEmail !== nextLinkedEmail) ||
        s.accountStatus !== 'linked';

      if (needsUpdate) changed = true;

      return {
        ...s,
        ...(cid ? { companyId: cid } : {}),
        isRepresentative: true,
        isCompanyAdmin: true,
        isMasterAdmin: true,
        role: 'admin',
        authRole: 'tenant_admin',
        jobTitle: nextJobTitle,
        email: nextEmail,
        linkedEmail: nextLinkedEmail,
        ...(nextLinkedUid ? { linkedUid: nextLinkedUid } : {}),
        accountStatus: s.accountStatus || 'linked',
        permissions: nextPerms
      };
    }

    const isAdmin = isCompanyAdminIdentity(s, effectiveCompanyInfo);
    if (isAdmin) {
      const nextPerms = { ...FULL_TENANT_ADMIN_PERMISSIONS, ...(s.permissions || {}) };
      if (s.isCompanyAdmin !== true || s.role !== 'admin' || s.authRole !== 'tenant_admin') {
        changed = true;
      }
      return {
        ...s,
        ...(cid ? { companyId: cid } : {}),
        isCompanyAdmin: true,
        role: 'admin',
        authRole: 'tenant_admin',
        permissions: nextPerms
      };
    }

    return s;
  });

  const canSynthesizeRep = Boolean(
    !foundRep &&
    cid &&
    cid !== 'linker_x_hq' &&
    (repEmail || (allowCurrentUserRepFallback && (ownerUid || currentUser?.name || currentUser?.userId)))
  );
  if (canSynthesizeRep) {
    const fallbackRepName =
      (companyInfo?.ceo && String(companyInfo.ceo).trim()) ||
      (allowCurrentUserRepFallback && currentUser?.name && String(currentUser.name).trim()) ||
      '대표자';
    const repUserId = repEmail.includes('@')
      ? repEmail.split('@')[0]
      : ((allowCurrentUserRepFallback && currentUser?.userId) ? String(currentUser.userId).trim() : 'admin');
    const synthesizedId = ownerUid || `rep_${cid}`;
    const existingAdminIdx = nextList.findIndex(s => {
      const isResigned = s.resigned === true || s.accountStatus === 'revoked' || s.membershipStatus === 'resigned';
      if (isResigned) return false;
      if (String(s.id || '') === String(synthesizedId) || String(s._docId || '') === String(synthesizedId)) {
        return true;
      }
      if (ownerUid && [s.linkedUid, s.authUid, s.uid, s.id].filter(Boolean).map(String).includes(ownerUid)) {
        return true;
      }
      if (repEmail && [s.linkedEmail, s.email, s.invitationEmail, s.userId].map(normalizeEmail).includes(repEmail)) {
        return true;
      }
      if (
        fallbackRepName !== '대표자' &&
        String(s.name || '').trim() === fallbackRepName &&
        isCompanyAdminIdentity(s, effectiveCompanyInfo)
      ) {
        return true;
      }
      return false;
    });
    if (existingAdminIdx >= 0) {
      const existing = nextList[existingAdminIdx];
      const nextJobTitle = isRepresentativeTitle(existing.jobTitle) ? existing.jobTitle : '대표';
      const nextEmail = existing.email || repEmail || '';
      const nextLinkedEmail = existing.linkedEmail || repEmail || existing.email || '';
      const nextLinkedUid = existing.linkedUid || ownerUid || '';
      nextList[existingAdminIdx] = {
        ...existing,
        ...(cid ? { companyId: cid } : {}),
        isRepresentative: true,
        isCompanyAdmin: true,
        isMasterAdmin: true,
        role: 'admin',
        authRole: 'tenant_admin',
        jobTitle: nextJobTitle,
        email: nextEmail,
        linkedEmail: nextLinkedEmail,
        ...(nextLinkedUid ? { linkedUid: nextLinkedUid } : {}),
        accountStatus: existing.accountStatus || 'linked',
        permissions: { ...FULL_TENANT_ADMIN_PERMISSIONS, ...(existing.permissions || {}) }
      };
      changed = true;
    } else {
      changed = true;
      nextList.unshift({
        id: synthesizedId,
        _docId: synthesizedId,
        userId: repUserId,
        name: fallbackRepName,
        phone: (allowCurrentUserRepFallback ? currentUser.phone : '') || '',
        email: repEmail,
        linkedEmail: repEmail,
        linkedUid: ownerUid || '',
        role: 'admin',
        authRole: 'tenant_admin',
        jobTitle: '대표',
        department: '경영진',
        zone: '본사',
        warehouse: (allowCurrentUserRepFallback && currentUser?.warehouse && currentUser.warehouse !== '-') ? currentUser.warehouse : '기본 창고',
        isRepresentative: true,
        isCompanyAdmin: true,
        isMasterAdmin: true,
        accountStatus: 'linked',
        sequence: 1,
        permissions: { ...FULL_TENANT_ADMIN_PERMISSIONS },
        companyId: cid,
        _isSynthesizedRep: true,
        createdAt: '',
        updatedAt: ''
      });
    }
  }

  return {
    list: nextList,
    changed
  };
}

export function mergeSafeCurrentUserAfterStaffEdit(currentUser, savedStaff, companyInfo = null) {
  if (!currentUser || typeof currentUser !== 'object') return currentUser;
  if (!savedStaff || typeof savedStaff !== 'object') return currentUser;

  const isServerTenantAdmin = currentUser.authRole === 'tenant_admin';
  const isServerTenantStaff = currentUser.authRole === 'tenant_staff';
  const isRep = isServerTenantStaff
    ? false
    : (Boolean(currentUser.isRepresentative) || isInitialSignupRepresentative(currentUser, companyInfo) || isInitialSignupRepresentative(savedStaff, companyInfo));
  const isAdmin = isServerTenantStaff
    ? false
    : (isServerTenantAdmin || isRep || isCompanyAdminIdentity({ ...currentUser, ...savedStaff }, companyInfo));

  const editableFields = {};
  for (const key of [
    'name', 'phone', 'warehouse', 'warehouseId', 'zone', 'jobTitle',
    'hireDate', 'address', 'email', 'userId', 'sequence'
  ]) {
    if (savedStaff[key] !== undefined) {
      editableFields[key] = savedStaff[key];
    }
  }

  const nextRole = isServerTenantAdmin || isAdmin
    ? 'admin'
    : (isServerTenantStaff ? 'staff' : (currentUser.role || 'staff'));

  const nextPermissions = isAdmin
    ? { ...FULL_TENANT_ADMIN_PERMISSIONS, ...(currentUser.permissions || {}), ...(savedStaff.permissions || {}) }
    : { ...(currentUser.permissions || {}), ...(savedStaff.permissions || {}) };

  return {
    ...currentUser,
    ...editableFields,
    role: nextRole,
    authRole: currentUser.authRole || (isAdmin ? 'tenant_admin' : 'tenant_staff'),
    authUid: currentUser.authUid || currentUser.uid,
    companyId: currentUser.companyId,
    legacyId: currentUser.legacyId,
    isPlatformAdmin: currentUser.isPlatformAdmin,
    isTenantAdmin: isServerTenantAdmin || isAdmin,
    isRepresentative: isRep,
    isCompanyAdmin: isAdmin,
    isMasterAdmin: isAdmin || Boolean(currentUser.isMasterAdmin),
    isAdmin,
    representativeEmail: companyInfo?.representativeEmail || currentUser.representativeEmail || (isRep ? (editableFields.email || currentUser.email || '') : ''),
    permissions: nextPermissions,
    ...(isAdmin ? {
      allowAllEditDelete: true,
      allowSpecialPriceSave: true,
      allowPastDateSlip: true,
      allowPastDateDeposit: true,
      viewAllInventoryMovements: true,
      viewOtherWarehouseOrders: true,
      viewRecentActivity: true,
      deleteRecentActivity: true,
      viewCalendarSalesPurchases: true,
      showPurchasePrice: true,
      restrictPartnerSearch: false
    } : {})
  };
}

export function resolveStaffTargetDocId(companyId, editingStaff = null, staffData = {}, isNewStaff = false) {
  const cid = String(companyId || '').trim();
  const trimmedUserId = staffData?.userId ? String(staffData.userId).trim() : '';

  if (!isNewStaff && editingStaff && typeof editingStaff === 'object') {
    if (typeof editingStaff._docId === 'string' && editingStaff._docId.trim()) {
      return editingStaff._docId.trim();
    }
    if (
      editingStaff.linkedUid &&
      String(editingStaff.id || '').trim() &&
      String(editingStaff.id).trim() === String(editingStaff.linkedUid).trim()
    ) {
      return String(editingStaff.linkedUid).trim();
    }
    if (typeof editingStaff.id === 'string' && editingStaff.id.trim()) {
      return editingStaff.id.trim();
    }
  }

  return trimmedUserId
    ? `${cid}_${trimmedUserId}`
    : `${cid}_staff_${Date.now()}`;
}

export function buildSanitizedStaffSavePayload(
  companyId,
  editingStaff = null,
  staffData = {},
  isNewStaff = false,
  sanitizeFn = null
) {
  const cid = String(companyId || '').trim();
  const trimmedUserId = staffData?.userId ? String(staffData.userId).trim() : '';
  const targetDocId = resolveStaffTargetDocId(cid, editingStaff, staffData, isNewStaff);
  const stableId = isNewStaff
    ? (staffData?.id || Date.now())
    : (editingStaff?.id ?? staffData?.id ?? Date.now());

  const merged = {
    ...(isNewStaff ? {} : (editingStaff || {})),
    ...(staffData || {}),
    userId: trimmedUserId,
    id: stableId,
    _docId: targetDocId,
    companyId: cid,
    updatedAt: new Date().toISOString()
  };
  delete merged.password;

  const finalData = typeof sanitizeFn === 'function'
    ? sanitizeFn(merged)
    : Object.fromEntries(Object.entries(merged).filter(([, val]) => val !== undefined));

  return { finalData, targetDocId, trimmedUserId };
}

const STAFF_SYNC_POLICY_DENIAL_PATTERN = /해당 번들 쓰기 권한이 없습니다|승인된 회사 구성원만|승인 상태가 변경됐습니다|회사 소속 승인|로그인이 필요합니다|유효한 회사 식별자|마스터 데이터의 수정|해당 회사 데이터에 접근할 권한이 없습니다/;

export function isStaffSyncFallbackAllowedError(err) {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '');
  const msgLower = msg.toLowerCase();

  if (STAFF_SYNC_POLICY_DENIAL_PATTERN.test(msg)) {
    return false;
  }

  if (msgLower.includes('missing or insufficient permissions')) {
    return true;
  }
  if ((code === 'permission-denied' || code === 'firestore/permission-denied') && !/[가-힣]/.test(msg)) {
    return true;
  }
  if (
    code.includes('unavailable') ||
    code.includes('not-found') ||
    code.includes('internal') ||
    code.includes('deadline-exceeded') ||
    code.includes('cancelled')
  ) {
    return true;
  }
  if (
    msgLower.includes('failed to fetch') ||
    msgLower.includes('networkerror') ||
    msgLower.includes('load failed') ||
    msgLower.includes('cors') ||
    msg.includes('Firestore 연결이 초기화되지 않았습니다') ||
    msgLower.includes('unsupported field value')
  ) {
    return true;
  }

  return false;
}
