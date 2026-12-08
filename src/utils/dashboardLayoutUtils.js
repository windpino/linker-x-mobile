/**
 * Shared pure utilities for per-user dashboard layout persistence & lock state.
 * Used identically across PC (DesktopApp) and Mobile (App).
 *
 * Behavior:
 * - First-time user (no saved/locked layout): starts unlocked (`isDashboardLocked: false`)
 *   so the user can adjust calendar height/split width and widget sizes/order.
 * - While unlocked: adjustments stay in live draft state without overwriting the committed layout.
 * - When the user locks (`isDashboardLocked: true`): commits the final state atomically
 *   to both user-scoped localStorage (`lx_dash_layout_${companyId}_${userId}`) and Firestore
 *   (`companies/${companyId}/userDashboardConfig/${userId}`), restoring locked state on next login.
 */

export const DEFAULT_DASHBOARD_MODES = {
  1: {
    widgets: ['Schedule', 'OrderList', 'Inventory', 'Sales', 'Purchase', 'Warehouses'],
    calendarHeight: 540,
    calendarWidthPercent: 50,
    widgetRowHeight: 290,
    isDashboardLocked: false,
    hasSavedLayout: false,
    hiddenScheduleTypes: [],
    name: '종합 운영 모드'
  },
  2: {
    widgets: ['Sales', 'OrderList', 'Receivables', 'Inventory', 'Schedule', 'Warehouses'],
    calendarHeight: 480,
    calendarWidthPercent: 45,
    widgetRowHeight: 290,
    isDashboardLocked: false,
    hasSavedLayout: false,
    hiddenScheduleTypes: [],
    name: '매출·수주 집중 모드'
  },
  3: {
    widgets: ['Inventory', 'Warehouses', 'Purchase', 'OrderList', 'Schedule', 'Sales'],
    calendarHeight: 520,
    calendarWidthPercent: 55,
    widgetRowHeight: 290,
    isDashboardLocked: false,
    hasSavedLayout: false,
    hiddenScheduleTypes: [],
    name: '재고·물류 집중 모드'
  }
};

export const DASHBOARD_LAYOUT_STORAGE_PREFIX = 'lx_dash_layout_';

export function clampNumber(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function clampCalendarHeight(value, fallback = 540) {
  return clampNumber(value, 240, 1400, fallback);
}

export function clampCalendarWidthPercent(value, fallback = 50) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num * 10) / 10;
  return Math.max(35, Math.min(80, rounded));
}

export function clampWidgetRowHeight(value, fallback = 290) {
  return clampNumber(value, 180, 560, fallback);
}

export function normalizeModeNumber(mode) {
  const num = Number(mode);
  return (num === 1 || num === 2 || num === 3) ? num : 1;
}

export function resolveDashboardUserId(user) {
  if (!user || typeof user !== 'object') return '';
  return String(user.userId || user.authUid || user.uid || user.id || user.name || '').trim();
}

export function getDashboardLayoutStorageKey(user) {
  if (!user || typeof user !== 'object') return null;
  const companyId = String(user.companyId || '').trim();
  if (!companyId || companyId === 'default' || companyId === 'default_company') return null;
  const userId = resolveDashboardUserId(user);
  if (!userId) return null;
  return `${DASHBOARD_LAYOUT_STORAGE_PREFIX}${companyId}_${userId}`;
}

function sanitizeWidgetsList(rawWidgets, fallbackWidgets) {
  if (!Array.isArray(rawWidgets) || rawWidgets.length === 0) {
    return [...fallbackWidgets];
  }
  const filtered = rawWidgets.filter(id => id && id !== 'Calendar');
  return filtered.length > 0 ? filtered : [...fallbackWidgets];
}

