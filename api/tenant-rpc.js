import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  canReadCollection,
  canWriteCollection,
  hasCapability,
  publicBusiness,
  directoryProjection
} from '../functions/tenantPolicy.js';
import {
  handleRegisterNewTenantDirect,
  handleGetMyRegistrationStatus,
  handleListMembershipRequests,
  handleApproveMembership,
  handleListPlatformCompanies,
  handleGetPlatformCompaniesStorage,
  handleUpdatePlatformCompany,
  handleCreatePlatformCompany,
  handleDeleteCompanyPermanently,
  handleGetCompanySignupReport,
  handleGetSystemConfig,
  handleUpdateSystemConfig
} from '../functions/vercelPlatformHandlers.js';
import {
  handleRequestStaffConnection,
  handleListStaffConnectionRequests,
  handleConnectStaffAccount,
  handleCreateStaffInvitation,
  handleAcceptInvitation,
  handleUpdateMembership,
  handleRevokeStaffAccess
} from '../functions/vercelStaffHandlers.js';

const ADMIN_APP_NAME = 'vercel-tenant-rpc-admin';
const PLATFORM_ADMIN_UIDS = new Set(['BL1Rp07y5CXPIVJhhiiajfgljN63']);
const PLATFORM_ADMIN_GOOGLE_EMAILS = new Set(['windpino@gmail.com']);
const READABLE_SETTINGS = [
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
  'payablesConfig',
  'mobileSettingsPresets'
];

const RESET_BUNDLE_COLLECTIONS = [
  'products',
  'partners',
  'warehouses',
  'categories',
  'staffList',
  'schedules',
  'accounts',
  'vehicles',
  'vehicleLogs',
  'specialPrices',
  'purchaseInvoices',
  'purchaseOrders',
  'salesInvoices',
  'salesOrders',
  'quotations',
  'expenses',
  'inventoryAdjustments',
  'inventoryTransferHistory',
  'actionLogs'
];

const KNOWN_OPERATIONAL_SUBCOLLECTIONS = [
  'bundles',
  'metadata',
  'settings',
  'systemSettings',
  'userSettings',
  'products',
  'partners',
  'warehouses',
  'categories',
  'staffList',
  'schedules',
  'scheduleTypes',
  'schedule_types',
  'accounts',
  'vehicles',
  'vehicleLogs',
  'specialPrices',
  'purchaseInvoices',
  'purchaseOrders',
  'salesInvoices',
  'salesOrders',
  'quotations',
  'expenses',
  'inventoryAdjustments',
  'inventoryTransferHistory',
  'inventoryCounts',
  'operations',
  'actionLogs',
  'deletedLogs',
  'activityLogs',
  'staffZones',
  'staffJobTitles',
  'deliveryNotes',
  'stockLogs',
  'partnerOrders',
  'payments'
];

const PRESERVED_SUBCOLLECTIONS = new Set(['serverBackups', 'billing', 'compliance', 'userDashboardConfig']);
const PRESERVED_SETTINGS_DOCS = new Set(['licenseData', 'backupSettings']);
const ALLOWED_CLEAR_COLLECTIONS = new Set([
  'partners',
  'products',
  'salesInvoices',
  'purchaseInvoices',
  'salesOrders',
  'purchaseOrders',
  'quotations',
  'inventoryTransferHistory',
  'inventoryAdjustments',
  'expenses',
  'actionLogs',
  'schedules',
  'warehouses',
  'vehicles',
  'vehicleLogs',
  'accounts',
  'specialPrices'
]);

const TENANT_ADMIN_SESSION_PERMS = {
  ALL: true,
  orders: true, loading: true, delivery: true, invoices: true, inventory: true, catalog: true, reports: true,
  sales: true, purchase: true, product: true, warehouse: true, partner: true, account: true, schedule: true, report: true,
  staff: true, settings: true, license: true,
  '직원관리': true, '직원등록': true, '창고관리': true, '차량관리': true,
  '거래처등록': true, '거래처관리': true, '거래처등록/관리': true,
  '품목등록': true, '품목관리': true, '품목등록/관리': true,
  '특별단가관리': true, '거래처별 특별단가 관리': true,
  '실재고 입력': true, '재고이동': true, '재고조정 (손실처리)': true, '재고 불일치 현황': true, '재고보고서': true,
  '일자별 재고현황': true, '최종 재고': true, '매입처별 재고현황': true, '창고별 기초재고 일괄설정': true,
  '매출전표': true, '매출 전표': true, '매출전표내역': true, '매출원장': true, '매출처 미수금현황': true,
  '수주': true, '수주 등록': true, '수주목록': true, '견적서': true, '견적서 관리': true,
  '매입전표': true, '매입전표 등록': true, '매입원장': true, '매입전표 관리': true, '매입처미지급현황': true, '발주': true, '발주 등록': true,
  '입금전표발행': true, '출금전표발행': true, '계좌관리': true, '입출금보고서': true, '결산보고서': true,
  '일자별 입출금 현황': true, '계좌별 입출금 현황': true, '금전출납부': true, '경비출금': true,
  '일정': true, '일정추가': true, '매출보고서': true, '종합매출보고서': true, '수주보고서': true,
  '전표수정/삭제 보고서': true, '직원 실적 보고서': true, '미수금 보고서': true, '미수금관리': true,
  '세금신고 지원 보고서': true, '전표 변경 삭제 현황': true, '최근 처리 현황': true, '최근 처리 현황 보고서': true, '최근 처리 이력 삭제 권한': true,
  '데이터 전체 저장/불러오기/삭제': true, '거래처 엑셀파일로 저장/불러오기/삭제': true,
  '품목 엑셀파일로 저장/불러오기/삭제': true, '재고이동 내역 저장/불러오기/삭제': true,
  '매출처원장 저장/불러오기/삭제': true, '매입처원장 저장/불러오기/삭제': true, '구글스프레드시트 연동': true,
  '거래처몰': true, '환경설정': true, '회사/시스템 환경설정': true, '정품등록': true,
  '모바일_수주': true, '모바일_상차': true, '모바일_재고이동': true, '모바일_매출전표발행': true, '모바일_상품등록': true, '모바일_거래처등록': true,
  '상품금액노출': true, '발주_상품금액노출': true, '타창고주문확인': true,
  '과거일자 전표발행': true, '과거일자 입금전표발행': true, '대시보드 달력 매입매출표기': true, '달력 매입매출표기': true,
  viewAllInventoryMovements: true, allowSpecialPriceSave: true, allowAllEditDelete: true, viewOtherWarehouseOrders: true,
  viewRecentActivity: true, deleteRecentActivity: true, allowPastDateSlip: true, allowPastDateDeposit: true,
  viewCalendarSalesPurchases: true, showPurchasePrice: true
};

class RpcError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getAdminInstances() {
  const existing = getApps().find((a) => a.name === ADMIN_APP_NAME);
  if (existing) {
    return { adminAuth: getAuth(existing), adminDb: getFirestore(existing) };
  }

  let serviceAccount = null;
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch {
      return null;
    }
  } else if (
    process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY
  ) {
    serviceAccount = {
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: String(process.env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n')
    };
  } else if (process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    const app = initializeApp(
      { projectId: process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'demo-linker-auth' },
      ADMIN_APP_NAME
    );
    return { adminAuth: getAuth(app), adminDb: getFirestore(app) };
  }

  if (!serviceAccount) return null;
  const app = initializeApp({ credential: cert(serviceAccount) }, ADMIN_APP_NAME);
  return { adminAuth: getAuth(app), adminDb: getFirestore(app) };
}

