import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FULL_TENANT_ADMIN_PERMISSIONS,
  isInitialSignupRepresentative,
  isCompanyAdminIdentity,
  normalizeStaffWithRepresentative,
  mergeSafeCurrentUserAfterStaffEdit
} from '../../src/utils/tenantAdminUtils.js';

let roleHelpers = null;
try {
  roleHelpers = await import('../../src/utils/authRoles.js');
} catch {
  roleHelpers = await import('../../src/utils/menuPermissions.js');
}

const companyInfo = {
  companyId: 'comp-dmkr',
  name: '동명크릴',
  ceo: '김대표',
  ownerUid: 'uid-owner-1',
  representativeEmail: 'owner@dmkr.co.kr',
  email: 'owner@dmkr.co.kr'
};

test('1. Initial signup email is automatically designated as 대표 with full admin flags even when legacy staff row is incomplete or missing', () => {
  // Case A: legacy staff row has matching initial signup email but jobTitle was '사원' / role 'staff'
  const legacyList = [
    {
      id: 'staff-1',
      userId: 'owner',
      name: '김대표',
      email: 'OWNER@DMKR.CO.KR',
      jobTitle: '사원',
      role: 'staff',
      accountStatus: ''
    },
    {
      id: 'staff-2',
      userId: 'kim',
      name: '김직원',
      email: 'kim@dmkr.co.kr',
      jobTitle: '사원',
      role: 'staff',
      authRole: 'tenant_staff',
      accountStatus: 'linked',
      linkedUid: 'uid-staff-2'
    }
  ];

  const { list: normalizedA, changed } = normalizeStaffWithRepresentative(legacyList, companyInfo);
  assert.equal(changed, true);

  const rep = normalizedA.find(s => s.id === 'staff-1');
  assert.equal(rep.isRepresentative, true);
  assert.equal(rep.jobTitle, '대표');
  assert.equal(rep.role, 'admin');
  assert.equal(rep.authRole, 'tenant_admin');
  assert.equal(rep.isCompanyAdmin, true);
  assert.equal(rep.permissions.ALL, true);
  assert.equal(rep.permissions['직원관리'], true);

  const regular = normalizedA.find(s => s.id === 'staff-2');
  assert.equal(regular.isRepresentative, undefined);
  assert.equal(regular.authRole, 'tenant_staff');
  assert.equal(regular.role, 'staff');

  // Case B: staffList initially has NO representative row at all -> synthesized automatically from companyInfo
  const { list: normalizedB } = normalizeStaffWithRepresentative([], companyInfo);
  assert.equal(normalizedB.length, 1);
  assert.equal(normalizedB[0].isRepresentative, true);
  assert.equal(normalizedB[0].jobTitle, '대표');
  assert.equal(normalizedB[0].email, 'owner@dmkr.co.kr');
  assert.equal(normalizedB[0].role, 'admin');
  assert.equal(normalizedB[0].authRole, 'tenant_admin');
  assert.equal(normalizedB[0].isCompanyAdmin, true);
});

test('2. Both initial signup representative and promoted company admin IDs can access ALL company menus & windows', () => {
  const repUser = {
    authUid: 'uid-owner-1',
    companyId: 'comp-dmkr',
    email: 'owner@dmkr.co.kr',
    role: 'admin',
    authRole: 'tenant_admin',
    isRepresentative: true,
    isCompanyAdmin: true,
    permissions: { orders: true }
  };

  const promotedAdmin = {
    authUid: 'uid-admin-2',
    companyId: 'comp-dmkr',
    userId: 'manager_park',
    email: 'park@dmkr.co.kr',
    role: 'admin',
    authRole: 'tenant_admin',
    isRepresentative: false,
    isCompanyAdmin: true,
    permissions: {}
  };

  assert.equal(isInitialSignupRepresentative(repUser, companyInfo), true);
  assert.equal(isInitialSignupRepresentative(promotedAdmin, companyInfo), false);
  assert.equal(isCompanyAdminIdentity(repUser, companyInfo), true);
  assert.equal(isCompanyAdminIdentity(promotedAdmin, companyInfo), true);

  const criticalWindows = [
    '직원관리', '창고관리', '거래처등록/관리', '품목등록/관리',
    '매출전표', '매출전표내역', '매출원장', '매입전표', '매입원장',
    '재고이동', '계좌관리', '금전출납부', '환경설정', '정품등록',
    '데이터 전체 저장/불러오기/삭제', '거래처별 특별단가 관리',
    '모바일_수주', '모바일_상차', '모바일_매출전표발행'
  ];

  for (const menuKey of criticalWindows) {
    assert.equal(roleHelpers.hasMenuPermission(repUser, menuKey), true, `repUser failed ${menuKey}`);
    assert.equal(roleHelpers.hasMenuPermission(promotedAdmin, menuKey), true, `promotedAdmin failed ${menuKey}`);
  }

  if (typeof roleHelpers.isTenantAdmin === 'function') {
    assert.equal(roleHelpers.isTenantAdmin(repUser), true);
    assert.equal(roleHelpers.isTenantAdmin(promotedAdmin), true);
    assert.equal(roleHelpers.canManageStaff(repUser), true);
    assert.equal(roleHelpers.canManageStaff(promotedAdmin), true);
  }
});