function normalizeModeEntry(entry, modeNum) {
  const m = normalizeModeNumber(modeNum);
  const fallback = DEFAULT_DASHBOARD_MODES[m] || DEFAULT_DASHBOARD_MODES[1];
  if (!entry || typeof entry !== 'object') return null;

  const hasSavedLayout = Boolean(entry.hasSavedLayout);
  const updatedAt = typeof entry.updatedAt === 'string' ? entry.updatedAt : '';

  return {
    widgets: sanitizeWidgetsList(entry.widgets, fallback.widgets),
    calendarHeight: clampCalendarHeight(entry.calendarHeight, fallback.calendarHeight),
    calendarWidthPercent: clampCalendarWidthPercent(entry.calendarWidthPercent, fallback.calendarWidthPercent),
    widgetRowHeight: clampWidgetRowHeight(entry.widgetRowHeight, fallback.widgetRowHeight),
    isDashboardLocked: hasSavedLayout ? true : Boolean(entry.isDashboardLocked),
    hasSavedLayout,
    hiddenScheduleTypes: Array.isArray(entry.hiddenScheduleTypes) ? [...entry.hiddenScheduleTypes] : [],
    allWidgets: Array.isArray(entry.allWidgets) && entry.allWidgets.length > 0 ? [...entry.allWidgets] : null,
    updatedAt
  };
}

export function normalizeRemoteDashboardConfig(rawData) {
  if (!rawData || typeof rawData !== 'object') return null;
  const unwrapped = (rawData.value && typeof rawData.value === 'object') ? rawData.value : rawData;
  const modes = {};

  if (unwrapped.modes && typeof unwrapped.modes === 'object') {
    for (const m of [1, 2, 3]) {
      const candidate = unwrapped.modes[m] || unwrapped.modes[String(m)];
      const normalized = normalizeModeEntry(candidate, m);
      if (normalized) {
        modes[String(m)] = normalized;
      }
    }
  }

  // Handle legacy dotted field names produced by `['modes.' + currentMode]` writes
  for (const m of [1, 2, 3]) {
    const dotted = unwrapped[`modes.${m}`];
    if (dotted && typeof dotted === 'object') {
      const normalized = normalizeModeEntry(dotted, m);
      if (normalized) {
        const existing = modes[String(m)];
        const exTime = Date.parse(existing?.updatedAt || '') || 0;
        const dotTime = Date.parse(normalized.updatedAt || '') || 0;
        if (!existing || (!existing.hasSavedLayout && normalized.hasSavedLayout) || dotTime >= exTime) {
          modes[String(m)] = normalized;
        }
      }
    }
  }

  // Handle legacy flat top-level fields for mode 1
  const hasTopLevelLayoutFields =
    Array.isArray(unwrapped.widgets) ||
    unwrapped.calendarHeight !== undefined ||
    unwrapped.calendarWidthPercent !== undefined ||
    unwrapped.widgetRowHeight !== undefined ||
    unwrapped.hasSavedLayout !== undefined ||
    unwrapped.isDashboardLocked !== undefined;

  if (hasTopLevelLayoutFields) {
    const topMode1 = normalizeModeEntry({
      widgets: unwrapped.widgets,
      calendarHeight: unwrapped.calendarHeight,
      calendarWidthPercent: unwrapped.calendarWidthPercent,
      widgetRowHeight: unwrapped.widgetRowHeight,
      isDashboardLocked: unwrapped.isDashboardLocked,
      hasSavedLayout: unwrapped.hasSavedLayout ?? Boolean(unwrapped.isDashboardLocked),
      hiddenScheduleTypes: unwrapped.hiddenScheduleTypes,
      allWidgets: unwrapped.allWidgets,
      updatedAt: unwrapped.updatedAt
    }, 1);

    if (topMode1) {
      const ex1 = modes['1'];
      const exTime = Date.parse(ex1?.updatedAt || '') || 0;
      const topTime = Date.parse(topMode1.updatedAt || '') || 0;
      if (!ex1 || (!ex1.hasSavedLayout && topMode1.hasSavedLayout) || topTime > exTime) {
        modes['1'] = topMode1;
      }
    }
  }

  const anySavedMode = Object.values(modes).some(entry => entry && entry.hasSavedLayout);
  const hasSavedLayout = Boolean(unwrapped.hasSavedLayout || anySavedMode);
  const activeMode = normalizeModeNumber(unwrapped.activeMode);
  const latestModeTs = Object.values(modes).reduce((maxTs, entry) => {
    const ts = Date.parse(entry?.updatedAt || '') || 0;
    return ts > maxTs ? ts : maxTs;
  }, 0);
  const updatedAt = typeof unwrapped.updatedAt === 'string' && unwrapped.updatedAt
    ? unwrapped.updatedAt
    : (latestModeTs > 0 ? new Date(latestModeTs).toISOString() : '');

  if (Object.keys(modes).length === 0 && !unwrapped.activeMode && !unwrapped.hasSavedLayout) {
    return null;
  }

  return {
    activeMode,
    modes,
    hasSavedLayout,
    updatedAt
  };
}