const active = (data) => data?.status === 'active';
const id = (v) => {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(v)) {
    throw new RpcError(400, 'invalid-argument', '잘못된 식별자입니다.');
  }
  return v;
};
const bundleBase = (name) => String(name || '').replace(/_chunk_\d+$/, '');

function isPlatformSuperAdmin(uid, platformData, decoded, account) {
  const email = String(decoded?.email || account?.email || '').toLowerCase().trim();
  const isVerifiedGoogleSuper =
    PLATFORM_ADMIN_GOOGLE_EMAILS.has(email) &&
    decoded?.email_verified === true &&
    account?.emailVerified === true;
  const hasClaim =
    decoded?.superAdmin === true ||
    decoded?.platform_admin === true ||
    decoded?.role === 'super_admin';
  return (
    PLATFORM_ADMIN_UIDS.has(uid) ||
    isVerifiedGoogleSuper ||
    hasClaim ||
    (active(platformData) && ['super_admin', 'platform_admin'].includes(platformData.role))
  );
}

function legacyPath(data) {
  const parts = String(data?.path || '').split('/');
  if (
    parts.length < 2 ||
    parts.length > 4 ||
    parts[0] !== 'companies' ||
    parts[1] !== data?.companyId ||
    parts.some((p) => !p || p === '.' || p === '..')
  ) {
    throw new RpcError(400, 'invalid-argument', '회사 내부의 허용된 경로만 사용할 수 있습니다.');
  }
  return parts;
}

function checkAccess(ctx, parts, write = false) {
  const col = parts[2];
  const key = parts[3];
  if (parts.length === 2) {
    if (write && ctx.m.role !== 'tenant_admin') {
      throw new RpcError(403, 'permission-denied', '회사 관리자 권한이 필요합니다.');
    }
    return;
  }
  if (col === 'bundles') {
    if (!key) throw new RpcError(403, 'permission-denied', '번들 목록 접근은 허용되지 않습니다.');
    if (!(write ? canWriteCollection(ctx.m, bundleBase(key)) : canReadCollection(ctx.m, bundleBase(key)))) {
      throw new RpcError(403, 'permission-denied', '해당 번들 권한이 없습니다.');
    }
    return;
  }
  if (col === 'metadata' && key === 'syncState') return;
  if (col === 'userDashboardConfig') {
    const rawOwn = [
      ctx.uid,
      ctx.m?.legacyId,
      ctx.userId,
      ctx.actorName,
      ctx.email,
      ctx.emailPrefix,
      ctx.staffId,
      ...(Array.isArray(ctx.extraOwnKeys) ? ctx.extraOwnKeys : [])
    ].filter(Boolean).map((v) => String(v).trim());
    const ownKeys = new Set();
    for (const v of rawOwn) {
      ownKeys.add(v);
      ownKeys.add(v.toLowerCase());
    }
    const reqKey = String(key || '').trim();
    if (!reqKey || (!ownKeys.has(reqKey) && !ownKeys.has(reqKey.toLowerCase()))) {
      throw new RpcError(403, 'permission-denied', '본인의 대시보드 설정만 접근할 수 있습니다.');
    }
    return;
  }
  if (col === 'settings' && READABLE_SETTINGS.includes(key)) {
    if (['inventory', 'physicalInventory'].includes(key)) {
      if (!hasCapability(ctx.m, write ? ['inventory', 'invoices', 'orders', 'loading', 'delivery'] : ['inventory', 'invoices', 'orders', 'loading', 'delivery', 'reports'])) {
        throw new RpcError(403, 'permission-denied', '재고 설정 권한이 없습니다.');
      }
      return;
    }
    if (['cashBookData', 'receivablesConfig', 'payablesConfig'].includes(key)) {
      if (!hasCapability(ctx.m, ['invoices', 'reports'])) {
        throw new RpcError(403, 'permission-denied', '회계 설정 권한이 없습니다.');
      }
      return;
    }
    if (key === 'mobileSettingsPresets') {
      return;
    }
    if (write && ctx.m.role !== 'tenant_admin') {
      throw new RpcError(403, 'permission-denied', '설정 변경 권한이 없습니다.');
    }
    return;
  }
  if (['staffList', 'partners'].includes(col) && (write ? canWriteCollection(ctx.m, col) : canReadCollection(ctx.m, col))) {
    return;
  }
  throw new RpcError(403, 'permission-denied', '이 경로는 서버 연결 경로에서 허용되지 않습니다.');
}

async function resolveTenantContext(adminDb, account, decoded, data, options = {}) {
  const cid = id(data?.companyId);
  const membershipRef = adminDb.doc(`authz/${account.uid}/companies/${cid}`);
  const companyRef = adminDb.doc(`companies/${cid}`);
  const platformRef = adminDb.doc(`platformAccess/${account.uid}`);
  const [mSnap, cSnap, pSnap] = typeof adminDb.getAll === 'function'
    ? await adminDb.getAll(membershipRef, companyRef, platformRef)
    : await Promise.all([membershipRef.get(), companyRef.get(), platformRef.get()]);

  const companyData = cSnap.data();
  const isSuper = isPlatformSuperAdmin(account.uid, pSnap.exists ? pSnap.data() : null, decoded, account);

  const email = String(account.email || '').trim();
  const emailPrefix = email.includes('@') ? email.split('@')[0].trim() : '';

  let memData = mSnap.data();
  if (!active(memData) || memData.companyId !== cid || !['tenant_admin', 'tenant_staff'].includes(memData.role)) {
    if (isSuper && active(companyData)) {
      memData = {
        uid: account.uid,
        companyId: cid,
        role: 'tenant_admin',
        status: 'active',
        isPlatformAdmin: true,
        isPlatformSupportMode: true,
        isCompanyAdmin: true,
        isMasterAdmin: true,
        permissions: TENANT_ADMIN_SESSION_PERMS
      };
      return {
        uid: account.uid,
        cid,
        m: memData,
        company: companyData,
        actorName: pSnap.data()?.name || account.displayName || '슈퍼관리자',
        userId: String(pSnap.data()?.userId || email || account.uid),
        email,
        emailPrefix,
        extraOwnKeys: [account.displayName, pSnap.data()?.userId].filter(Boolean),
        isPlatformSupport: true
      };
    }
    throw new RpcError(403, 'permission-denied', '승인된 회사 구성원만 접근할 수 있습니다.');
  }

  if (!active(companyData)) {
    throw new RpcError(403, 'permission-denied', '승인된 회사 구성원만 접근할 수 있습니다.');
  }

  // tenant_admin은 전체 권한이므로 단순 번들/설정 조회 시 불필요한 staffList 추가 조회를 생략
  if (options?.skipStaffLookupForAdmin && memData.role === 'tenant_admin') {
    return {
      uid: account.uid,
      cid,
      m: memData,
      company: companyData,
      actorName: companyData?.ceo || account.displayName || '관리자',
      userId: String(memData?.userId || ''),
      email,
      emailPrefix,
      extraOwnKeys: [account.displayName, memData?.userId].filter(Boolean),
      isPlatformSupport: false
    };
  }

  let staffData = null;
  if (typeof memData.legacyId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(memData.legacyId)) {
    const profile = await adminDb.doc(`companies/${cid}/staffList/${memData.legacyId}`).get();
    if (profile.exists) staffData = profile.data() || {};
  }
  if (!staffData) {
    const q = await adminDb.collection(`companies/${cid}/staffList`).where('linkedUid', '==', account.uid).limit(1).get();
    if (!q.empty) staffData = q.docs[0].data() || {};
  }
  if (!staffData) {
    if (memData.role === 'tenant_admin') {
      return {
        uid: account.uid,
        cid,
        m: memData,
        company: companyData,
        actorName: companyData?.ceo || account.displayName || '관리자',
        userId: String(memData?.userId || ''),
        email,
        emailPrefix,
        extraOwnKeys: [account.displayName, memData?.userId].filter(Boolean),
        isPlatformSupport: false
      };
    }
    throw new RpcError(412, 'failed-precondition', '연결된 직원 문서가 없습니다.');
  }
  return {
    uid: account.uid,
    cid,
    m: memData,
    company: companyData,
    actorName: staffData.name,
    userId: String(staffData?.userId || memData?.userId || ''),
    staffId: staffData?.id || '',
    email,
    emailPrefix,
    extraOwnKeys: [account.displayName, memData?.userId, staffData?.email].filter(Boolean),
    isPlatformSupport: false
  };
}

