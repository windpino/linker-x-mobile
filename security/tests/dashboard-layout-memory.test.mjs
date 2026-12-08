import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DASHBOARD_MODES,
  getDashboardLayoutStorageKey,
  loadLocalDashboardLayout,
  saveLocalDashboardLayout,
  resolveDashboardModeState,
  buildDashboardConfigSnapshot,
  buildLockedDashboardSnapshot,
  normalizeRemoteDashboardConfig,
  mergeDashboardLayoutBundles
} from '../../src/utils/dashboardLayoutUtils.js';

function createMemoryStorage() {
  const data = new Map();
  const storage = {};
  Object.defineProperties(storage, {
    getItem: {
      value: (k) => (data.has(String(k)) ? data.get(String(k)) : null),
      enumerable: false
    },
    setItem: {
      value: (k, v) => {
        data.set(String(k), String(v));
      },
      enumerable: false
    },
    removeItem: {
      value: (k) => {
        data.delete(String(k));
      },
      enumerable: false
    },
    clear: {
      value: () => {
        data.clear();
      },
      enumerable: false
    },
    key: {
      value: (idx) => Array.from(data.keys())[idx] ?? null,
      enumerable: false
    },
    length: {
      get: () => data.size,
      enumerable: false
    }
  });
  return storage;
}

const userA = { companyId: 'comp-dmkr', userId: 'staff_kim', name: '김담당' };
const userB = { companyId: 'comp-dmkr', userId: 'staff_lee', name: '이담당' };
const userOtherCompany = { companyId: 'comp-other', userId: 'staff_kim', name: '김담당' };

test('1. First-time user starts unlocked with default calendar and widget sizes', () => {
  const storage = createMemoryStorage();
  const saved = loadLocalDashboardLayout(userA, storage);
  assert.equal(saved, null);

  const initial = resolveDashboardModeState(saved, 1);
  assert.equal(initial.isDashboardLocked, false);
  assert.equal(initial.hasSavedLayout, false);
  assert.equal(initial.calendarHeight, DEFAULT_DASHBOARD_MODES[1].calendarHeight);
  assert.equal(initial.calendarWidthPercent, DEFAULT_DASHBOARD_MODES[1].calendarWidthPercent);
  assert.equal(initial.widgetRowHeight, 290);
});

test('2. Locking commits final state with nested modes object (no literal dotted keys) and exact sizes', () => {
  const storage = createMemoryStorage();
  const { bundle, firestorePayload } = buildLockedDashboardSnapshot({
    existingBundle: null,
    mode: 2,
    state: {
      widgets: ['Sales', 'Schedule', 'Inventory', 'OrderList', 'Purchase', 'Warehouses'],
      calendarHeight: 680,
      calendarWidthPercent: 62.5,
      widgetRowHeight: 340,
      hiddenScheduleTypes: ['메모'],
      allWidgets: ['Sales', 'Schedule']
    },
    nowIso: '2026-12-08T09:00:00.000Z'
  });

  // Verify nested modes['2'], NEVER literal 'modes.2'
  assert.equal(Object.prototype.hasOwnProperty.call(firestorePayload, 'modes.2'), false);
  assert.equal(firestorePayload.activeMode, 2);
  assert.equal(firestorePayload.isDashboardLocked, true);
  assert.equal(firestorePayload.hasSavedLayout, true);
  assert.equal(firestorePayload.modes['2'].calendarHeight, 680);
  assert.equal(firestorePayload.modes['2'].calendarWidthPercent, 62.5);
  assert.equal(firestorePayload.modes['2'].widgetRowHeight, 340);
  assert.equal(firestorePayload.modes['2'].isDashboardLocked, true);
  assert.equal(firestorePayload.modes['2'].hasSavedLayout, true);

  assert.equal(saveLocalDashboardLayout(userA, bundle, storage), true);
  const reloaded = loadLocalDashboardLayout(userA, storage);
  const resolved = resolveDashboardModeState(reloaded, reloaded.activeMode);
  assert.equal(reloaded.activeMode, 2);
  assert.equal(resolved.isDashboardLocked, true);
  assert.equal(resolved.calendarHeight, 680);
  assert.equal(resolved.calendarWidthPercent, 62.5);
  assert.equal(resolved.widgetRowHeight, 340);
  assert.deepEqual(resolved.widgets, ['Sales', 'Schedule', 'Inventory', 'OrderList', 'Purchase', 'Warehouses']);
  assert.deepEqual(resolved.hiddenScheduleTypes, ['메모']);
});

