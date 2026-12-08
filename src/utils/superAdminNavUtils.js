export const SUPER_ADMIN_SECTIONS = {
  COMPANIES: 'companies',
  HQ: 'hq'
};

export const COMPANY_TAB_IDS = [
  'agencies',
  'approvals',
  'report_company_signups',
  'cs',
  'linkerx_home',
  'notices'
];

export const HQ_TAB_IDS = [
  'staff',
  'schedules',
  'backend_monitoring',
  'db_cleanup',
  'ai_tasks',
  'settings'
];

/**
 * Resolves which top-level SuperAdmin section owns a given tabId.
 * Preserves the current section for shared overview tab 'dashboard'.
 */
export function resolveSectionForTab(tabId, currentSection = SUPER_ADMIN_SECTIONS.COMPANIES) {
  if (COMPANY_TAB_IDS.includes(tabId)) return SUPER_ADMIN_SECTIONS.COMPANIES;
  if (HQ_TAB_IDS.includes(tabId)) return SUPER_ADMIN_SECTIONS.HQ;
  return currentSection === SUPER_ADMIN_SECTIONS.HQ
    ? SUPER_ADMIN_SECTIONS.HQ
    : SUPER_ADMIN_SECTIONS.COMPANIES;
}

/**
 * Computes next { section, tab } state when navigating directly to a menu tab.
 */
export function getNextNavigationState(tabId, currentSection = SUPER_ADMIN_SECTIONS.COMPANIES) {
  const nextTab = tabId || 'dashboard';
  return {
    section: resolveSectionForTab(nextTab, currentSection),
    tab: nextTab
  };
}

/**
 * Computes next { section, tab } state when switching top-level section tabs.
 * Resets the sub-view to that section's dashboard overview.
 */
export function getSectionSwitchState(nextSection) {
  return {
    section: nextSection === SUPER_ADMIN_SECTIONS.HQ
      ? SUPER_ADMIN_SECTIONS.HQ
      : SUPER_ADMIN_SECTIONS.COMPANIES,
    tab: 'dashboard'
  };
}

/**
 * Human-readable Korean title for a SuperAdmin section.
 */
export function getSectionLabel(section) {
  return section === SUPER_ADMIN_SECTIONS.HQ ? '링크엑스 본사 관리' : '회원사 관리';
}