function buildSessionUser(uid, cid, membership, profile, company = null, accountEmail = '') {
  const safe = {};
  for (const key of ['id', 'userId', 'name', 'jobTitle', 'warehouse', 'phone', 'email', 'zone']) {
    if (profile?.[key] !== undefined) safe[key] = profile[key];
  }
  const isTenantAdminRole = membership.role === 'tenant_admin';
  const repEmail = String(company?.representativeEmail || company?.email || '').toLowerCase().trim();
  const userEmail = String(accountEmail || profile?.linkedEmail || profile?.email || '').toLowerCase().trim();
  const isRepresentative = Boolean(
    isTenantAdminRole && (
      (company?.ownerUid && String(company.ownerUid) === String(uid)) ||
      (repEmail && userEmail && repEmail === userEmail) ||
      profile?.isRepresentative === true
    )
  );
  const resolvedJobTitle = isRepresentative
    ? (['대표', '대표자', '대표이사'].includes(safe.jobTitle) ? safe.jobTitle : '대표')
    : (isTenantAdminRole ? (safe.jobTitle || '관리자') : safe.jobTitle);

  const staffPermissions = {
    ...(membership.permissions || {}),
    sales: ['orders', 'loading', 'delivery', 'invoices'].some((k) => membership.permissions?.[k] === true),
    purchase: membership.permissions?.invoices === true,
    product: membership.permissions?.catalog === true,
    warehouse: membership.permissions?.catalog === true,
    partner: membership.permissions?.orders === true,
    account: membership.permissions?.invoices === true,
    schedule: membership.permissions?.orders === true,
    report: membership.permissions?.reports === true
  };

  return {
    ...safe,
    ...(resolvedJobTitle ? { jobTitle: resolvedJobTitle } : {}),
    ...(userEmail && !safe.email ? { email: userEmail } : {}),
    id: safe.id || membership.legacyId || uid,
    userId: safe.userId || membership.legacyId || uid,
    authUid: uid,
    companyId: cid,
    legacyId: membership.legacyId,
    partnerId: membership.partnerId || null,
    role: ({ tenant_admin: 'admin', tenant_staff: 'staff', partner: 'partner', platform_admin: 'super_admin' })[membership.role],
    authRole: membership.role,
    isTenantAdmin: isTenantAdminRole,
    isCompanyAdmin: isTenantAdminRole,
    isMasterAdmin: isTenantAdminRole,
    isAdmin: isTenantAdminRole,
    isRepresentative,
    ...(repEmail || (isRepresentative && userEmail) ? { representativeEmail: repEmail || userEmail } : {}),
    permissions: isTenantAdminRole ? { ...TENANT_ADMIN_SESSION_PERMS, ...(membership.permissions || {}) } : staffPermissions,
    ...(isTenantAdminRole ? {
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
    } : {}),
    status: 'active',
    isPlatformAdmin: membership.role === 'platform_admin'
  };
}

async function handleAuthSession(adminDb, account, decoded, data) {
  const cid = id(data?.companyId);
  const pSnap = await adminDb.doc(`platformAccess/${account.uid}`).get();
  const pData = pSnap.exists ? pSnap.data() : null;
  const isSuper = isPlatformSuperAdmin(account.uid, pData, decoded, account);

  if (cid === 'linker_x_hq') {
    const isOps = active(pData) && ['support', 'subscription', 'developer', 'super_admin', 'platform_admin'].includes(pData.role);
    if (!isSuper && !isOps) {
      throw new RpcError(403, 'permission-denied', '플랫폼 운영팀 권한이 필요합니다.');
    }
    return {
      authUid: account.uid,
      companyId: 'linker_x_hq',
      companyName: '링커엑스(Linker X) 본사 운영팀',
      role: isSuper ? 'super_admin' : pData.role,
      authRole: isSuper ? 'platform_admin' : 'platform_ops',
      isPlatformAdmin: isSuper,
      isPlatformStaff: true,
      name: pData?.name || account.displayName || '운영자',
      email: account.email,
      permissions: pData?.permissions || {},
      status: 'active'
    };
  }

  const [mSnap, cSnap] = await Promise.all([
    adminDb.doc(`authz/${account.uid}/companies/${cid}`).get(),
    adminDb.doc(`companies/${cid}`).get()
  ]);
  const membership = mSnap.data();
  const companyData = cSnap.data();

  if (!active(membership) || !active(companyData) || membership.companyId !== cid) {
    if (isSuper && active(companyData)) {
      return {
        authUid: account.uid,
        id: account.uid,
        userId: pData?.userId || account.email || account.uid,
        companyId: cid,
        companyName: companyData?.name || cid,
        role: 'super_admin',
        authRole: 'platform_admin',
        isPlatformAdmin: true,
        isPlatformSupportMode: true,
        isTenantAdmin: true,
        isCompanyAdmin: true,
        isMasterAdmin: true,
        isAdmin: true,
        name: pData?.name || account.displayName || '슈퍼관리자',
        email: account.email,
        permissions: { ...TENANT_ADMIN_SESSION_PERMS },
        status: 'active'
      };
    }
    throw new RpcError(403, 'permission-denied', '회사 소속 승인 또는 사용 상태를 확인해 주세요.');
  }

  const kind = membership.role === 'partner' ? 'partners' : 'staffList';
  let profile = null;
  if (typeof membership.legacyId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(membership.legacyId)) {
    const snap = await adminDb.doc(`companies/${cid}/${kind}/${membership.legacyId}`).get();
    if (snap.exists) profile = snap.data();
  }
  if (!profile && kind === 'staffList') {
    const q = await adminDb.collection(`companies/${cid}/staffList`).where('linkedUid', '==', account.uid).limit(1).get();
    if (!q.empty) profile = q.docs[0].data();
  }
  if (!profile && membership.role === 'tenant_admin') {
    profile = { id: account.uid, userId: membership.userId || account.uid, name: companyData?.ceo || account.displayName || '관리자', email: account.email };
  }
  if (!profile) {
    throw new RpcError(412, 'failed-precondition', '연결된 업무 계정이 없습니다.');
  }
  return buildSessionUser(account.uid, cid, membership, profile, companyData, account.email || '');
}

