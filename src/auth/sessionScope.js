import { canReadCollection, canWriteCollection } from '../../functions/tenantPolicy.js';
import { clearAllIdbBundles } from '../utils/idbBundleCache.js';
import { UNSCOPED_TENANT_KEYS } from './storageGuard.js';

const TENANT_SCOPED_PREFIXES = /^(?:bundle_|bundle_ver_|bundle_reconciled_)?(?:staffList|warehouses|partners|products|categories|accounts|schedules|scheduleTypes|schedule_types|hiddenScheduleTypes|purchaseInvoices|purchaseOrders|salesInvoices|salesOrders|quotations|vehicles|vehicleLogs|expenses|inventory|physicalInventory|inventoryAdjustments|inventoryTransferHistory|stockTransferRequests|returnRequests|specialPrices|actionLogs|companySettings|systemSettings|staffZones|staffJobTitles|favoriteMenus|dashboardConfig|allWidgetsSetting|licenseData|deletedActivityIds|activityRetentionPeriod|partnerOrders)_(.+)$/;

const PRESERVED_GLOBAL_KEYS = new Set([
  'system_cleaned_ver',
  'deleted_company_ids',
  'app_theme',
  'lx_pending_signup_flow',
  'lx_last_login_email',
  'linkerx_sidebar_collapsed',
  'linkerx_dashboard_mode',
  'linkerx_mobile_standalone_settings',
  'currentUser'
]);

function listStorageKeys() {
  if (typeof localStorage === 'undefined') return [];
  const keys = new Set(Object.keys(localStorage));
  if (typeof localStorage.length === 'number' && typeof localStorage.key === 'function') {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) keys.add(k);
    }
  }
  return Array.from(keys);
}

export function purgeTenantLocalCaches(keepCompanyId = null, revokedCompanyId = null) {
  if (typeof localStorage === 'undefined') return;
  for (const key of listStorageKeys()) {
    if (UNSCOPED_TENANT_KEYS.has(key)) {
      localStorage.removeItem(key);
      continue;
    }
    if (key.endsWith('_default') || key.endsWith('_default_company')) {
      localStorage.removeItem(key);
      continue;
    }
    if (
      revokedCompanyId &&
      !key.startsWith('firebase:') &&
      !PRESERVED_GLOBAL_KEYS.has(key) &&
      key.includes(revokedCompanyId)
    ) {
      localStorage.removeItem(key);
      continue;
    }
    if (
      !keepCompanyId &&
      !key.startsWith('firebase:') &&
      !key.startsWith('dev_') &&
      !key.startsWith('lx_dash_layout_') &&
      !key.startsWith('lx_mobile_settings_') &&
      !key.startsWith('lx_sales_ledger_cols_') &&
      !PRESERVED_GLOBAL_KEYS.has(key)
    ) {
      localStorage.removeItem(key);
      continue;
    }
    if (TENANT_SCOPED_PREFIXES.test(key)) {
      if (!keepCompanyId || !key.endsWith(`_${keepCompanyId}`)) {
        localStorage.removeItem(key);
      }
    }
  }
}

let scope = null;
export function clearSessionScope(options = {}) {
  scope = null;
  if (options?.purgeCache && typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem('authCacheOwner');
    } catch {}
    purgeTenantLocalCaches(null, options?.revokedCompanyId || null);
    clearAllIdbBundles().catch(() => {});
  }
}

export function getEffectiveScope() {
  if (scope) return scope;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('currentUser') : null;
    if (raw) {
      const u = JSON.parse(raw);
      if (u && (u.companyId || u.role)) {
        const role = u.authRole || (u.role === 'admin' ? 'tenant_admin' : u.role);
        return {
          ...u,
          role,
          authRole: role,
          status: u.status || 'active'
        };
      }
    }
  } catch {}
  return null;
}

export async function prepareSessionScope(session) {
  const permissions = Object.fromEntries(
    Object.entries(session.permissions || {}).sort(([a], [b]) => a.localeCompare(b))
  );
  const owner = JSON.stringify([
    session.authUid || session.uid,
    session.companyId,
    session.authRole || session.role,
    permissions
  ]);
  const prevOwner = typeof localStorage !== 'undefined' ? localStorage.getItem('authCacheOwner') : null;

  // Always purge unscoped keys and any caches belonging to other companies
  purgeTenantLocalCaches(session.companyId);

  if (prevOwner !== owner) {
    const cleared = await clearAllIdbBundles();
    if (!cleared && typeof indexedDB !== 'undefined') {
      console.warn('이전 계정 캐시 지우기 경고');
    }
    if (typeof localStorage !== 'undefined') {
      for (const key of listStorageKeys()) {
        if (
          !key.startsWith('firebase:') &&
          !key.startsWith('dev_') &&
          !key.startsWith('lx_dash_layout_') &&
          !key.startsWith('lx_mobile_settings_') &&
          !PRESERVED_GLOBAL_KEYS.has(key) &&
          !key.endsWith(`_${session.companyId}`)
        ) {
          localStorage.removeItem(key);
        }
      }
      localStorage.setItem('authCacheOwner', owner);
    }
  }
  scope = { ...session, role: session.authRole || session.role, status: session.status || 'active' };
}

export const canReadBundle = (cid, col) => {
  const s = getEffectiveScope();
  if (!s) return false;
  return s.companyId === cid && canReadCollection(s, col);
};

export const canWriteBundle = (cid, col) => {
  const s = getEffectiveScope();
  if (!s) return false;
  return s.companyId === cid && canWriteCollection(s, col);
};