export function loadLocalDashboardLayout(user, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const key = getDashboardLayoutStorageKey(user);
  if (!key || !storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(key);
    if (!raw || raw === 'null' || raw === 'undefined') return null;
    const parsed = JSON.parse(raw);
    return normalizeRemoteDashboardConfig(parsed);
  } catch (e) {
    return null;
  }
}

export function saveLocalDashboardLayout(user, bundle, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const key = getDashboardLayoutStorageKey(user);
  if (!key || !storage || typeof storage.setItem !== 'function') return false;
  try {
    const normalized = normalizeRemoteDashboardConfig(bundle);
    if (!normalized) return false;
    storage.setItem(key, JSON.stringify(normalized));
    return true;
  } catch (e) {
    return false;
  }
}

export function resolveDashboardModeState(savedBundle, mode = 1) {
  const m = normalizeModeNumber(mode);
  const fallback = DEFAULT_DASHBOARD_MODES[m] || DEFAULT_DASHBOARD_MODES[1];
  const normalized = normalizeRemoteDashboardConfig(savedBundle);
  const modeEntry = normalized?.modes?.[String(m)] || null;

  const hasSavedLayout = Boolean(modeEntry?.hasSavedLayout || normalized?.hasSavedLayout);
  const isDashboardLocked = hasSavedLayout ? true : false;

  return {
    mode: m,
    widgets: modeEntry?.widgets ? [...modeEntry.widgets] : [...fallback.widgets],
    calendarHeight: clampCalendarHeight(modeEntry?.calendarHeight, fallback.calendarHeight),
    calendarWidthPercent: clampCalendarWidthPercent(modeEntry?.calendarWidthPercent, fallback.calendarWidthPercent),
    widgetRowHeight: clampWidgetRowHeight(modeEntry?.widgetRowHeight, fallback.widgetRowHeight),
    isDashboardLocked,
    hasSavedLayout,
    hiddenScheduleTypes: Array.isArray(modeEntry?.hiddenScheduleTypes) ? [...modeEntry.hiddenScheduleTypes] : [...fallback.hiddenScheduleTypes],
    allWidgets: Array.isArray(modeEntry?.allWidgets) && modeEntry.allWidgets.length > 0 ? [...modeEntry.allWidgets] : null,
    modeName: fallback.name
  };
}

export function buildDashboardConfigSnapshot({
  existingBundle = null,
  mode = 1,
  state = {},
  isDashboardLocked = true,
  hasSavedLayout = true,
  nowIso = new Date().toISOString()
}) {
  const m = normalizeModeNumber(mode);
  const fallback = DEFAULT_DASHBOARD_MODES[m] || DEFAULT_DASHBOARD_MODES[1];
  const normalizedExisting = normalizeRemoteDashboardConfig(existingBundle);
  const existingModes = normalizedExisting?.modes ? { ...normalizedExisting.modes } : {};
  const prevMode = existingModes[String(m)] || {};

  const widgets = sanitizeWidgetsList(
    state.widgets !== undefined ? state.widgets : prevMode.widgets,
    fallback.widgets
  );
  const calendarHeight = clampCalendarHeight(
    state.calendarHeight !== undefined ? state.calendarHeight : prevMode.calendarHeight,
    fallback.calendarHeight
  );
  const calendarWidthPercent = clampCalendarWidthPercent(
    state.calendarWidthPercent !== undefined ? state.calendarWidthPercent : prevMode.calendarWidthPercent,
    fallback.calendarWidthPercent
  );
  const widgetRowHeight = clampWidgetRowHeight(
    state.widgetRowHeight !== undefined ? state.widgetRowHeight : prevMode.widgetRowHeight,
    fallback.widgetRowHeight
  );
  const hiddenScheduleTypes = Array.isArray(state.hiddenScheduleTypes)
    ? [...state.hiddenScheduleTypes]
    : (Array.isArray(prevMode.hiddenScheduleTypes) ? [...prevMode.hiddenScheduleTypes] : []);
  const allWidgets = Array.isArray(state.allWidgets) && state.allWidgets.length > 0
    ? [...state.allWidgets]
    : (Array.isArray(prevMode.allWidgets) && prevMode.allWidgets.length > 0 ? [...prevMode.allWidgets] : null);

  const effectiveHasSaved = Boolean(hasSavedLayout || prevMode.hasSavedLayout || normalizedExisting?.hasSavedLayout);
  const effectiveLocked = Boolean(isDashboardLocked);

  const modeData = {
    widgets,
    calendarHeight,
    calendarWidthPercent,
    widgetRowHeight,
    isDashboardLocked: effectiveLocked,
    hasSavedLayout: effectiveHasSaved,
    hiddenScheduleTypes,
    ...(allWidgets ? { allWidgets } : {}),
    updatedAt: nowIso
  };

  const nextModes = {
    ...existingModes,
    [String(m)]: modeData
  };

  const bundle = {
    activeMode: m,
    modes: nextModes,
    hasSavedLayout: effectiveHasSaved,
    updatedAt: nowIso
  };

  const mode1Mirror = nextModes['1'];
  const firestorePayload = {
    activeMode: m,
    modes: nextModes,
    hasSavedLayout: effectiveHasSaved,
    isDashboardLocked: effectiveLocked,
    updatedAt: nowIso,
    ...(mode1Mirror ? {
      widgets: mode1Mirror.widgets,
      calendarHeight: mode1Mirror.calendarHeight,
      calendarWidthPercent: mode1Mirror.calendarWidthPercent,
      widgetRowHeight: mode1Mirror.widgetRowHeight,
      hiddenScheduleTypes: mode1Mirror.hiddenScheduleTypes,
      ...(mode1Mirror.allWidgets ? { allWidgets: mode1Mirror.allWidgets } : {})
    } : {})
  };

  return {
    bundle,
    firestorePayload,
    modeData
  };
}