async function handleGetMyWorkspaces(adminDb, account, decoded) {
  const uid = account.uid;
  const email = String(account.email || '').toLowerCase().trim();
  const workspaces = [];

  const pSnap = await adminDb.doc(`platformAccess/${uid}`).get();
  const pData = pSnap.exists ? pSnap.data() : null;
  const isSuper = isPlatformSuperAdmin(uid, pData, decoded, account);
  const isOps = active(pData) && ['support', 'subscription', 'developer', 'super_admin', 'platform_admin'].includes(pData.role);
  if (isSuper || isOps) {
    const role = isSuper ? 'super_admin' : pData.role;
    workspaces.push({
      companyId: 'linker_x_hq',
      companyName: '링커엑스(Linker X) 본사 운영팀',
      role,
      authRole: isSuper ? 'platform_admin' : 'platform_ops',
      isPlatformStaff: true,
      isSuperAdmin: isSuper,
      type: 'platform_ops',
      roleLabel: role === 'super_admin' ? '최고 운영 관리자 (슈퍼관리자)' : '운영팀 담당자'
    });
  }

  const membershipsSnap = await adminDb.collection(`authz/${uid}/companies`).where('status', '==', 'active').limit(20).get();
  for (const docSnap of membershipsSnap.docs) {
    const mem = docSnap.data();
    const compDoc = await adminDb.doc(`companies/${mem.companyId}`).get();
    const compData = compDoc.data();
    if (active(compData)) {
      const isPartner = mem.role === 'partner';
      let partnerName = '';
      if (isPartner && mem.partnerId) {
        const partnerDoc = await adminDb.doc(`companies/${mem.companyId}/partners/${mem.partnerId}`).get();
        partnerName = partnerDoc.data()?.name || mem.partnerId;
      }
      workspaces.push({
        companyId: mem.companyId,
        companyName: compData.name || mem.companyId,
        role: mem.role === 'tenant_admin' ? 'admin' : isPartner ? 'partner' : 'staff',
        authRole: mem.role,
        isTenantAdmin: mem.role === 'tenant_admin',
        type: isPartner ? 'partner_order' : 'company_work',
        roleLabel: mem.role === 'tenant_admin' ? '회사 관리자 (Admin)' : isPartner ? `거래처 주문 (${partnerName || '고객사'})` : '직원 (Staff)',
        partnerId: mem.partnerId || null,
        partnerName: partnerName || null
      });
    }
  }

  let pendingInvitations = [];
  if (email) {
    const invSnap = await adminDb.collection('invitations')
      .where('targetEmail', '==', email)
      .where('status', '==', 'pending')
      .limit(10)
      .get();
    pendingInvitations = invSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  let pendingStaffConnections = [];
  try {
    const pendingSnap = await adminDb.collection(`authz/${uid}/pendingConnections`).get();
    if (pendingSnap && !pendingSnap.empty) {
      pendingStaffConnections = pendingSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((r) => r.status === 'pending')
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    }
  } catch (e) {
    console.warn('[handleGetMyWorkspaces] pendingConnections warning:', e?.message || e);
  }

  return { workspaces, pendingInvitations, pendingStaffConnections, isPlatformAdmin: isSuper };
}

function projectTenantDoc(ctx, parts, raw, docId) {
  const col = parts[2];
  let result = publicBusiness(raw);
  if (['staffList', 'partners'].includes(col)) {
    result = directoryProjection(col, { ...raw, _docId: docId, companyId: ctx.cid }, ctx.m, ctx.actorName);
  }
  if (col === 'bundles') {
    const base = bundleBase(parts[3]);
    const list = raw?.list || raw?.items;
    if (Array.isArray(list)) {
      const projected = list
        .map((x) => directoryProjection(base, { ...x, companyId: ctx.cid }, ctx.m, ctx.actorName))
        .filter(Boolean);
      result = { ...result, list: projected };
      if (Array.isArray(raw?.items)) result.items = projected;
    }
  }
  if (col === 'metadata' && result && typeof result === 'object') {
    result = Object.fromEntries(Object.entries(result).filter(([k]) => canReadCollection(ctx.m, k)));
  }
  return result;
}

async function handleTenantRead(adminDb, account, decoded, data) {
  const ctx = await resolveTenantContext(adminDb, account, decoded, data, { skipStaffLookupForAdmin: true });
  const parts = legacyPath(data);
  checkAccess(ctx, parts, false);
  const path = parts.join('/');

  if (parts.length === 3) {
    const snap = await adminDb.collection(path).limit(2001).get();
    if (snap.size > 2000) {
      throw new RpcError(429, 'resource-exhausted', '분할 조회가 필요한 데이터입니다.');
    }
    return {
      docs: snap.docs.map((d) => ({ id: d.id, data: projectTenantDoc(ctx, parts, d.data(), d.id) })).filter((d) => d.data !== null)
    };
  }
  const snapshot = await adminDb.doc(path).get();
  if (!snapshot.exists) return { exists: false, id: parts.at(-1) };
  const value = projectTenantDoc(ctx, parts, snapshot.data(), snapshot.id);
  return { exists: value !== null, id: snapshot.id, data: value };
}

async function handleTenantReadBatch(adminDb, account, decoded, data) {
  const rawPaths = Array.isArray(data?.paths) ? data.paths : [];
  if (rawPaths.length === 0) return { docs: {} };
  if (rawPaths.length > 30) {
    throw new RpcError(400, 'invalid-argument', '일괄 조회는 한 번에 최대 30개 문서까지 가능합니다.');
  }

  const ctx = await resolveTenantContext(adminDb, account, decoded, data, { skipStaffLookupForAdmin: true });
  const entries = rawPaths.map((p) => {
    const parts = legacyPath({ companyId: ctx.cid, path: p });
    if (parts.length % 2 !== 0) {
      throw new RpcError(400, 'invalid-argument', '일괄 조회는 문서 경로만 지원합니다.');
    }
    checkAccess(ctx, parts, false);
    const normalizedPath = parts.join('/');
    return { rawPath: String(p), path: normalizedPath, parts, ref: adminDb.doc(normalizedPath) };
  });

  const snapshots = typeof adminDb.getAll === 'function'
    ? await adminDb.getAll(...entries.map((e) => e.ref))
    : await Promise.all(entries.map((e) => e.ref.get()));

  const docs = {};
  snapshots.forEach((snapshot, idx) => {
    const entry = entries[idx];
    if (!snapshot || !snapshot.exists) {
      docs[entry.rawPath] = { exists: false, id: entry.parts.at(-1) };
      return;
    }
    const value = projectTenantDoc(ctx, entry.parts, snapshot.data(), snapshot.id);
    docs[entry.rawPath] = { exists: value !== null, id: snapshot.id, data: value };
  });

  return { docs };
}

async function handleTenantWrite(adminDb, account, decoded, data) {
  const cid = id(data?.companyId);
  const parts = legacyPath({ ...data, companyId: cid });
  if (parts.length % 2 !== 0) {
    throw new RpcError(400, 'invalid-argument', '문서 경로가 필요합니다.');
  }
  const col = parts[2];
  const input = data?.data;
  if (!input || Array.isArray(input) || typeof input !== 'object') {
    throw new RpcError(400, 'invalid-argument', '문서 객체가 필요합니다.');
  }
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > 800000) {
    throw new RpcError(413, 'resource-exhausted', '요청 데이터가 너무 큽니다.');
  }
  if (!['set', 'update'].includes(data?.operation)) {
    throw new RpcError(400, 'invalid-argument', '지원되지 않는 변경입니다.');
  }

  let safe = publicBusiness(input);
  if (col === 'bundles' && Array.isArray(safe.list)) {
    safe.list = safe.list.map((item) => ({ ...item, companyId: cid }));
  }
  if (['staffList', 'partners'].includes(col)) {
    safe = { ...safe, companyId: cid };
  }
  if (parts.length === 2) {
    const allowed = ['name', 'address', 'phone', 'managerContact', 'ceo', 'ceoName', 'businessNo', 'updatedAt'];
    if (Object.keys(safe).some((k) => !allowed.includes(k))) {
      throw new RpcError(403, 'permission-denied', '회사 상태·권한·구독 변경은 이 경로에서 허용되지 않습니다.');
    }
  }

  const ref = adminDb.doc(parts.join('/'));
  const membershipRef = adminDb.doc(`authz/${account.uid}/companies/${cid}`);
  const companyRef = adminDb.doc(`companies/${cid}`);
  const platformRef = adminDb.doc(`platformAccess/${account.uid}`);

  await adminDb.runTransaction(async (tx) => {
    const [currentMemberSnap, currentCompanySnap, currentPlatformSnap] = typeof tx.getAll === 'function'
      ? await tx.getAll(membershipRef, companyRef, platformRef)
      : await Promise.all([tx.get(membershipRef), tx.get(companyRef), tx.get(platformRef)]);

    const currentCompany = currentCompanySnap.data();
    if (!active(currentCompany)) {
      throw new RpcError(403, 'permission-denied', '승인 상태가 변경됐습니다.');
    }

    let currentMember = currentMemberSnap.data();
    const isSuper = isPlatformSuperAdmin(account.uid, currentPlatformSnap.exists ? currentPlatformSnap.data() : null, decoded, account);
    if (!active(currentMember) || currentMember.companyId !== cid || !['tenant_admin', 'tenant_staff'].includes(currentMember.role)) {
      if (isSuper) {
        currentMember = {
          uid: account.uid,
          companyId: cid,
          role: 'tenant_admin',
          status: 'active',
          isPlatformAdmin: true,
          isPlatformSupportMode: true,
          isCompanyAdmin: true,
          isMasterAdmin: true,
          permissions: TENANT_ADMIN_SESSION_PERMS
        };
      } else {
        throw new RpcError(403, 'permission-denied', '승인 상태가 변경됐습니다.');
      }
    }

    const current = { uid: account.uid, cid, m: currentMember, company: currentCompany };
    checkAccess(current, parts, true);
    if (['staffList', 'partners'].includes(col)) {
      const existing = await tx.get(ref);
      if (existing.exists) {
        for (const key of ['id', 'userId']) {
          if (safe[key] !== undefined && existing.data()[key] !== undefined && String(safe[key]) !== String(existing.data()[key])) {
            throw new RpcError(403, 'permission-denied', '기존 계정 식별자를 변경할 수 없습니다.');
          }
        }
      }
    }
    if (col === 'metadata' && Object.keys(safe).some((k) => !canWriteCollection(current.m, k))) {
      throw new RpcError(403, 'permission-denied', '허용되지 않은 동기화 항목입니다.');
    }
    if (data.operation === 'update' || parts.length === 2) {
      tx.update(ref, safe);
    } else {
      tx.set(ref, safe, { merge: data.merge === true });
    }
  });

  return { ok: true };
}

