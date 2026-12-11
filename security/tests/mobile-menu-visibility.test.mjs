import test from 'node:test';
import assert from 'node:assert/strict';
import { MOBILE_MENU_KEYS, mobileMenuKey, isMobileMenuVisible } from '../../src/utils/mobileMenuCatalog.js';
import { selectMobileVisibility } from '../../functions/mobileVisibilityCore.js';

test('mobile menu visibility keeps legacy users visible and hides explicit opt-outs', () => {
  const key = mobileMenuKey('수주 등록');
  const staff = { authRole: 'tenant_staff', permissions: { [key]: false } };
  assert.equal(isMobileMenuVisible(staff, '수주 등록'), false);
  assert.equal(isMobileMenuVisible(staff, '상차'), true);
  assert.equal(isMobileMenuVisible(null, '상차'), false);
  assert.equal(isMobileMenuVisible({ ...staff, role: 'admin', isCompanyAdmin: true }, '수주 등록'), false);
  assert.equal(isMobileMenuVisible({ authRole: 'tenant_admin', permissions: { [key]: false } }, '수주 등록'), true);
});

test('server preserves true and false only for registered mobile menus', () => {
  const order = mobileMenuKey('수주 등록');
  const loading = mobileMenuKey('상차');
  assert.ok(MOBILE_MENU_KEYS.includes(mobileMenuKey('배송순서')));
  assert.deepEqual(selectMobileVisibility({ [order]: false, [loading]: true, ALL: true, mobile_visible_fake: true }), { [order]: false, [loading]: true });
  assert.deepEqual(selectMobileVisibility({ [order]: 'false' }), {});
});