export function buildLockedDashboardSnapshot({
  existingBundle = null,
  mode = 1,
  state = {},
  nowIso = new Date().toISOString()
}) {
  return buildDashboardConfigSnapshot({
    existingBundle,
    mode,
    state,
    isDashboardLocked: true,
    hasSavedLayout: true,
    nowIso
  });
}

export function mergeDashboardLayoutBundles(localBundle, remoteRaw) {
  const localNorm = normalizeRemoteDashboardConfig(localBundle);
  const remoteNorm = normalizeRemoteDashboardConfig(remoteRaw);

  if (!localNorm && !remoteNorm) return null;
  if (!localNorm) return remoteNorm;
  if (!remoteNorm) return localNorm;

  const localSaved = Boolean(localNorm.hasSavedLayout);
  const remoteSaved = Boolean(remoteNorm.hasSavedLayout);

  const localTs = Date.parse(localNorm.updatedAt || '') || 0;
  const remoteTs = Date.parse(remoteNorm.updatedAt || '') || 0;

  let preferRemote = false;
  if (remoteSaved && !localSaved) {
    preferRemote = true;
  } else if (localSaved && !remoteSaved) {
    preferRemote = false;
  } else {
    preferRemote = remoteTs >= localTs;
  }

  const mergedModes = {};
  for (const key of ['1', '2', '3']) {
    const lEntry = localNorm.modes?.[key] || null;
    const rEntry = remoteNorm.modes?.[key] || null;
    if (!lEntry && !rEntry) continue;
    if (!lEntry) {
      mergedModes[key] = { ...rEntry };
      continue;
    }
    if (!rEntry) {
      mergedModes[key] = { ...lEntry };
      continue;
    }

    const lSaved = Boolean(lEntry.hasSavedLayout);
    const rSaved = Boolean(rEntry.hasSavedLayout);
    if (rSaved && !lSaved) {
      mergedModes[key] = { ...rEntry };
    } else if (lSaved && !rSaved) {
      mergedModes[key] = { ...lEntry };
    } else {
      const lTime = Date.parse(lEntry.updatedAt || '') || 0;
      const rTime = Date.parse(rEntry.updatedAt || '') || 0;
      mergedModes[key] = (rTime >= lTime) ? { ...rEntry } : { ...lEntry };
    }
  }

  return {
    activeMode: preferRemote ? remoteNorm.activeMode : localNorm.activeMode,
    modes: mergedModes,
    hasSavedLayout: Boolean(localSaved || remoteSaved),
    updatedAt: preferRemote ? (remoteNorm.updatedAt || localNorm.updatedAt) : (localNorm.updatedAt || remoteNorm.updatedAt)
  };
}