async function handleTenantWriteBatch(adminDb, account, decoded, data) {
  const cid = id(data?.companyId);
  const rawWrites = Array.isArray(data?.writes) ? data.writes : [];
  if (rawWrites.length === 0) return { ok: true, count: 0 };
  if (rawWrites.length > 10) {
    throw new RpcError(400, 'invalid-argument', '일괄 저장은 한 번에 최대 10개 문서까지 가능합니다.');
  }

  let totalBytes = 0;
  const prepared = rawWrites.map((w) => {
    const parts = legacyPath({ companyId: cid, path: w?.path });
    if (parts.length % 2 !== 0) {
      throw new RpcError(400, 'invalid-argument', '문서 경로가 필요합니다.');
    }
    const col = parts[2];
    const input = w?.data;
    if (!input || Array.isArray(input) || typeof input !== 'object') {
      throw new RpcError(400, 'invalid-argument', '문서 객체가 필요합니다.');
    }
    const bytes = Buffer.byteLength(JSON.stringify(input), 'utf8');
    if (bytes > 800000) {
      throw new RpcError(413, 'resource-exhausted', '요청 데이터가 너무 큽니다.');
    }
    totalBytes += bytes;
    if (totalBytes > 2500000) {
      throw new RpcError(413, 'resource-exhausted', '일괄 요청 데이터가 너무 큽니다.');
    }
    if (!['set', 'update'].includes(w?.operation)) {
      throw new RpcError(400, 'invalid-argument', '지원되지 않는 변경입니다.');
    }

    let safe = publicBusiness(input);
    if (col === 'bundles' && Array.isArray(safe.list)) {
      safe.list = safe.list.map((item) => ({ ...item, companyId: cid }));
    }
    if (['staffList', 'partners'].includes(col)) {
      safe = { ...safe, companyId: cid };
    }
    if (parts.length === 2) {
      const allowed = ['name', 'address', 'phone', 'managerContact', 'ceo', 'ceoName', 'businessNo', 'updatedAt'];
      if (Object.keys(safe).some((k) => !allowed.includes(k))) {
        throw new RpcError(403, 'permission-denied', '회사 상태·권한·구독 변경은 이 경로에서 허용되지 않습니다.');
      }
    }
    return {
      parts,
      col,
      safe,
      operation: w.operation,
      merge: w.merge === true,
      ref: adminDb.doc(parts.join('/'))
    };
  });

  const membershipRef = adminDb.doc(`authz/${account.uid}/companies/${cid}`);
  const companyRef = adminDb.doc(`companies/${cid}`);
  const platformRef = adminDb.doc(`platformAccess/${account.uid}`);

  await adminDb.runTransaction(async (tx) => {
    const [currentMemberSnap, currentCompanySnap, currentPlatformSnap] = typeof tx.getAll === 'function'
      ? await tx.getAll(membershipRef, companyRef, platformRef)
      : await Promise.all([tx.get(membershipRef), tx.get(companyRef), tx.get(platformRef)]);

    const currentCompany = currentCompanySnap.data();
    if (!active(currentCompany)) {
      throw new RpcError(403, 'permission-denied', '승인 상태가 변경됐습니다.');
    }

    let currentMember = currentMemberSnap.data();
    const isSuper = isPlatformSuperAdmin(account.uid, currentPlatformSnap.exists ? currentPlatformSnap.data() : null, decoded, account);
    if (!active(currentMember) || currentMember.companyId !== cid || !['tenant_admin', 'tenant_staff'].includes(currentMember.role)) {
      if (isSuper) {
        currentMember = {
          uid: account.uid,
          companyId: cid,
          role: 'tenant_admin',
          status: 'active',
          isPlatformAdmin: true,
          isPlatformSupportMode: true,
          isCompanyAdmin: true,
          isMasterAdmin: true,
          permissions: TENANT_ADMIN_SESSION_PERMS
        };
      } else {
        throw new RpcError(403, 'permission-denied', '승인 상태가 변경됐습니다.');
      }
    }

    const current = { uid: account.uid, cid, m: currentMember, company: currentCompany };

    // Perform all permission & existing-doc checks BEFORE any tx.set/tx.update
    for (const item of prepared) {
      checkAccess(current, item.parts, true);
      if (item.col === 'metadata' && Object.keys(item.safe).some((k) => !canWriteCollection(current.m, k))) {
        throw new RpcError(403, 'permission-denied', '허용되지 않은 동기화 항목입니다.');
      }
      if (['staffList', 'partners'].includes(item.col)) {
        const existing = await tx.get(item.ref);
        if (existing.exists) {
          for (const key of ['id', 'userId']) {
            if (item.safe[key] !== undefined && existing.data()[key] !== undefined && String(item.safe[key]) !== String(existing.data()[key])) {
              throw new RpcError(403, 'permission-denied', '기존 계정 식별자를 변경할 수 없습니다.');
            }
          }
        }
      }
    }

    for (const item of prepared) {
      if (item.operation === 'update' || item.parts.length === 2) {
        tx.update(item.ref, item.safe);
      } else {
        tx.set(item.ref, item.safe, { merge: item.merge });
      }
    }
  });

  return { ok: true, count: prepared.length };
}

