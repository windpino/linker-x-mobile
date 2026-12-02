// A single entry-point guard for legacy JSON business caches. Firebase SDK persistence
// is left intact: only reusable PASSWORD fields, password preference keys, and
// unscoped tenant business keys are removed so cross-company leakage cannot occur.
const passwordKey = /password|passwd|^pwd$|saved.*pw/i;

export const UNSCOPED_TENANT_KEYS = new Set([
  'staffList',
  'warehouses',
  'partners',
  'local_partners',
  'products',
  'categories',
  'accounts',
  'schedules',
  'scheduleTypes',
  'hiddenScheduleTypes',
  'purchaseInvoices',
  'purchaseOrders',
  'salesInvoices',
  'salesOrders',
  'quotations',
  'vehicles',
  'vehicleLogs',
  'expenses',
  'inventory',
  'physicalInventory',
  'inventoryAdjustments',
  'inventoryTransferHistory',
  'specialPrices',
  'actionLogs',
  'companySettings',
  'systemSettings',
  'staffZones',
  'staffJobTitles',
  'companyId',
  'favoriteMenus',
  'dashboardConfig',
  'allWidgetsSetting',
  'licenseData'
]);

export function purgeUnscopedTenantStorage(storage) {
  if (!storage || typeof storage.removeItem !== 'function') return;
  for (const key of UNSCOPED_TENANT_KEYS) {
    try {
      storage.removeItem(key);
    } catch {}
  }
}

function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !passwordKey.test(k))
        .map(([k, v]) => [k, clean(v)])
    );
  }
  return value;
}

export function installStorageGuard() {
  if (typeof Storage !== 'undefined' && !Storage.prototype.__linkerPasswordGuard) {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      const k = String(key);
      if (passwordKey.test(k) || UNSCOPED_TENANT_KEYS.has(k)) {
        try {
          this.removeItem(k);
        } catch {}
        return;
      }
      let next = String(value);
      try {
        next = JSON.stringify(clean(JSON.parse(next)));
      } catch {
        /* plain preferences */
      }
      return original.call(this, k, next);
    };
    Object.defineProperty(Storage.prototype, '__linkerPasswordGuard', { value: true });
  }
  if (typeof localStorage !== 'undefined') {
    purgeUnscopedTenantStorage(localStorage);
  }
}

installStorageGuard();
