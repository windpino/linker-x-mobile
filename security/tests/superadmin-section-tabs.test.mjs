import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPER_ADMIN_SECTIONS,
  COMPANY_TAB_IDS,
  HQ_TAB_IDS,
  resolveSectionForTab,
  getNextNavigationState,
  getSectionSwitchState,
  getSectionLabel
} from '../../src/utils/superAdminNavUtils.js';

test('COMPANY_TAB_IDS and HQ_TAB_IDS are strictly disjoint', () => {
  const companySet = new Set(COMPANY_TAB_IDS);
  const overlap = HQ_TAB_IDS.filter(id => companySet.has(id));
  assert.deepEqual(overlap, []);
  assert.ok(COMPANY_TAB_IDS.includes('agencies'));
  assert.ok(COMPANY_TAB_IDS.includes('report_company_signups'));
  assert.ok(HQ_TAB_IDS.includes('staff'));
  assert.ok(HQ_TAB_IDS.includes('settings'));
});

test('resolveSectionForTab assigns company and HQ tabs accurately and preserves active section on dashboard', () => {
  for (const id of COMPANY_TAB_IDS) {
    assert.equal(resolveSectionForTab(id, SUPER_ADMIN_SECTIONS.HQ), SUPER_ADMIN_SECTIONS.COMPANIES);
  }
  for (const id of HQ_TAB_IDS) {
    assert.equal(resolveSectionForTab(id, SUPER_ADMIN_SECTIONS.COMPANIES), SUPER_ADMIN_SECTIONS.HQ);
  }
  assert.equal(resolveSectionForTab('dashboard', SUPER_ADMIN_SECTIONS.COMPANIES), SUPER_ADMIN_SECTIONS.COMPANIES);
  assert.equal(resolveSectionForTab('dashboard', SUPER_ADMIN_SECTIONS.HQ), SUPER_ADMIN_SECTIONS.HQ);
});

test('getNextNavigationState automatically switches section on cross-section navigation', () => {
  assert.deepEqual(getNextNavigationState('staff', SUPER_ADMIN_SECTIONS.COMPANIES), {
    section: SUPER_ADMIN_SECTIONS.HQ,
    tab: 'staff'
  });
  assert.deepEqual(getNextNavigationState('agencies', SUPER_ADMIN_SECTIONS.HQ), {
    section: SUPER_ADMIN_SECTIONS.COMPANIES,
    tab: 'agencies'
  });
  assert.deepEqual(getNextNavigationState('dashboard', SUPER_ADMIN_SECTIONS.HQ), {
    section: SUPER_ADMIN_SECTIONS.HQ,
    tab: 'dashboard'
  });
});

test('getSectionSwitchState resets to dashboard within chosen top-level tab and formats labels', () => {
  assert.deepEqual(getSectionSwitchState(SUPER_ADMIN_SECTIONS.HQ), {
    section: SUPER_ADMIN_SECTIONS.HQ,
    tab: 'dashboard'
  });
  assert.deepEqual(getSectionSwitchState(SUPER_ADMIN_SECTIONS.COMPANIES), {
    section: SUPER_ADMIN_SECTIONS.COMPANIES,
    tab: 'dashboard'
  });
  assert.equal(getSectionLabel(SUPER_ADMIN_SECTIONS.COMPANIES), '회원사 관리');
  assert.equal(getSectionLabel(SUPER_ADMIN_SECTIONS.HQ), '링크엑스 본사 관리');
});