async function handleTenantDelete(adminDb, account, decoded, data) {
  const ctx = await resolveTenantContext(adminDb, account, decoded, data);
  const parts = legacyPath(data);
  if (parts.length !== 4 || parts[2] !== 'bundles' || !/_chunk_\d+$/.test(parts[3])) {
    throw new RpcError(403, 'permission-denied', '보호된 계정·번들 삭제는 승인된 서버 작업이 필요합니다.');
  }
  checkAccess(ctx, parts, true);
  await adminDb.doc(parts.join('/')).delete();
  return { ok: true };
}

function matchesDeletePeriod(item, startDate, endDate) {
  const dateVal = String(
    item?.date ||
    item?.orderDate ||
    (item?.start ? String(item.start).slice(0, 10) : '') ||
    (item?.createdAt ? String(item.createdAt).slice(0, 10) : '')
  ).slice(0, 10);
  return Boolean(dateVal && dateVal >= startDate && dateVal <= endDate);
}

function splitItemsIntoUtf8Chunks(items, maxBytes = 600000) {
  const chunks = [];
  let current = [];
  let currentBytes = 2;
  for (const item of items) {
    const itemBytes = Buffer.byteLength(JSON.stringify(item ?? null), 'utf8') + 1;
    if (current.length > 0 && currentBytes + itemBytes > maxBytes) {
      chunks.push(current);
      current = [];
      currentBytes = 2;
    }
    current.push(item);
    currentBytes += itemBytes;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

async function commitDeleteRefsInBatches(adminDb, refs, chunkSize = 400, concurrency = 5) {
  if (!Array.isArray(refs) || refs.length === 0) return 0;
  const batches = [];
  for (let i = 0; i < refs.length; i += chunkSize) {
    batches.push(refs.slice(i, i + chunkSize));
  }
  let deleted = 0;
  for (let i = 0; i < batches.length; i += concurrency) {
    const slice = batches.slice(i, i + concurrency);
    await Promise.all(slice.map(async (group) => {
      const batch = adminDb.batch();
      for (const ref of group) batch.delete(ref);
      await batch.commit();
      deleted += group.length;
    }));
  }
  return deleted;
}

async function runWithConcurrencyLimit(items, limit, worker) {
  const arr = Array.from(items || []);
  if (arr.length === 0) return [];
  const results = new Array(arr.length);
  let idx = 0;
  const runners = Array.from({ length: Math.min(limit, arr.length) }, async () => {
    while (idx < arr.length) {
      const cur = idx++;
      results[cur] = await worker(arr[cur], cur);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function handleTenantResetCompanyData(adminDb, account, decoded, data) {
  const ctx = await resolveTenantContext(adminDb, account, decoded, data);
  if (!active(ctx.company)) {
    throw new RpcError(403, 'permission-denied', '활성 상태의 회원사가 아닙니다.');
  }
  if (ctx.m?.role !== 'tenant_admin') {
    throw new RpcError(403, 'permission-denied', '전체 데이터 초기화는 회사 관리자만 실행할 수 있습니다.');
  }

  const nowIso = new Date().toISOString();
  const resetVer = Math.floor(Date.now() / 1000) + 100;

  const cleanAdmin = (data?.preservedAdmin && typeof data.preservedAdmin === 'object' && !Array.isArray(data.preservedAdmin))
    ? publicBusiness(data.preservedAdmin)
    : {};
  const initialAdminId = String(
    cleanAdmin.userId || ctx.company?.adminId || ctx.company?.userId || ctx.userId || ctx.email || ctx.cid
  ).trim() || ctx.cid;
  const adminDocKey = initialAdminId.replace(/\//g, '_');
  const adminCompositeId = `${ctx.cid}_${adminDocKey}`;

  const preservedAdminDoc = {
    ...cleanAdmin,
    id: cleanAdmin.id || 1,
    userId: initialAdminId,
    name: String(cleanAdmin.name || ctx.company?.ceo || ctx.actorName || ctx.company?.name || '대표관리자').trim(),
    jobTitle: '대표',
    role: 'admin',
    isRepresentative: true,
    isCompanyAdmin: true,
    isMasterAdmin: true,
    accountStatus: 'linked',
    linkedUid: ctx.company?.ownerUid || account.uid,
    email: String(cleanAdmin.email || ctx.company?.representativeEmail || ctx.company?.email || account.email || '').trim(),
    companyId: ctx.cid,
    permissions: { ALL: true },
    allowAllEditDelete: true,
    allowMasterEdit: true,
    allowPastDateSlip: true,
    allowSpecialPriceSave: true,
    createdAt: cleanAdmin.createdAt || ctx.company?.createdAt || nowIso,
    updatedAt: nowIso
  };

  const companyRef = adminDb.doc(`companies/${ctx.cid}`);
  const subColSet = new Set(KNOWN_OPERATIONAL_SUBCOLLECTIONS);
  if (typeof companyRef.listCollections === 'function') {
    try {
      const discovered = await companyRef.listCollections();
      if (Array.isArray(discovered)) {
        for (const c of discovered) {
          if (c?.id) subColSet.add(String(c.id));
        }
      }
    } catch (listErr) {
      console.warn('[tenantResetCompanyData] listCollections warning:', listErr?.message || listErr);
    }
  }
  const targetSubCols = Array.from(subColSet).filter((name) => !PRESERVED_SUBCOLLECTIONS.has(name));

  const refsByPath = new Map();
  await runWithConcurrencyLimit(targetSubCols, 8, async (colName) => {
    const colRef = adminDb.collection(`companies/${ctx.cid}/${colName}`);
    const queryRef = (colName !== 'settings' && typeof colRef.select === 'function') ? colRef.select() : colRef;
    const snap = await queryRef.get();
    if (!snap || snap.empty) return;
    for (const d of snap.docs) {
      if (colName === 'settings' && PRESERVED_SETTINGS_DOCS.has(d.id)) continue;
      const refPath = d.ref?.path || `companies/${ctx.cid}/${colName}/${d.id}`;
      refsByPath.set(refPath, d.ref);
    }
  });

  const deletedDocsCount = await commitDeleteRefsInBatches(adminDb, Array.from(refsByPath.values()), 400, 5);

  const resetBatch = adminDb.batch();
  const nextSyncState = {};
  const allResetBundles = [...RESET_BUNDLE_COLLECTIONS, 'operations'];
  for (const colName of allResetBundles) {
    const isStaff = colName === 'staffList';
    const targetList = isStaff ? [preservedAdminDoc] : [];
    const isReset = !isStaff;
    resetBatch.set(adminDb.doc(`companies/${ctx.cid}/bundles/${colName}`), {
      list: targetList,
      isChunked: false,
      chunkCount: 0,
      totalItems: targetList.length,
      isReset,
      version: resetVer,
      updatedAt: nowIso
    });
    nextSyncState[colName] = { version: resetVer, isReset, updatedAt: nowIso };
  }
  resetBatch.set(adminDb.doc(`companies/${ctx.cid}/metadata/syncState`), nextSyncState);
  resetBatch.set(adminDb.doc(`companies/${ctx.cid}/staffList/${adminCompositeId}`), preservedAdminDoc);
  resetBatch.set(adminDb.doc(`companies/${ctx.cid}/settings/inventory`), { value: {}, companyId: ctx.cid, updatedAt: nowIso });
  resetBatch.set(adminDb.doc(`companies/${ctx.cid}/settings/physicalInventory`), { value: {}, companyId: ctx.cid, updatedAt: nowIso });
  await resetBatch.commit();

  return {
    ok: true,
    companyId: ctx.cid,
    deletedDocsCount,
    resetVer,
    preservedAdmin: preservedAdminDoc
  };
}

export async function handleTenantClearCollections(adminDb, account, decoded, data) {
  const ctx = await resolveTenantContext(adminDb, account, decoded, data);
  if (!active(ctx.company)) {
    throw new RpcError(403, 'permission-denied', '활성 상태의 회원사가 아닙니다.');
  }
  if (ctx.m?.role !== 'tenant_admin') {
    throw new RpcError(403, 'permission-denied', '데이터 개별 삭제는 회사 관리자만 실행할 수 있습니다.');
  }

  const rawCols = Array.isArray(data?.collections) ? data.collections.map((c) => String(c || '').trim()).filter(Boolean) : [];
  const collections = Array.from(new Set(rawCols));
  if (collections.length === 0) {
    throw new RpcError(400, 'invalid-argument', '삭제할 컬렉션 목록이 필요합니다.');
  }
  if (collections.length > 10) {
    throw new RpcError(400, 'invalid-argument', '한 번에 최대 10개 컬렉션까지 삭제할 수 있습니다.');
  }
  for (const col of collections) {
    if (!ALLOWED_CLEAR_COLLECTIONS.has(col) || !canWriteCollection(ctx.m, col)) {
      throw new RpcError(403, 'permission-denied', `허용되지 않은 삭제 대상 컬렉션입니다: ${col}`);
    }
  }

  const startDate = data?.startDate ? String(data.startDate).trim() : '';
  const endDate = data?.endDate ? String(data.endDate).trim() : '';
  const isPeriod = Boolean(
    startDate &&
    endDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(startDate) &&
    /^\d{4}-\d{2}-\d{2}$/.test(endDate)
  );

  const bundlesSnap = await adminDb.collection(`companies/${ctx.cid}/bundles`).get();
  const bundleDocsMap = new Map();
  if (bundlesSnap && !bundlesSnap.empty) {
    for (const d of bundlesSnap.docs) {
      bundleDocsMap.set(d.id, d);
    }
  }

  const nowIso = new Date().toISOString();
  const resetVer = Math.floor(Date.now() / 1000) + 100;
  let totalDeletedCount = 0;
  const perCollection = {};
  const syncStatePatch = {};

  for (const col of collections) {
    const masterDoc = bundleDocsMap.get(col);
    const masterData = masterDoc?.data?.() || null;

    const chunkPrefix = `${col}_chunk_`;
    const chunkEntries = [];
    for (const [docId, docSnap] of bundleDocsMap.entries()) {
      if (docId.startsWith(chunkPrefix) && /^\d+$/.test(docId.slice(chunkPrefix.length))) {
        chunkEntries.push({
          idx: Number(docId.slice(chunkPrefix.length)),
          docId,
          snap: docSnap
        });
      }
    }
    chunkEntries.sort((a, b) => a.idx - b.idx);

    let bundleItems = [];
    if (masterData) {
      if (masterData.isChunked && Number(masterData.chunkCount || 0) > 0) {
        const expectedCount = Number(masterData.chunkCount || 0);
        for (let i = 0; i < expectedCount; i += 1) {
          const chunkSnap = bundleDocsMap.get(`${col}_chunk_${i}`);
          const chunkList = chunkSnap?.data?.()?.list;
          if (Array.isArray(chunkList)) {
            for (const item of chunkList) bundleItems.push(item);
          }
        }
      } else if (Array.isArray(masterData.list)) {
        bundleItems = masterData.list;
      } else if (Array.isArray(masterData.items)) {
        bundleItems = masterData.items;
      }
    }

    const legacySnap = await adminDb.collection(`companies/${ctx.cid}/${col}`).get();
    const legacyDocs = (legacySnap && !legacySnap.empty) ? legacySnap.docs : [];
    const colIsPeriod = isPeriod && col !== 'partners' && col !== 'products';
    const oldChunkRefs = chunkEntries.map((e) => e.snap.ref);

    if (!colIsPeriod) {
      const legacyRefs = legacyDocs.map((d) => d.ref);
      const deletedCount = Math.max(bundleItems.length, legacyDocs.length);
      totalDeletedCount += deletedCount;
      perCollection[col] = { deletedCount, remainingCount: 0, isReset: true };

      await commitDeleteRefsInBatches(adminDb, [...legacyRefs, ...oldChunkRefs], 400, 5);
      await adminDb.doc(`companies/${ctx.cid}/bundles/${col}`).set({
        list: [],
        isChunked: false,
        chunkCount: 0,
        totalItems: 0,
        isReset: true,
        version: resetVer,
        updatedAt: nowIso
      });
      syncStatePatch[col] = { version: resetVer, isReset: true, updatedAt: nowIso };
    } else {
      const seenKeys = new Set();
      const combinedItems = [];
      for (const item of bundleItems) {
        if (!item || typeof item !== 'object') continue;
        const key = String(item._docId || item.id || '');
        if (key) seenKeys.add(key);
        combinedItems.push(item);
      }
      for (const d of legacyDocs) {
        const raw = d.data() || {};
        const key = String(d.id || raw.id || '');
        const altKey = raw.id !== undefined && raw.id !== null ? String(raw.id) : '';
        if (!seenKeys.has(key) && (!altKey || !seenKeys.has(altKey))) {
          combinedItems.push({ ...raw, id: raw.id !== undefined && raw.id !== null ? raw.id : d.id, _docId: d.id });
          if (key) seenKeys.add(key);
          if (altKey) seenKeys.add(altKey);
        }
      }

      const removedItems = [];
      const remainingItems = [];
      for (const item of combinedItems) {
        if (matchesDeletePeriod(item, startDate, endDate)) {
          removedItems.push(item);
        } else {
          remainingItems.push(item);
        }
      }

      const matchingLegacyRefs = legacyDocs
        .filter((d) => matchesDeletePeriod(d.data() || {}, startDate, endDate))
        .map((d) => d.ref);

      const deletedCount = Math.max(removedItems.length, matchingLegacyRefs.length);
      totalDeletedCount += deletedCount;
      perCollection[col] = { deletedCount, remainingCount: remainingItems.length, isReset: remainingItems.length === 0 };

      await commitDeleteRefsInBatches(adminDb, [...matchingLegacyRefs, ...oldChunkRefs], 400, 5);

      if (remainingItems.length === 0) {
        await adminDb.doc(`companies/${ctx.cid}/bundles/${col}`).set({
          list: [],
          isChunked: false,
          chunkCount: 0,
          totalItems: 0,
          isReset: true,
          version: resetVer,
          updatedAt: nowIso
        });
        syncStatePatch[col] = { version: resetVer, isReset: true, updatedAt: nowIso };
      } else {
        const chunks = splitItemsIntoUtf8Chunks(remainingItems, 600000);
        if (chunks.length <= 1) {
          await adminDb.doc(`companies/${ctx.cid}/bundles/${col}`).set({
            list: remainingItems,
            isChunked: false,
            chunkCount: 0,
            totalItems: remainingItems.length,
            isReset: false,
            version: resetVer,
            updatedAt: nowIso
          });
        } else {
          const writeBatchGroups = [];
          for (let i = 0; i < chunks.length; i += 4) {
            writeBatchGroups.push(chunks.slice(i, i + 4).map((list, offset) => ({ idx: i + offset, list })));
          }
          for (const group of writeBatchGroups) {
            const batch = adminDb.batch();
            for (const entry of group) {
              batch.set(adminDb.doc(`companies/${ctx.cid}/bundles/${col}_chunk_${entry.idx}`), {
                list: entry.list,
                chunkIndex: entry.idx,
                version: resetVer,
                updatedAt: nowIso
              });
            }
            await batch.commit();
          }
          await adminDb.doc(`companies/${ctx.cid}/bundles/${col}`).set({
            list: [],
            isChunked: true,
            chunkCount: chunks.length,
            totalItems: remainingItems.length,
            isReset: false,
            version: resetVer,
            updatedAt: nowIso
          });
        }
        syncStatePatch[col] = { version: resetVer, isReset: false, updatedAt: nowIso };
      }
    }
  }

  await adminDb.doc(`companies/${ctx.cid}/metadata/syncState`).set(syncStatePatch, { merge: true });

  return {
    ok: true,
    totalDeletedCount,
    resetVer,
    perCollection
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: { code: 'invalid-argument', message: 'Method Not Allowed' } });
  }

  const authHeader = String(req.headers?.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    return res.status(401).json({ ok: false, error: { code: 'unauthenticated', message: '로그인이 필요합니다.' } });
  }

  const instances = getAdminInstances();
  if (!instances) {
    return res.status(503).json({
      ok: false,
      status: 'not_configured',
      error: {
        code: 'unavailable',
        reason: 'FIREBASE_ADMIN_NOT_CONFIGURED',
        message: '서버 관리자 인증키(FIREBASE_SERVICE_ACCOUNT_JSON)가 설정되지 않았습니다.'
      }
    });
  }

  try {
    const { adminAuth, adminDb } = instances;
    const decoded = await adminAuth.verifyIdToken(idToken);
    const account = await adminAuth.getUser(decoded.uid);
    if (account.disabled || !account.emailVerified || decoded.email_verified !== true) {
      return res.status(403).json({
        ok: false,
        error: { code: 'permission-denied', message: '이메일 인증이 필요합니다.' }
      });
    }

    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    body = body && typeof body === 'object' ? body : {};
    const name = String(body.name || '');
    const data = body.data && typeof body.data === 'object' ? body.data : {};

    const platformDeps = {
      isPlatformSuperAdmin,
      id,
      RpcError,
      FieldValue,
      Timestamp,
      fullAdminPerms: TENANT_ADMIN_SESSION_PERMS
    };

    let result;
    if (name === 'tenantRead') {
      result = await handleTenantRead(adminDb, account, decoded, data);
    } else if (name === 'tenantReadBatch') {
      result = await handleTenantReadBatch(adminDb, account, decoded, data);
    } else if (name === 'tenantWrite') {
      result = await handleTenantWrite(adminDb, account, decoded, data);
    } else if (name === 'tenantWriteBatch') {
      result = await handleTenantWriteBatch(adminDb, account, decoded, data);
    } else if (name === 'tenantDelete') {
      result = await handleTenantDelete(adminDb, account, decoded, data);
    } else if (name === 'tenantResetCompanyData') {
      result = await handleTenantResetCompanyData(adminDb, account, decoded, data);
    } else if (name === 'tenantClearCollections') {
      result = await handleTenantClearCollections(adminDb, account, decoded, data);
    } else if (name === 'authSession') {
      result = await handleAuthSession(adminDb, account, decoded, data);
    } else if (name === 'getMyWorkspaces') {
      result = await handleGetMyWorkspaces(adminDb, account, decoded);
    } else if (name === 'registerNewTenantDirect') {
      result = await handleRegisterNewTenantDirect(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'getMyRegistrationStatus') {
      result = await handleGetMyRegistrationStatus(adminDb, account);
    } else if (name === 'listMembershipRequests') {
      result = await handleListMembershipRequests(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'approveMembership') {
      result = await handleApproveMembership(adminDb, adminAuth, account, decoded, data, platformDeps);
    } else if (name === 'listPlatformCompanies') {
      result = await handleListPlatformCompanies(adminDb, account, decoded, platformDeps);
    } else if (name === 'getPlatformCompaniesStorage') {
      result = await handleGetPlatformCompaniesStorage(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'updatePlatformCompany') {
      result = await handleUpdatePlatformCompany(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'createPlatformCompany') {
      result = await handleCreatePlatformCompany(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'deleteCompanyPermanently') {
      result = await handleDeleteCompanyPermanently(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'getCompanySignupReport') {
      result = await handleGetCompanySignupReport(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'getSystemConfig') {
      result = await handleGetSystemConfig(adminDb);
    } else if (name === 'updateSystemConfig') {
      result = await handleUpdateSystemConfig(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'requestStaffConnection') {
      result = await handleRequestStaffConnection(adminDb, adminAuth, account, decoded, data, platformDeps);
    } else if (name === 'listStaffConnectionRequests') {
      result = await handleListStaffConnectionRequests(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'connectStaffAccount') {
      result = await handleConnectStaffAccount(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'createStaffInvitation') {
      result = await handleCreateStaffInvitation(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'acceptInvitation') {
      result = await handleAcceptInvitation(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'updateMembership') {
      result = await handleUpdateMembership(adminDb, account, decoded, data, platformDeps);
    } else if (name === 'revokeStaffAccess') {
      result = await handleRevokeStaffAccess(adminDb, account, decoded, data, platformDeps);
    } else {
      throw new RpcError(404, 'not-found', `지원되지 않는 서버 RPC 요청입니다: ${name}`);
    }

    return res.status(200).json({ ok: true, result });
  } catch (err) {
    if (err instanceof RpcError) {
      return res.status(err.status).json({
        ok: false,
        error: { code: err.code, message: err.message }
      });
    }
    const errCode = String(err?.code || '');
    if (errCode.startsWith('auth/')) {
      return res.status(401).json({
        ok: false,
        error: { code: 'unauthenticated', message: '인증 세션이 만료되었습니다. 다시 로그인해 주세요.' }
      });
    }
    console.error('[api/tenant-rpc] error:', err);
    return res.status(500).json({
      ok: false,
      error: { code: 'internal', message: err?.message || '서버 처리 중 오류가 발생했습니다.' }
    });
  }
}