test('3. Logout cache purge + re-login preserves user final locked state while isolating other users/companies', async () => {
  const prevStorage = globalThis.localStorage;
  const memStorage = createMemoryStorage();
  globalThis.localStorage = memStorage;

  try {
    const { clearSessionScope, prepareSessionScope } = await import('../../src/auth/sessionScope.js');

    const { bundle } = buildLockedDashboardSnapshot({
      existingBundle: null,
      mode: 1,
      state: {
        widgets: ['Inventory', 'Sales', 'Schedule', 'Purchase', 'Partners', 'Warehouses'],
        calendarHeight: 720,
        calendarWidthPercent: 58,
        widgetRowHeight: 360
      },
      nowIso: '2026-12-08T09:10:00.000Z'
    });
    saveLocalDashboardLayout(userA, bundle, memStorage);
    memStorage.setItem(`products_${userA.companyId}`, '[{"id":1}]');

    // Normal logout wipes business cache but preserves per-user layout preference
    clearSessionScope({ purgeCache: true });
    assert.equal(memStorage.getItem(`products_${userA.companyId}`), null);
    assert.notEqual(memStorage.getItem(getDashboardLayoutStorageKey(userA)), null);

    // Switching to userB in same company: userB starts unlocked & defaults while userA stays preserved
    await prepareSessionScope({ authUid: 'uid-b', uid: 'uid-b', companyId: userB.companyId, role: 'tenant_staff', permissions: { orders: true } });
    assert.equal(loadLocalDashboardLayout(userB, memStorage), null);
    assert.equal(resolveDashboardModeState(null, 1).isDashboardLocked, false);
    assert.equal(loadLocalDashboardLayout(userOtherCompany, memStorage), null);

    // Logging back in as userA restores locked final layout
    await prepareSessionScope({ authUid: 'uid-a', uid: 'uid-a', companyId: userA.companyId, role: 'tenant_staff', permissions: { orders: true } });
    const restoredA = loadLocalDashboardLayout(userA, memStorage);
    const resolvedA = resolveDashboardModeState(restoredA, restoredA.activeMode);
    assert.equal(resolvedA.isDashboardLocked, true);
    assert.equal(resolvedA.calendarHeight, 720);
    assert.equal(resolvedA.calendarWidthPercent, 58);
    assert.equal(resolvedA.widgetRowHeight, 360);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('4. Revoked company purge removes lx_dash_layout_${revokedCompanyId}_*', async () => {
  const prevStorage = globalThis.localStorage;
  const memStorage = createMemoryStorage();
  globalThis.localStorage = memStorage;

  try {
    const { clearSessionScope } = await import('../../src/auth/sessionScope.js');

    const { bundle: b1 } = buildLockedDashboardSnapshot({ mode: 1, state: { calendarHeight: 610 } });
    const { bundle: b2 } = buildLockedDashboardSnapshot({ mode: 1, state: { calendarHeight: 640 } });
    saveLocalDashboardLayout(userA, b1, memStorage);
    saveLocalDashboardLayout(userOtherCompany, b2, memStorage);

    clearSessionScope({ purgeCache: true, revokedCompanyId: userA.companyId });

    assert.equal(memStorage.getItem(getDashboardLayoutStorageKey(userA)), null);
    assert.notEqual(memStorage.getItem(getDashboardLayoutStorageKey(userOtherCompany)), null);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('5. Re-unlocking without locking again preserves saved locked layout; re-locking updates it', () => {
  const storage = createMemoryStorage();
  const { bundle: firstLocked } = buildLockedDashboardSnapshot({
    mode: 1,
    state: { calendarHeight: 600, calendarWidthPercent: 55, widgetRowHeight: 320 },
    nowIso: '2026-12-08T09:00:00.000Z'
  });
  saveLocalDashboardLayout(userA, firstLocked, storage);

  // User unlocks and drags in-memory state (not committed until lock is clicked again)
  const storedAfterUnlock = loadLocalDashboardLayout(userA, storage);
  const resolvedOnNextLoginWithoutLock = resolveDashboardModeState(storedAfterUnlock, 1);
  assert.equal(resolvedOnNextLoginWithoutLock.isDashboardLocked, true);
  assert.equal(resolvedOnNextLoginWithoutLock.calendarHeight, 600);
  assert.equal(resolvedOnNextLoginWithoutLock.widgetRowHeight, 320);

  // User clicks lock after changing sizes -> committed final state updates cleanly
  const { bundle: secondLocked } = buildLockedDashboardSnapshot({
    existingBundle: storedAfterUnlock,
    mode: 1,
    state: { calendarHeight: 710, calendarWidthPercent: 60, widgetRowHeight: 380 },
    nowIso: '2026-12-08T09:05:00.000Z'
  });
  saveLocalDashboardLayout(userA, secondLocked, storage);

  const resolvedAfterRelock = resolveDashboardModeState(loadLocalDashboardLayout(userA, storage), 1);
  assert.equal(resolvedAfterRelock.isDashboardLocked, true);
  assert.equal(resolvedAfterRelock.calendarHeight, 710);
  assert.equal(resolvedAfterRelock.calendarWidthPercent, 60);
  assert.equal(resolvedAfterRelock.widgetRowHeight, 380);
});

test('6. mergeDashboardLayoutBundles normalizes legacy dotted keys and prefers newer saved updatedAt', () => {
  const legacyRemote = {
    activeMode: 2,
    updatedAt: '2026-12-08T10:00:00.000Z',
    'modes.2': {
      widgets: ['Sales', 'Inventory'],
      calendarHeight: 700,
      calendarWidthPercent: 65,
      widgetRowHeight: 350,
      isDashboardLocked: true,
      hasSavedLayout: true,
      updatedAt: '2026-12-08T10:00:00.000Z'
    }
  };

  const normalized = normalizeRemoteDashboardConfig(legacyRemote);
  assert.equal(normalized.activeMode, 2);
  assert.equal(normalized.hasSavedLayout, true);
  assert.equal(normalized.modes['2'].calendarHeight, 700);
  assert.equal(normalized.modes['2'].widgetRowHeight, 350);

  const { bundle: olderLocal } = buildDashboardConfigSnapshot({
    mode: 2,
    state: { calendarHeight: 500, calendarWidthPercent: 45, widgetRowHeight: 260 },
    isDashboardLocked: true,
    hasSavedLayout: true,
    nowIso: '2026-12-08T08:00:00.000Z'
  });

  const merged = mergeDashboardLayoutBundles(olderLocal, legacyRemote);
  assert.equal(merged.activeMode, 2);
  assert.equal(merged.modes['2'].calendarHeight, 700);
  assert.equal(merged.modes['2'].calendarWidthPercent, 65);
  assert.equal(merged.modes['2'].widgetRowHeight, 350);
  assert.equal(resolveDashboardModeState(merged, merged.activeMode).isDashboardLocked, true);
});