test('3. Regular tenant_staff is NEVER escalated to admin even with stale legacy jobTitle or admin flags', () => {
  const staffWithStaleLegacy = {
    authUid: 'uid-staff-9',
    companyId: 'comp-dmkr',
    userId: 'admin', // stale legacy userId
    jobTitle: '대표', // stale legacy jobTitle
    isCompanyAdmin: true, // stale legacy flag
    role: 'staff',
    authRole: 'tenant_staff', // authoritative server claim
    permissions: { orders: true, '수주': true }
  };

  assert.equal(isCompanyAdminIdentity(staffWithStaleLegacy), false);
  if (typeof roleHelpers.isTenantAdmin === 'function') {
    assert.equal(roleHelpers.isTenantAdmin(staffWithStaleLegacy), false);
    assert.equal(roleHelpers.canManageStaff(staffWithStaleLegacy), false);
  }
  assert.equal(roleHelpers.hasMenuPermission(staffWithStaleLegacy, '직원관리'), false);
  assert.equal(roleHelpers.hasMenuPermission(staffWithStaleLegacy, '환경설정'), false);

  const partnerUser = {
    authUid: 'uid-partner-1',
    companyId: 'comp-dmkr',
    role: 'partner',
    authRole: 'partner',
    permissions: { ALL: true }
  };
  assert.equal(isCompanyAdminIdentity(partnerUser), false);
  assert.equal(roleHelpers.hasMenuPermission(partnerUser, '직원관리'), false);
});

test('4. mergeSafeCurrentUserAfterStaffEdit preserves authUid, authRole, role=admin, isRepresentative, and full permissions', () => {
  const loggedInRep = {
    id: 'uid-owner-1',
    userId: 'owner',
    authUid: 'uid-owner-1',
    companyId: 'comp-dmkr',
    legacyId: 'uid-owner-1',
    role: 'admin',
    authRole: 'tenant_admin',
    isTenantAdmin: true,
    isRepresentative: true,
    isCompanyAdmin: true,
    isPlatformAdmin: false,
    name: '김대표',
    email: 'owner@dmkr.co.kr',
    permissions: { ...FULL_TENANT_ADMIN_PERMISSIONS }
  };

  // Simulate StaffRegistration + withoutSecrets saving (e.g. phone updated, sensitive auth keys stripped)
  const savedStaffWithoutSecrets = {
    id: 'uid-owner-1',
    userId: 'owner',
    name: '김대표(수정)',
    phone: '010-1234-5678',
    jobTitle: '대표',
    warehouse: '본사창고'
  };

  const merged = mergeSafeCurrentUserAfterStaffEdit(loggedInRep, savedStaffWithoutSecrets, companyInfo);
  assert.equal(merged.name, '김대표(수정)');
  assert.equal(merged.phone, '010-1234-5678');
  assert.equal(merged.authUid, 'uid-owner-1');
  assert.equal(merged.authRole, 'tenant_admin');
  assert.equal(merged.role, 'admin');
  assert.equal(merged.isTenantAdmin, true);
  assert.equal(merged.isRepresentative, true);
  assert.equal(merged.isCompanyAdmin, true);
  assert.equal(merged.isPlatformAdmin, false);
  assert.equal(merged.permissions.ALL, true);
  assert.equal(merged.permissions['직원관리'], true);
});

test('5. Fallback normalization synthesizes 1 real 대표 row when empty for tenant_admin without companyInfo, and NEVER synthesizes for tenant_staff', () => {
  const initialAdminUser = {
    authUid: 'uid-init-rep',
    companyId: 'comp-new',
    email: 'founder@newcorp.kr',
    userId: 'founder@newcorp.kr',
    name: '최대표',
    role: 'admin',
    authRole: 'tenant_admin',
    isTenantAdmin: true,
    isRepresentative: true
  };

  const { list: synthesizedList, changed } = normalizeStaffWithRepresentative([], {}, initialAdminUser);
  assert.equal(changed, true);
  assert.equal(synthesizedList.length, 1);
  assert.equal(synthesizedList[0].isRepresentative, true);
  assert.equal(synthesizedList[0].authRole, 'tenant_admin');
  assert.equal(synthesizedList[0].role, 'admin');
  assert.equal(synthesizedList[0].email, 'founder@newcorp.kr');
  assert.equal(synthesizedList[0].permissions.ALL, true);

  const regularStaffUser = {
    authUid: 'uid-staff-only',
    companyId: 'comp-new',
    email: 'staff@newcorp.kr',
    userId: 'staff',
    name: '김직원',
    role: 'staff',
    authRole: 'tenant_staff',
    isRepresentative: false
  };

  const { list: staffOnlyList } = normalizeStaffWithRepresentative([], {}, regularStaffUser);
  assert.equal(staffOnlyList.length, 0);
});
